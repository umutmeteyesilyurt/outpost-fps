// Navigation for the AI: a walkability grid rasterised from the level colliders,
// A* path finding with path smoothing, and cover points generated around props.

import * as THREE from 'three';

const AGENT_RADIUS = 0.45;
const SQRT2 = Math.SQRT2;

export class NavGrid {
  constructor(world, half, cell = 0.5) {
    this.world = world;
    this.cell = cell;
    this.origin = -half;
    this.size = Math.ceil((half * 2) / cell);
    const n = this.size * this.size;
    this.blocked = new Uint8Array(n);
    this.g = new Float32Array(n);
    this.f = new Float32Array(n);
    this.parent = new Int32Array(n);
    this.seen = new Uint32Array(n); // run id when g/parent were last written
    this.closed = new Uint32Array(n);
    this.heap = new Int32Array(n * 4); // nodes can be queued more than once
    this.run = 0;
    this._rasterise();
    this.pocketCells = this._closePockets();
  }

  /**
   * Block free cells that cannot be reached from the main walkable area (a room
   * whose doorway is too narrow, a gap enclosed by props). A path search into
   * such a pocket would otherwise expand the whole map before giving up, and
   * cover points there would be unreachable. Returns how many cells were closed.
   */
  _closePockets() {
    const { size, blocked } = this;
    const n = size * size;
    const label = new Int32Array(n).fill(-1);
    const sizes = [];
    const stack = [];
    for (let i = 0; i < n; i++) {
      if (blocked[i] || label[i] >= 0) continue;
      const id = sizes.length;
      let count = 0;
      label[i] = id;
      stack.push(i);
      while (stack.length) {
        const c = stack.pop();
        count++;
        const x = c % size, z = (c / size) | 0;
        // 4-connected, matching A* (diagonal steps need both orthogonal cells free).
        if (x > 0 && !blocked[c - 1] && label[c - 1] < 0) { label[c - 1] = id; stack.push(c - 1); }
        if (x < size - 1 && !blocked[c + 1] && label[c + 1] < 0) { label[c + 1] = id; stack.push(c + 1); }
        if (z > 0 && !blocked[c - size] && label[c - size] < 0) { label[c - size] = id; stack.push(c - size); }
        if (z < size - 1 && !blocked[c + size] && label[c + size] < 0) { label[c + size] = id; stack.push(c + size); }
      }
      sizes.push(count);
    }
    if (sizes.length < 2) return 0;
    const main = sizes.indexOf(Math.max(...sizes));
    let closed = 0;
    for (let i = 0; i < n; i++) {
      if (label[i] >= 0 && label[i] !== main) { blocked[i] = 1; closed++; }
    }
    return closed;
  }

  _rasterise() {
    const { size, cell, origin } = this;
    // Keep a margin along the perimeter wall.
    for (let z = 0; z < size; z++) {
      for (let x = 0; x < size; x++) {
        if (x < 2 || z < 2 || x >= size - 2 || z >= size - 2) this.blocked[z * size + x] = 1;
      }
    }
    for (const c of this.world.colliders) {
      if (!c.solid || c.barrel || c.y0 > 1.7 || c.y1 < 0.45) continue;
      const reach = c.radius + AGENT_RADIUS;
      const x0 = Math.max(0, Math.floor((c.cx - reach - origin) / cell));
      const x1 = Math.min(size - 1, Math.ceil((c.cx + reach - origin) / cell));
      const z0 = Math.max(0, Math.floor((c.cz - reach - origin) / cell));
      const z1 = Math.min(size - 1, Math.ceil((c.cz + reach - origin) / cell));
      for (let z = z0; z <= z1; z++) {
        for (let x = x0; x <= x1; x++) {
          const rx = origin + (x + 0.5) * cell - c.cx;
          const rz = origin + (z + 0.5) * cell - c.cz;
          const lx = rx * c.cos - rz * c.sin, lz = rx * c.sin + rz * c.cos;
          if (Math.abs(lx) <= c.hx + AGENT_RADIUS && Math.abs(lz) <= c.hz + AGENT_RADIUS) {
            this.blocked[z * size + x] = 1;
          }
        }
      }
    }
  }

  cellX(x) { return Math.min(this.size - 1, Math.max(0, Math.floor((x - this.origin) / this.cell))); }
  worldX(cx) { return this.origin + (cx + 0.5) * this.cell; }

  isFree(x, z) {
    return this.blocked[this.cellX(z) * this.size + this.cellX(x)] === 0;
  }

