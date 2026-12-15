// Minimal collision world: yaw-rotated boxes, a ground plane at y = 0,
// vertical-cylinder movement for characters and raycasts for bullets / sight lines.
//
// Yaw convention matches THREE.Object3D.rotation.y:
//   world = ( lx*cos + lz*sin , -lx*sin + lz*cos )
//   local = ( wx*cos - wz*sin ,  wx*sin + wz*cos )

import * as THREE from 'three';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/** Ray vs axis-aligned box. Returns the entry distance, or -1 for a miss. */
export function rayAabb(ox, oy, oz, dx, dy, dz, minX, minY, minZ, maxX, maxY, maxZ, maxDist) {
  let tmin = 0, tmax = maxDist;
  const o = [ox, oy, oz], d = [dx, dy, dz], lo = [minX, minY, minZ], hi = [maxX, maxY, maxZ];
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-9) {
      if (o[i] < lo[i] || o[i] > hi[i]) return -1;
    } else {
      let t1 = (lo[i] - o[i]) / d[i], t2 = (hi[i] - o[i]) / d[i];
      if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
      if (t1 > tmin) tmin = t1;
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return -1;
    }
  }
  return tmin;
}

/** Ray vs sphere (dir must be normalised). Returns the entry distance, or -1. */
export function raySphere(ox, oy, oz, dx, dy, dz, cx, cy, cz, r, maxDist) {
  const mx = ox - cx, my = oy - cy, mz = oz - cz;
  const b = mx * dx + my * dy + mz * dz;
  const c = mx * mx + my * my + mz * mz - r * r;
  if (c > 0 && b > 0) return -1;
  const disc = b * b - c;
  if (disc < 0) return -1;
  const t = Math.max(0, -b - Math.sqrt(disc));
  return t <= maxDist ? t : -1;
}

export class World {
  constructor() {
    this.colliders = [];
    this.ladders = [];
    this.bounds = 55.3; // half-size of the playable square
  }

  /** Add a box by centre and full size. Extra props are copied onto the collider. */
  addBox(cx, cy, cz, sx, sy, sz, yaw = 0, props = {}) {
    const c = {
      cx, cz,
      y0: cy - sy / 2, y1: cy + sy / 2,
      hx: sx / 2, hz: sz / 2,
      yaw, cos: Math.cos(yaw), sin: Math.sin(yaw),
      radius: Math.hypot(sx / 2, sz / 2),
      solid: true,
      material: 'concrete',
      ...props,
    };
    this.colliders.push(c);
    return c;
  }

  addLadder(cx, cz, sx, sz, top) {
    const l = { cx, cz, hx: sx / 2, hz: sz / 2, top };
    this.ladders.push(l);
    return l;
  }

  remove(collider) {
    const i = this.colliders.indexOf(collider);
    if (i >= 0) this.colliders.splice(i, 1);
  }

  ladderAt(pos) {
    for (const l of this.ladders) {
      if (pos.y < l.top && Math.abs(pos.x - l.cx) <= l.hx && Math.abs(pos.z - l.cz) <= l.hz) return l;
    }
    return null;
  }

  /** Returns entry distance of the ray into the box, or -1. Writes the face into _face. */
  _rayBox(c, ox, oy, oz, dx, dy, dz, maxDist) {
    const rx = ox - c.cx, rz = oz - c.cz;
    const lox = rx * c.cos - rz * c.sin, loz = rx * c.sin + rz * c.cos;
    const ldx = dx * c.cos - dz * c.sin, ldz = dx * c.sin + dz * c.cos;
    let tmin = 0, tmax = maxDist, axis = -1, sign = 0;

    // X slab
    if (Math.abs(ldx) < 1e-9) {
      if (lox < -c.hx || lox > c.hx) return -1;
    } else {
      let t1 = (-c.hx - lox) / ldx, t2 = (c.hx - lox) / ldx, s = -1;
      if (t1 > t2) { const t = t1; t1 = t2; t2 = t; s = 1; }
      if (t1 > tmin) { tmin = t1; axis = 0; sign = s; }
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return -1;
    }
    // Y slab
    if (Math.abs(dy) < 1e-9) {
      if (oy < c.y0 || oy > c.y1) return -1;
    } else {
      let t1 = (c.y0 - oy) / dy, t2 = (c.y1 - oy) / dy, s = -1;
      if (t1 > t2) { const t = t1; t1 = t2; t2 = t; s = 1; }
      if (t1 > tmin) { tmin = t1; axis = 1; sign = s; }
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return -1;
    }
    // Z slab
    if (Math.abs(ldz) < 1e-9) {
      if (loz < -c.hz || loz > c.hz) return -1;
    } else {
      let t1 = (-c.hz - loz) / ldz, t2 = (c.hz - loz) / ldz, s = -1;
      if (t1 > t2) { const t = t1; t1 = t2; t2 = t; s = 1; }
      if (t1 > tmin) { tmin = t1; axis = 2; sign = s; }
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return -1;
    }
    if (axis === -1) return -1; // origin inside the box
    this._axis = axis;
    this._sign = sign;
    return tmin;
  }