  /** Index of the closest walkable cell to (cx, cz), searching outwards in rings. */
  _nearestFree(cx, cz) {
    const { size, blocked } = this;
    if (!blocked[cz * size + cx]) return cz * size + cx;
    for (let r = 1; r < 24; r++) {
      let best = -1, bestD = Infinity;
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          const x = cx + dx, z = cz + dz;
          if (x < 0 || z < 0 || x >= size || z >= size || blocked[z * size + x]) continue;
          const d = dx * dx + dz * dz;
          if (d < bestD) { bestD = d; best = z * size + x; }
        }
      }
      if (best >= 0) return best;
    }
    return -1;
  }

  /** True if a straight walk between the two points stays on free cells. */
  lineClear(x0, z0, x1, z1) {
    const dx = x1 - x0, dz = z1 - z0;
    const steps = Math.ceil(Math.hypot(dx, dz) / (this.cell * 0.5));
    for (let i = 0; i <= steps; i++) {
      const t = steps ? i / steps : 0;
      if (!this.isFree(x0 + dx * t, z0 + dz * t)) return false;
    }
    return true;
  }

  // --- binary heap keyed on f
  _push(count, node) {
    const { heap, f } = this;
    let i = count;
    heap[i] = node;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (f[heap[p]] <= f[node]) break;
      heap[i] = heap[p];
      i = p;
    }
    heap[i] = node;
    return count + 1;
  }

  _pop(count) {
    const { heap, f } = this;
    const top = heap[0];
    const last = heap[--count];
    let i = 0;
    for (;;) {
      let c = i * 2 + 1;
      if (c >= count) break;
      if (c + 1 < count && f[heap[c + 1]] < f[heap[c]]) c++;
      if (f[heap[c]] >= f[last]) break;
      heap[i] = heap[c];
      i = c;
    }
    heap[i] = last;
    this._top = top;
    return count;
  }

  /** Returns an array of THREE.Vector3 waypoints (excluding the start), or null. */
  findPath(sx, sz, tx, tz) {
    const { size, blocked, g, f, parent, seen, closed } = this;
    const start = this._nearestFree(this.cellX(sx), this.cellX(sz));
    const goal = this._nearestFree(this.cellX(tx), this.cellX(tz));
    if (start < 0 || goal < 0) return null;
    if (start === goal) return [new THREE.Vector3(tx, 0, tz)];

    const run = ++this.run;
    const gx = goal % size, gz = (goal / size) | 0;
    const h = (i) => {
      const dx = Math.abs((i % size) - gx), dz = Math.abs(((i / size) | 0) - gz);
      return dx + dz + (SQRT2 - 2) * Math.min(dx, dz);
    };

    g[start] = 0;
    f[start] = h(start);
    parent[start] = -1;
    seen[start] = run;
    let count = this._push(0, start);
    let found = false, expanded = 0;

    while (count > 0 && expanded < 30000) {
      count = this._pop(count);
      const cur = this._top;
      if (cur === goal) { found = true; break; }
      if (closed[cur] === run) continue;
      closed[cur] = run;
      expanded++;
      const cx = cur % size, cz = (cur / size) | 0;
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dz) continue;
          const nx = cx + dx, nz = cz + dz;
          if (nx < 0 || nz < 0 || nx >= size || nz >= size) continue;
          const ni = nz * size + nx;
          if (blocked[ni] || closed[ni] === run) continue;
          if (dx && dz && (blocked[cz * size + nx] || blocked[nz * size + cx])) continue; // no corner cutting
          const ng = g[cur] + (dx && dz ? SQRT2 : 1);
          if (seen[ni] === run && ng >= g[ni]) continue;
          seen[ni] = run;
          g[ni] = ng;
          f[ni] = ng + h(ni);
          parent[ni] = cur;
          count = this._push(count, ni);
        }
      }
    }
    if (!found) return null;

    // Reconstruct, then drop waypoints that can be skipped in a straight line.
    const cells = [];
    for (let i = goal; i !== -1; i = parent[i]) cells.push(i);
    cells.reverse();
    const pts = cells.map((i) => [this.worldX(i % size), this.worldX((i / size) | 0)]);
    pts[0] = [sx, sz];
    if (this.isFree(tx, tz)) pts[pts.length - 1] = [tx, tz];

    const out = [];
    let a = 0;
    while (a < pts.length - 1) {
      let b = pts.length - 1;
      while (b > a + 1 && !this.lineClear(pts[a][0], pts[a][1], pts[b][0], pts[b][1])) b--;
      out.push(new THREE.Vector3(pts[b][0], 0, pts[b][1]));
      a = b;
    }
    return out;
  }
}

/**
 * Cover points around every collider flagged `cover`.
 * Low cover (sandbags, crates, barriers): crouch to hide, stand to shoot.
 * High cover (containers, tents, buildings): hide near a corner, step out to shoot.
 */
export function buildCoverPoints(world, nav) {
  const points = [];
  const OFFSET = 0.75;
  const toWorld = (c, lx, lz) => new THREE.Vector3(
    c.cx + lx * c.cos + lz * c.sin, 0, c.cz - lx * c.sin + lz * c.cos,
  );

  for (const c of world.colliders) {
    if (!c.cover) continue;
    const low = c.y1 < 1.45;
    // Four sides: [normal x, normal z] in the collider's local frame.
    for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const along = nx !== 0 ? c.hz : c.hx; // half-length of this side
      const out = (nx !== 0 ? c.hx : c.hz) + OFFSET;
      const normal = toWorld({ cx: 0, cz: 0, cos: c.cos, sin: c.sin }, nx, nz);
      const place = (t) => (nx !== 0 ? toWorld(c, nx * out, t) : toWorld(c, t, nz * out));

      if (low) {
        const count = Math.max(1, Math.round((along * 2) / 1.4));
        for (let i = 0; i < count; i++) {
          const t = count === 1 ? 0 : -along + 0.5 + (i * (along * 2 - 1)) / (count - 1);
          const pos = place(t);
          if (nav.isFree(pos.x, pos.z)) points.push({ pos, normal, low: true, peek: null, collider: c, owner: null });
        }
      } else {
        for (const s of [-1, 1]) {
          const pos = place(s * Math.max(0, along - 0.4));
          const peek = place(s * (along + 0.75));
          if (nav.isFree(pos.x, pos.z) && nav.isFree(peek.x, peek.z)) {
            points.push({ pos, normal, low: false, peek, collider: c, owner: null });
          }
        }
      }
    }
  }
  return points;
}