  /**
   * Closest hit of a ray against boxes and the ground.
   * Returns { dist, point, normal, collider, material } or null.
   */
  raycast(origin, dir, maxDist = 500) {
    const ox = origin.x, oy = origin.y, oz = origin.z;
    const dx = dir.x, dy = dir.y, dz = dir.z;
    let best = maxDist, hit = null, axis = 0, sign = 0;

    for (let i = 0; i < this.colliders.length; i++) {
      const c = this.colliders[i];
      if (!c.solid) continue;
      const t = this._rayBox(c, ox, oy, oz, dx, dy, dz, best);
      if (t >= 0 && t < best) { best = t; hit = c; axis = this._axis; sign = this._sign; }
    }

    let ground = false;
    if (dy < -1e-6) {
      const t = -oy / dy;
      if (t >= 0 && t < best) { best = t; ground = true; hit = null; }
    }
    if (!hit && !ground) return null;

    const point = new THREE.Vector3(ox + dx * best, oy + dy * best, oz + dz * best);
    const normal = new THREE.Vector3(0, 1, 0);
    if (hit) {
      if (axis === 0) normal.set(sign * hit.cos, 0, -sign * hit.sin);
      else if (axis === 1) normal.set(0, sign, 0);
      else normal.set(sign * hit.sin, 0, sign * hit.cos);
    }
    return { dist: best, point, normal, collider: hit, material: hit ? hit.material : 'dirt' };
  }

  /** True if anything solid lies between the two points. */
  blocked(a, b) {
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-4) return false;
    const ix = dx / len, iy = dy / len, iz = dz / len;
    for (let i = 0; i < this.colliders.length; i++) {
      const c = this.colliders[i];
      if (!c.solid) continue;
      const t = this._rayBox(c, a.x, a.y, a.z, ix, iy, iz, len);
      if (t >= 0 && t < len) return true;
    }
    return false;
  }

  /** Push a vertical cylinder (pos = feet) out of every box it overlaps, in the XZ plane. */
  resolveCylinder(pos, radius, height, stepHeight = 0.35) {
    for (let iter = 0; iter < 2; iter++) {
      let moved = false;
      for (let i = 0; i < this.colliders.length; i++) {
        const c = this.colliders[i];
        if (!c.solid) continue;
        if (pos.y + stepHeight >= c.y1 || pos.y + height <= c.y0) continue;
        const rx = pos.x - c.cx, rz = pos.z - c.cz;
        const reach = c.radius + radius;
        if (rx * rx + rz * rz > reach * reach) continue;
        const lx = rx * c.cos - rz * c.sin, lz = rx * c.sin + rz * c.cos;
        const px = lx - clamp(lx, -c.hx, c.hx), pz = lz - clamp(lz, -c.hz, c.hz);
        const d2 = px * px + pz * pz;
        if (d2 >= radius * radius) continue;
        let ox = 0, oz = 0;
        if (d2 > 1e-10) {
          const d = Math.sqrt(d2), k = (radius - d) / d;
          ox = px * k; oz = pz * k;
        } else {
          const ex = c.hx - Math.abs(lx), ez = c.hz - Math.abs(lz);
          if (ex < ez) ox = (lx >= 0 ? 1 : -1) * (ex + radius);
          else oz = (lz >= 0 ? 1 : -1) * (ez + radius);
        }
        pos.x += ox * c.cos + oz * c.sin;
        pos.z += -ox * c.sin + oz * c.cos;
        moved = true;
      }
      if (!moved) break;
    }
    const b = this.bounds;
    pos.x = clamp(pos.x, -b, b);
    pos.z = clamp(pos.z, -b, b);
  }

  /** Highest walkable surface under the cylinder that is at most stepHeight above the feet. */
  groundHeight(x, z, radius, feetY, stepHeight = 0.35) {
    let g = 0;
    const pad = radius * 0.5;
    for (let i = 0; i < this.colliders.length; i++) {
      const c = this.colliders[i];
      if (!c.solid || c.y1 <= g || c.y1 > feetY + stepHeight + 1e-3) continue;
      const rx = x - c.cx, rz = z - c.cz;
      const lx = rx * c.cos - rz * c.sin, lz = rx * c.sin + rz * c.cos;
      if (Math.abs(lx) <= c.hx + pad && Math.abs(lz) <= c.hz + pad) g = c.y1;
    }
    return g;
  }

  /** Lowest box underside above the given head height. */
  ceilingHeight(x, z, radius, headY) {
    let ceil = Infinity;
    const pad = radius * 0.5;
    for (let i = 0; i < this.colliders.length; i++) {
      const c = this.colliders[i];
      if (!c.solid || c.y0 < headY - 0.05 || c.y0 >= ceil) continue;
      const rx = x - c.cx, rz = z - c.cz;
      const lx = rx * c.cos - rz * c.sin, lz = rx * c.sin + rz * c.cos;
      if (Math.abs(lx) <= c.hx + pad && Math.abs(lz) <= c.hz + pad) ceil = c.y0;
    }
    return ceil;
  }
}
