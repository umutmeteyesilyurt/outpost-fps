// Builders for everything that stands in the base. Each builder adds meshes
// (instanced where a shape repeats) and registers matching colliders.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../core/noise.js';
import { palmGeometry } from './palm.js';

const _dummy = new THREE.Object3D();
const ADOBE_TILE = 3; // metres per tile of the mud-plaster texture

/** Collects transforms and turns them into one InstancedMesh (one draw call). */
class Batch {
  constructor(geometry, material, { cast = true, receive = true } = {}) {
    this.geometry = geometry;
    this.material = material;
    this.cast = cast;
    this.receive = receive;
    this.items = [];
  }

  add(x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1, color = null) {
    this.items.push([x, y, z, rx, ry, rz, sx, sy, sz, color]);
  }

  build(parent) {
    if (!this.items.length) return null;
    const mesh = new THREE.InstancedMesh(this.geometry, this.material, this.items.length);
    this.items.forEach((it, i) => {
      _dummy.position.set(it[0], it[1], it[2]);
      _dummy.rotation.set(it[3], it[4], it[5], 'YXZ');
      _dummy.scale.set(it[6], it[7], it[8]);
      _dummy.updateMatrix();
      mesh.setMatrixAt(i, _dummy.matrix);
      if (it[9]) mesh.setColorAt(i, it[9]);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.castShadow = this.cast;
    mesh.receiveShadow = this.receive;
    parent.add(mesh);
    return mesh;
  }
}

const rotXZ = (lx, lz, yaw) => [
  lx * Math.cos(yaw) + lz * Math.sin(yaw),
  -lx * Math.sin(yaw) + lz * Math.cos(yaw),
];

function bagGeometry() {
  const hx = 0.31, hy = 0.125, hz = 0.25;
  const g = new THREE.BoxGeometry(2, 2, 2, 5, 2, 4);
  const p = g.attributes.position, n = g.attributes.normal;
  const v = new THREE.Vector3(), s = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    s.copy(v).normalize().multiplyScalar(1.22);
    v.lerp(s, 0.55); // halfway between a box and an ellipsoid: a stuffed pillow
    p.setXYZ(i, v.x * hx, v.y * hy, v.z * hz);
    s.set(v.x / hx, v.y / hy, v.z / hz).normalize();
    n.setXYZ(i, s.x, s.y, s.z);
  }
  return g;
}

function barrierGeometry() {
  const s = new THREE.Shape();
  s.moveTo(-0.3, 0); s.lineTo(0.3, 0); s.lineTo(0.3, 0.14); s.lineTo(0.14, 0.42);
  s.lineTo(0.1, 1.0); s.lineTo(-0.1, 1.0); s.lineTo(-0.14, 0.42); s.lineTo(-0.3, 0.14);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: 2.4, bevelEnabled: false });
  g.translate(0, 0, -1.2);
  g.rotateY(Math.PI / 2);
  return g;
}

function poleGeometry() {
  const pole = new THREE.CylinderGeometry(0.055, 0.09, 7, 8).translate(0, 3.5, 0);
  const arm = new THREE.CylinderGeometry(0.035, 0.035, 1.3, 6).rotateZ(Math.PI / 2).translate(0.62, 6.9, 0);
  const head = new THREE.BoxGeometry(0.5, 0.09, 0.24).translate(1.2, 6.88, 0);
  const base = new THREE.BoxGeometry(0.36, 0.4, 0.36).translate(0, 0.2, 0);
  return mergeGeometries([pole, arm, head, base]);
}

function tentGeometry() {
  const s = new THREE.Shape();
  s.moveTo(-2, 0); s.lineTo(2, 0); s.lineTo(2, 1.3); s.lineTo(0, 2.5); s.lineTo(-2, 1.3);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: 6, bevelEnabled: false });
  g.translate(0, 0, -3);
  return g;
}

// [type, local x, local z, base height, extra yaw]
const CRATE_PATTERNS = [
  [['L', 0, 0, 0, 0], ['L', 1.18, 0.06, 0, 0.08], ['L', 0.5, 0.02, 1.1, 0.3], ['S', -1.1, 0.1, 0, 0.2], ['S', -1.1, 0.12, 0.4, -0.1]],
  [['L', 0, 0, 0, 0], ['S', 1.05, 0, 0, 0], ['S', 1.05, 0, 0.4, 0.1], ['S', 1.05, 0.02, 0.8, -0.15], ['S', 0.1, 0.95, 0, 1.4]],
  [['L', 0, 0, 0, 0.05], ['L', 1.2, 0, 0, -0.04], ['S', 0.1, 0, 1.1, 0.2], ['L', 0.6, 1.25, 0, 0.5]],
  [['L', 0, 0, 0, 0.2], ['S', 0, 0, 1.1, 0.9]],
];

export class PropBuilder {
  constructor(group, world, mats) {
    this.group = group;
    this.world = world;
    this.mats = mats;
    this.rng = mulberry32(1337);
    this.barrels = [];
    this.rocketCrates = [];
    this.blinkers = [];
    this._containerMats = new Map();
    this._lazy = {}; // batches only some maps use (see _lazyBatch)
    this._lazyMats = {};
    this._adobe = []; // mud-brick boxes, merged into one mesh in finish()

    const unit = new THREE.BoxGeometry(1, 1, 1);
    this.b = {
      timber: new Batch(unit, mats.timber),
      concrete: new Batch(unit, mats.concrete),
      metal: new Batch(unit, mats.paintedMetal),
      dark: new Batch(unit, mats.darkMetal),
      bag: new Batch(bagGeometry(), mats.burlap),
      crateL: new Batch(new THREE.BoxGeometry(1.1, 1.1, 1.1), mats.crateWood),
      crateS: new Batch(new THREE.BoxGeometry(0.9, 0.4, 0.5), mats.crateAmmo),
      barrier: new Batch(barrierGeometry(), mats.concreteDark),
      pole: new Batch(poleGeometry(), mats.paintedMetal),
      bulb: new Batch(new THREE.BoxGeometry(0.42, 0.04, 0.18), mats.lampGlow, { cast: false, receive: false }),
      window: new Batch(unit, mats.windowGlow, { cast: false, receive: false }),
    };
    this.tentGeo = tentGeometry();
    this.barrelGeo = new THREE.CylinderGeometry(0.29, 0.29, 0.9, 14);
    this.containerGeo = new THREE.BoxGeometry(6.06, 2.59, 2.44);
  }

  finish() {
    for (const batch of Object.values(this.b)) batch.build(this.group);
    for (const batch of Object.values(this._lazy)) batch.build(this.group);
    if (this._adobe.length) {
      const mesh = new THREE.Mesh(mergeGeometries(this._adobe), this.mats.adobe);
      mesh.castShadow = mesh.receiveShadow = true;
      this.group.add(mesh);
      this._adobe = [];
    }
  }

  _grey(v, warm = 0) {
    return new THREE.Color(v, v * (1 - warm * 0.4), v * (1 - warm));
  }

  _mesh(geometry, material, x, y, z, yaw = 0) {
    const m = new THREE.Mesh(geometry, material);
    m.position.set(x, y, z);
    m.rotation.y = yaw;
    m.castShadow = true;
    m.receiveShadow = true;
    this.group.add(m);
    return m;
  }

  // ---------------------------------------------------------------- perimeter

  perimeter(half) {
    const H = 3.2, panel = 4;
    const { concrete, metal } = this.b;
    for (let i = -half + panel / 2; i < half; i += panel) {
      const tint = () => this._grey(0.82 + this.rng() * 0.18);
      concrete.add(i, H / 2, -half, 0, 0, 0, panel - 0.05, H, 0.3, tint());
      if (Math.abs(i) > 4) concrete.add(i, H / 2, half, 0, 0, 0, panel - 0.05, H, 0.3, tint());
      concrete.add(-half, H / 2, i, 0, Math.PI / 2, 0, panel - 0.05, H, 0.3, tint());
      concrete.add(half, H / 2, i, 0, Math.PI / 2, 0, panel - 0.05, H, 0.3, tint());
    }
    for (let i = -half; i <= half; i += 8) {
      const c = this._grey(0.7);
      concrete.add(i, H / 2 + 0.1, -half, 0, 0, 0, 0.45, H + 0.2, 0.5, c);
      if (Math.abs(i) > 4) concrete.add(i, H / 2 + 0.1, half, 0, 0, 0, 0.45, H + 0.2, 0.5, c);
      concrete.add(-half, H / 2 + 0.1, i, 0, 0, 0, 0.5, H + 0.2, 0.45, c);
      concrete.add(half, H / 2 + 0.1, i, 0, 0, 0, 0.5, H + 0.2, 0.45, c);
    }
    const span = half * 2 + 1;
    for (const [x, z, sx, sz] of [[0, -half, span, 0.5], [0, half, span, 0.5], [-half, 0, 0.5, span], [half, 0, 0.5, span]]) {
      this.world.addBox(x, H / 2, z, sx, H, sz, 0, { material: 'concrete' });
    }

    // Closed gate on the south side.
    const doorGeo = new THREE.BoxGeometry(3.95, 2.9, 0.12);
    this._mesh(doorGeo, this.mats.gateMetal, -2, 1.45, half);
    this._mesh(doorGeo, this.mats.gateMetal, 2, 1.45, half);
    concrete.add(-4.25, 1.8, half, 0, 0, 0, 0.6, 3.6, 0.6, this._grey(0.7));
    concrete.add(4.25, 1.8, half, 0, 0, 0, 0.6, 3.6, 0.6, this._grey(0.7));
    metal.add(0, 3.5, half, 0, 0, 0, 9, 0.18, 0.18);
    metal.add(0, 1.45, half - 0.09, 0, 0, 0, 0.12, 2.9, 0.08);
  }

  // ----------------------------------------------------------------- sandbags

  sandbagWall(x, z, yaw, length = 4.2, rows = 6) {
    const bagL = 0.6, rowH = 0.2, rng = this.rng;
    for (let r = 0; r < rows; r++) {
      const n = Math.round(length / bagL) - (r % 2);
      for (let i = 0; i < n; i++) {
        const lx = -((n - 1) * bagL) / 2 + i * bagL + (rng() - 0.5) * 0.04;
        const [wx, wz] = rotXZ(lx, (rng() - 0.5) * 0.06, yaw);
        const s = 0.74 + rng() * 0.34;
        this.b.bag.add(
          x + wx, 0.125 + r * rowH, z + wz,
          (rng() - 0.5) * 0.08, yaw + (rng() - 0.5) * 0.12, (rng() - 0.5) * 0.06,
          1, 1, 1, new THREE.Color(s, s * 0.97, s * 0.9),
        );
      }
    }
    const h = rows * rowH + 0.05;
    this.world.addBox(x, h / 2, z, length + 0.1, h, 0.5, yaw, { material: 'sand', cover: true });
  }

  // ------------------------------------------------------------------- crates

  crates(x, z, yaw, patternIndex) {
    for (const [type, lx, lz, y0, ry] of CRATE_PATTERNS[patternIndex]) {
      const [wx, wz] = rotXZ(lx, lz, yaw);
      const large = type === 'L';
      const sx = large ? 1.1 : 0.9, sy = large ? 1.1 : 0.4, sz = large ? 1.1 : 0.5;
      const s = 0.8 + this.rng() * 0.25;
      (large ? this.b.crateL : this.b.crateS).add(
        x + wx, y0 + sy / 2, z + wz, 0, yaw + ry, 0, 1, 1, 1, this._grey(s),
      );
      this.world.addBox(x + wx, y0 + sy / 2, z + wz, sx, sy, sz, yaw + ry, {
        material: 'wood', cover: large && y0 === 0,
      });
    }
  }

  // --------------------------------------------------------------- containers

  container(x, z, yaw, color, y = 0) {
    if (!this._containerMats.has(color)) this._containerMats.set(color, this.mats.container(color));
    this._mesh(this.containerGeo, this._containerMats.get(color), x, y + 1.295, z, yaw);
    this.world.addBox(x, y + 1.295, z, 6.06, 2.59, 2.44, yaw, { material: 'metal', cover: y === 0 });
  }

  tent(x, z, yaw) {
    this._mesh(this.tentGeo, this.mats.tent, x, 0, z, yaw);
    const [dx, dz] = rotXZ(0, 3.01, yaw);
    this.b.dark.add(x + dx, 0.95, z + dz, 0, yaw, 0, 1.3, 1.9, 0.03);
    this.world.addBox(x, 1.1, z, 4, 2.2, 6, yaw, { material: 'sand', cover: true });
  }

  barrier(x, z, yaw) {
    this.b.barrier.add(x, 0, z, 0, yaw, 0, 1, 1, 1, this._grey(0.8 + this.rng() * 0.2));
    this.world.addBox(x, 0.5, z, 2.4, 1.0, 0.6, yaw, { material: 'concrete', cover: true });
  }

  bunker(x, z) {
    this._mesh(new THREE.BoxGeometry(9, 3.2, 6), this.mats.concreteDark, x, 1.6, z);
    this.b.concrete.add(x, 3.34, z, 0, 0, 0, 9.7, 0.28, 6.7, this._grey(0.72));
    this.b.dark.add(x - 4.52, 1.05, z, 0, 0, 0, 0.08, 2.1, 1.1);
    this.b.window.add(x - 4.51, 2.05, z - 1.9, 0, 0, 0, 0.05, 0.6, 1.2);
    this.b.window.add(x - 4.51, 2.05, z + 1.9, 0, 0, 0, 0.05, 0.6, 1.2);
    this.world.addBox(x, 1.75, z, 9, 3.5, 6, 0, { material: 'concrete', cover: true });
  }

  // -------------------------------------------------------------- light poles

  lightPole(x, z, yaw, lit) {
    this.b.pole.add(x, 0, z, 0, yaw, 0);
    const [dx, dz] = rotXZ(1.2, 0, yaw);
    this.b.bulb.add(x + dx, 6.82, z + dz, 0, yaw, 0);
    if (lit) {
      const light = new THREE.PointLight(0xffd29a, 70, 22, 2);
      light.position.set(x + dx, 6.5, z + dz);
      this.group.add(light);
    }
    this.world.addBox(x, 3.5, z, 0.2, 7, 0.2, 0, { material: 'metal' });
  }

  antenna(x, z) {
    this.b.metal.add(x, 8, z, 0, 0, 0, 0.1, 16, 0.1);
    this.b.metal.add(x, 0.15, z, 0, 0, 0, 0.7, 0.3, 0.7);
    for (const h of [6, 11]) this.b.metal.add(x, h, z, 0, 0.6, 0, 0.9, 0.05, 0.05);
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), this.mats.redGlow.clone());
    beacon.position.set(x, 16.1, z);
    this.group.add(beacon);
    this.blinkers.push(beacon);
    this.world.addBox(x, 8, z, 0.2, 16, 0.2, 0, { material: 'metal' });
  }

  // --------------------------------------------------------------- watchtower

  watchtower(x, z) {
    const H = 5; // platform floor height
    const half = 2;
    const { timber } = this.b;
    const top = H + 2.4;
    const wood = (v) => this._grey(v, 0.12);

    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        timber.add(x + sx * half, top / 2, z + sz * half, 0, 0, 0, 0.24, top, 0.24, wood(0.85));
        this.world.addBox(x + sx * half, top / 2, z + sz * half, 0.3, top, 0.3, 0, { material: 'wood' });
      }
    }

    // Cross braces on all four sides (visual only).
    const braceLen = Math.hypot(half * 2, 4.2), braceAng = Math.atan2(4.2, half * 2);
    for (const s of [-1, 1]) {
      for (const dir of [-1, 1]) {
        timber.add(x, 2.3, z + s * half, 0, 0, dir * braceAng, braceLen, 0.1, 0.07, wood(0.7));
        timber.add(x + s * half, 2.3, z, 0, Math.PI / 2, dir * braceAng, braceLen, 0.1, 0.07, wood(0.7));
      }
      timber.add(x, 4.55, z + s * half, 0, 0, 0, half * 2, 0.14, 0.1, wood(0.75));
      timber.add(x + s * half, 4.55, z, 0, Math.PI / 2, 0, half * 2, 0.14, 0.1, wood(0.75));
    }

    // Platform
    timber.add(x, H - 0.09, z, 0, 0, 0, 4.8, 0.18, 4.8, wood(0.95));
    this.world.addBox(x, H - 0.09, z, 4.8, 0.18, 4.8, 0, { material: 'wood' });

    // Waist-high plank walls; the south wall has a gap for the ladder.
    const wallH = 1.05, wy = H + wallH / 2, e = 2.32;
    const wall = (wx, wz, len, alongX) => {
      timber.add(wx, wy, wz, 0, alongX ? 0 : Math.PI / 2, 0, len, wallH, 0.07, wood(0.9));
      this.world.addBox(wx, wy, wz, alongX ? len : 0.16, wallH, alongX ? 0.16 : len, 0, { material: 'wood' });
    };
    wall(x, z - e, 4.7, true);
    wall(x - e, z, 4.7, false);
    wall(x + e, z, 4.7, false);
    wall(x - 1.5, z + e, 1.7, true);
    wall(x + 1.5, z + e, 1.7, true);

    // Roof
    const roof = new THREE.Mesh(new THREE.ConeGeometry(3.8, 1.2, 4), this.mats.roofMetal);
    roof.rotation.y = Math.PI / 4;
    roof.position.set(x, top + 0.6, z);
    roof.castShadow = true;
    roof.receiveShadow = true;
    this.group.add(roof);
    this.world.addBox(x, top + 0.3, z, 5.2, 0.6, 5.2, 0, { material: 'metal' });
    this.b.bulb.add(x, top - 0.1, z, 0, 0, 0, 0.5, 1, 0.8);

    // Ladder on the south side
    const lz = z + 2.5, ladderTop = H + 1.0;
    timber.add(x - 0.3, ladderTop / 2, lz, 0, 0, 0, 0.07, ladderTop, 0.07, wood(0.8));
    timber.add(x + 0.3, ladderTop / 2, lz, 0, 0, 0, 0.07, ladderTop, 0.07, wood(0.8));
    for (let y = 0.3; y < H; y += 0.32) timber.add(x, y, lz, 0, 0, 0, 0.6, 0.045, 0.045, wood(0.75));
    this.world.addLadder(x, z + 2.4 + 0.5, 1.2, 1.0, H + 0.12);
  }

  // ------------------------------------------------------------------ barrels

  explosiveBarrel(x, z) {
    const yaw = this.rng() * Math.PI * 2;
    const mesh = this._mesh(this.barrelGeo, this.mats.barrel, x, 0.45, z, yaw);
    const barrel = { mesh, position: new THREE.Vector3(x, 0.45, z), alive: true, health: 60, collider: null };
    barrel.collider = this.world.addBox(x, 0.45, z, 0.54, 0.9, 0.54, yaw, {
      material: 'metal', noDecal: true, barrel,
    });
    this.barrels.push(barrel);
    return barrel;
  }

  // ------------------------------------------------------------ rocket crates

  /** An open crate with RPG rockets inside. The rockets hide while the crate is empty. */
  rocketCrate(x, z, yaw) {
    if (!this._rocketMats) {
      const std = (o) => new THREE.MeshStandardMaterial(o);
      this._rocketMats = {
        box: std({ color: 0x3b4529, roughness: 0.85 }),
        stripe: std({ color: 0xc9a227, roughness: 0.6, emissive: 0x2a2005 }),
        rocket: std({ color: 0x66704a, roughness: 0.5, metalness: 0.3 }),
        tip: std({ color: 0x1b1d1f, roughness: 0.5, metalness: 0.6 }),
      };
    }
    const m = this._rocketMats;
    const W = 1.3, H = 0.42, D = 0.7, T = 0.04;
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    group.rotation.y = yaw;
    const add = (geo, mat, parent = group) => {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };
    const box = (sx, sy, sz, px, py, pz) => new THREE.BoxGeometry(sx, sy, sz).translate(px, py, pz);

    // Open-topped box: floor and four walls, yellow bands, the lid leaning on one side.
    add(mergeGeometries([
      box(W, T, D, 0, T / 2, 0),
      box(0.08, 0.14, D - 2 * T, -0.3, T + 0.07, 0), box(0.08, 0.14, D - 2 * T, 0.2, T + 0.07, 0), // packing blocks
      box(W, H, T, 0, H / 2, D / 2 - T / 2), box(W, H, T, 0, H / 2, -D / 2 + T / 2),
      box(T, H, D, W / 2 - T / 2, H / 2, 0), box(T, H, D, -W / 2 + T / 2, H / 2, 0),
    ]), m.box);
    // Thin painted strips on the outer faces (the inside stays open).
    const e = 0.006, zf = D / 2 + e / 2, xf = W / 2 + e / 2;
    add(mergeGeometries([
      box(W + 2 * e, 0.06, e, 0, 0.3, zf), box(W + 2 * e, 0.06, e, 0, 0.3, -zf),
      box(e, 0.06, D, xf, 0.3, 0), box(e, 0.06, D, -xf, 0.3, 0),
      box(0.12, H, e, -0.42, H / 2, zf), box(0.12, H, e, 0.42, H / 2, zf),
      box(0.12, H, e, -0.42, H / 2, -zf), box(0.12, H, e, 0.42, H / 2, -zf),
    ]), m.stripe);
    const lid = add(new THREE.BoxGeometry(W, D, T), m.box);
    lid.position.set(0, (D / 2) * Math.cos(0.35), D / 2 + 0.1);
    lid.rotation.x = -0.35;

    // Three rockets lying side by side, warheads to the +X end.
    const rockets = new THREE.Group();
    const along = (g) => g.rotateZ(-Math.PI / 2);
    const bodies = [], tips = [];
    for (let i = 0; i < 3; i++) {
      const zz = (i - 1) * 0.2, y = 0.2; // resting on packing blocks
      bodies.push(along(new THREE.CylinderGeometry(0.02, 0.02, 0.6, 8)).translate(-0.18, y, zz)); // motor
      bodies.push(along(new THREE.CylinderGeometry(0.055, 0.055, 0.18, 10)).translate(0.21, y, zz)); // warhead
      bodies.push(along(new THREE.CylinderGeometry(0.008, 0.055, 0.17, 10)).translate(0.385, y, zz)); // nose
      tips.push(along(new THREE.CylinderGeometry(0.01, 0.01, 0.03, 6)).translate(0.48, y, zz));
    }
    add(mergeGeometries(bodies), m.rocket, rockets);
    add(mergeGeometries(tips), m.tip, rockets);
    group.add(rockets);
    this.group.add(group);

    this.world.addBox(x, H / 2, z, W, H, D, yaw, { material: 'wood' });
    const crate = { position: new THREE.Vector3(x, 0, z), rockets, ready: true, respawnT: 0 };
    this.rocketCrates.push(crate);
    return crate;
  }

  // -------------------------------------------------------------- ground deco

  helipad(x, z) {
    const g = new THREE.PlaneGeometry(17, 17);
    g.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(g, this.mats.helipad);
    m.position.set(x, 0.015, z);
    m.receiveShadow = true;
    m.renderOrder = -5;
    this.group.add(m);
  }

  /** Soft-edged decals on the ground: [x, z, size] each. */
  groundPatches(list, material) {
    const parts = list.map(([x, z, size], i) => {
      const g = new THREE.PlaneGeometry(size, size * (0.6 + this.rng() * 0.5));
      g.rotateX(-Math.PI / 2);
      g.rotateY(this.rng() * Math.PI);
      g.translate(x, 0.02 + i * 0.0015, z);
      return g;
    });
    const m = new THREE.Mesh(mergeGeometries(parts), material);
    m.receiveShadow = true;
    m.renderOrder = -6;
    this.group.add(m);
  }

  snowPatches(list) {
    this.groundPatches(list, this.mats.snowPatch);
  }

  // =================================================================== desert

  /** A batch created on first use, so maps that never need it add nothing. */
  _lazyBatch(name, makeGeometry, material, opts) {
    if (!this._lazy[name]) this._lazy[name] = new Batch(makeGeometry(), material, opts);
    return this._lazy[name];
  }

  _lazyMat(name, opts) {
    if (!this._lazyMats[name]) this._lazyMats[name] = new THREE.MeshStandardMaterial(opts);
    return this._lazyMats[name];
  }

  /**
   * One block of mud-brick wall. UVs are in metres (one texture tile = ADOBE_TILE m)
   * so long and short walls show the plaster at the same scale; everything is
   * merged into a single mesh in finish(). tint: [r, g, b] multiplier.
   */
  _adobeBox(x, y, z, sx, sy, sz, yaw, tint, collider = null) {
    const g = new THREE.BoxGeometry(sx, sy, sz);
    const uv = g.attributes.uv, pos = g.attributes.position;
    // Face order of BoxGeometry: +x, -x, +y, -y, +z, -z (4 vertices each).
    const dims = [[sz, sy], [sz, sy], [sx, sz], [sx, sz], [sx, sy], [sx, sy]];
    const ou = this.rng(), ov = this.rng();
    const col = new Float32Array(pos.count * 3);
    for (let i = 0; i < uv.count; i++) {
      const [du, dv] = dims[(i / 4) | 0];
      uv.setXY(i, uv.getX(i) * du / ADOBE_TILE + ou, uv.getY(i) * dv / ADOBE_TILE + ov);
      // Darker where the wall meets the ground: dust, splashback, shade.
      const wy = y + pos.getY(i);
      const grime = wy < 0.3 ? 0.74 : 1;
      col[i * 3] = tint[0] * grime; col[i * 3 + 1] = tint[1] * grime; col[i * 3 + 2] = tint[2] * grime;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.rotateY(yaw);
    g.translate(x, y, z);
    this._adobe.push(g);
    if (collider) this.world.addBox(x, y, z, sx, sy, sz, yaw, { material: 'sand', ...collider });
  }

  /** Plaster colour for one building: whitewashed, plain mud or ochre. */
  _adobeTint(kind = null) {
    const r = this.rng();
    const k = kind ?? (r < 0.25 ? 'white' : r < 0.75 ? 'mud' : 'ochre');
    const v = 0.94 + this.rng() * 0.1;
    if (k === 'white') return [1.12 * v, 1.1 * v, 1.06 * v];
    if (k === 'ochre') return [1.02 * v, 0.88 * v, 0.72 * v];
    return [v, 0.97 * v, 0.92 * v];
  }

  /** Mud-brick perimeter with buttresses and a wooden gate on the south side. */
  mudWall(half) {
    const H = 3.2, panel = 4, T = 0.5;
    const tint = this._adobeTint('mud');
    const sides = [
      (i) => [i, -half, 0], (i) => [i, half, 0], (i) => [-half, i, Math.PI / 2], (i) => [half, i, Math.PI / 2],
    ];
    for (let i = -half + panel / 2; i < half; i += panel) {
      sides.forEach((at, s) => {
        if (s === 1 && Math.abs(i) <= 4) return; // gate
        const [x, z, yaw] = at(i);
        const h = H + this.rng() * 0.45; // uneven, hand-built top
        this._adobeBox(x, h / 2, z, panel + 0.04, h, T, yaw, tint);
      });
    }
    for (let i = -half; i <= half; i += 8) {
      sides.forEach((at, s) => {
        if (s === 1 && Math.abs(i) <= 4) return;
        const [x, z, yaw] = at(i);
        this._adobeBox(x, (H + 0.2) / 2, z, 0.9, H + 0.2, 0.9, yaw, tint);
      });
    }
    const span = half * 2 + 1;
    for (const [x, z, sx, sz] of [[0, -half, span, 0.5], [0, half, span, 0.5], [-half, 0, 0.5, span], [half, 0, 0.5, span]]) {
      this.world.addBox(x, H / 2, z, sx, H, sz, 0, { material: 'sand' });
    }

    // Gate: thick pillars, a timber lintel and two plank doors.
    this._adobeBox(-4.5, 2.1, half, 1.2, 4.2, 1.2, 0, tint);
    this._adobeBox(4.5, 2.1, half, 1.2, 4.2, 1.2, 0, tint);
    this.b.timber.add(0, 3.6, half, 0, 0, 0, 8.4, 0.3, 0.5, this._grey(0.7, 0.12));
    const doorGeo = new THREE.BoxGeometry(3.95, 3.2, 0.14);
    this._mesh(doorGeo, this.mats.timber, -1.98, 1.6, half);
    this._mesh(doorGeo, this.mats.timber, 1.98, 1.6, half);
    for (const y of [0.5, 2.7]) this.b.dark.add(0, y, half - 0.09, 0, 0, 0, 7.6, 0.12, 0.03);
  }

  /**
   * A flat-roofed mud-brick house with a walkable interior.
   * x, z: centre; w, d: outer size along x / z; h: wall height.
   * doors: sides with a doorway, e.g. 'sw' ('n' is -Z, 'e' is +X).
   * opts.ladder: side with a ladder to the roof (axis-aligned houses only).
   * opts.doorOffset: { side: offset along that wall }.
   */
  adobeHouse(x, z, w, d, h, doors, opts = {}) {
    const T = 0.35, DW = 1.8, DH = 2.3;
    const tint = opts.tint ? this._adobeTint(opts.tint) : this._adobeTint();
    const wood = () => this._grey(0.6 + this.rng() * 0.2, 0.15);
    const hole = this._lazyBatch('hole', () => new THREE.BoxGeometry(1, 1, 1),
      this._lazyMat('hole', { color: 0x0d0a08, roughness: 1 }), { cast: false, receive: false });
    const { timber } = this.b;
    const put = (lx, y, lz, sx, sy, sz, collider) => this._adobeBox(x + lx, y, z + lz, sx, sy, sz, 0, tint, collider);
    const wall = { cover: true };

    const sides = {
      n: { alongX: true, at: -d / 2 + T / 2, len: w, out: -1 },
      s: { alongX: true, at: d / 2 - T / 2, len: w, out: 1 },
      e: { alongX: false, at: w / 2 - T / 2, len: d - 2 * T, out: 1 },
      w: { alongX: false, at: -w / 2 + T / 2, len: d - 2 * T, out: -1 },
    };
    // A box on a side: c = position along the wall, y / sy vertical, depth = thickness.
    const onSide = (sd, c, y, len, sy, depth, collider) => (sd.alongX
      ? put(c, y, sd.at, len, sy, depth, collider)
      : put(sd.at, y, c, depth, sy, len, collider));
    const toWorld = (sd, c, out) => (sd.alongX ? [x + c, z + sd.at + out * sd.out] : [x + sd.at + out * sd.out, z + c]);

    for (const [name, sd] of Object.entries(sides)) {
      const hasDoor = doors.includes(name);
      const off = (opts.doorOffset && opts.doorOffset[name]) || 0;
      const segs = hasDoor ? [[-sd.len / 2, off - DW / 2], [off + DW / 2, sd.len / 2]] : [[-sd.len / 2, sd.len / 2]];
      for (const [a, b] of segs) {
        if (b - a > 0.05) onSide(sd, (a + b) / 2, h / 2, b - a, h, T, wall);
      }
      if (hasDoor) {
        onSide(sd, off, (h + DH) / 2, DW, h - DH, T, { cover: false });
        const [bx, bz] = toWorld(sd, off, 0);
        timber.add(bx, DH + 0.08, bz, 0, sd.alongX ? 0 : Math.PI / 2, 0, DW + 0.5, 0.16, T + 0.12, wood());
      }

      // Windows: dark recesses with a timber lintel, kept clear of doors and ladders.
      const levels = h > 4.5 ? [1.7, h - 1.5] : [1.7];
      const count = Math.max(1, Math.floor(sd.len / 3.4));
      for (let k = 0; k < count; k++) {
        const c = -sd.len / 2 + (k + 0.5) * (sd.len / count);
        if (hasDoor && Math.abs(c - off) < DW) continue;
        if (opts.ladder === name && Math.abs(c) < 1.4) continue;
        for (const wy of levels) {
          if (wy === 1.7 && hasDoor && this.rng() < 0.3) continue;
          const [wx, wz] = toWorld(sd, c, 0);
          const rot = sd.alongX ? 0 : Math.PI / 2;
          hole.add(wx, wy, wz, 0, rot, 0, 0.7, 0.85, T + 0.04);
          timber.add(wx, wy + 0.5, wz, 0, rot, 0, 1.0, 0.12, T + 0.1, wood());
        }
      }
    }

    // Flat roof on timber beams (vigas) that poke out through the walls.
    put(0, h + 0.125, 0, w + 0.1, 0.25, d + 0.1, { cover: false });
    const beams = Math.max(3, Math.round(w / 1.3));
    for (let k = 0; k < beams; k++) {
      const bx = x - w / 2 + (k + 0.5) * (w / beams);
      timber.add(bx, h - 0.18, z, 0, 0, 0, 0.17, 0.17, d + 0.7, wood());
    }

    // Parapet around the roof. Walkable roofs (with a ladder) get colliders and a gap at the ladder.
    const P = 0.55, PT = 0.25, py = h + 0.25 + P / 2;
    const roofCollider = opts.ladder ? { cover: true } : null;
    for (const [name, sd] of Object.entries(sides)) {
      const len = sd.alongX ? w + 0.1 : d + 0.1 - 2 * PT;
      const at = sd.alongX ? (d + 0.1) / 2 - PT / 2 : (w + 0.1) / 2 - PT / 2;
      const s2 = { ...sd, at: sd.out * at };
      const segs = opts.ladder === name ? [[-len / 2, -0.7], [0.7, len / 2]] : [[-len / 2, len / 2]];
      for (const [a, b] of segs) onSide(s2, (a + b) / 2, py, b - a, P, PT, roofCollider);
    }

    if (opts.ladder) {
      const sd = sides[opts.ladder];
      const top = h + 0.25;
      const [lx, lz] = toWorld(sd, 0, T / 2 + 0.12);
      const rot = sd.alongX ? 0 : Math.PI / 2;
      const rails = top + 1.0;
      for (const s of [-0.3, 0.3]) {
        const [ox, oz] = sd.alongX ? [s, 0] : [0, s];
        timber.add(lx + ox, rails / 2, lz + oz, 0, 0, 0, 0.07, rails, 0.07, this._grey(0.8, 0.12));
      }
      for (let y = 0.3; y < top; y += 0.32) timber.add(lx, y, lz, 0, rot, 0, 0.6, 0.045, 0.045, this._grey(0.75, 0.12));
      const [zx, zz] = toWorld(sd, 0, T / 2 + 0.5);
      this.world.addLadder(zx, zz, sd.alongX ? 1.2 : 1.0, sd.alongX ? 1.0 : 1.2, top + 0.12);
    }
  }

  /** Stone well with a timber frame in the middle of the square. */
  well(x, z) {
    const ring = new THREE.CylinderGeometry(1.15, 1.25, 0.9, 18);
    this._mesh(ring, this.mats.concreteDark, x, 0.45, z);
    const water = new THREE.Mesh(new THREE.CircleGeometry(0.92, 18).rotateX(-Math.PI / 2),
      this._lazyMat('water', { color: 0x050505, roughness: 0.1, metalness: 0.2 }));
    water.position.set(x, 0.91, z);
    this.group.add(water);
    const wood = this._grey(0.65, 0.15);
    this.b.timber.add(x - 1.0, 1.15, z, 0, 0, 0, 0.14, 2.3, 0.14, wood);
    this.b.timber.add(x + 1.0, 1.15, z, 0, 0, 0, 0.14, 2.3, 0.14, wood);
    this.b.timber.add(x, 2.2, z, 0, 0, 0, 2.3, 0.12, 0.12, wood);
    this.b.dark.add(x, 1.55, z, 0, 0, 0, 0.02, 1.2, 0.02);
    this.b.crateS.add(x, 0.98, z, 0, 0.4, 0, 0.4, 0.5, 0.6, this._grey(0.8));
    this.world.addBox(x, 0.45, z, 2.4, 0.9, 2.4, 0, { material: 'concrete', cover: true });
  }

  /** Market stall: a counter with goods under a striped awning. color: awning tint. */
  marketStall(x, z, yaw, color) {
    const awning = this._lazyBatch('awning', () => new THREE.BoxGeometry(1, 1, 1), this.mats.awning);
    const wood = this._grey(0.7, 0.15);
    const at = (lx, lz) => { const [wx, wz] = rotXZ(lx, lz, yaw); return [x + wx, z + wz]; };
    for (const [lx, lz, ph] of [[-1.4, 0.9, 2.5], [1.4, 0.9, 2.5], [-1.4, -0.9, 2.1], [1.4, -0.9, 2.1]]) {
      const [px, pz] = at(lx, lz);
      this.b.timber.add(px, ph / 2, pz, 0, yaw, 0, 0.1, ph, 0.1, wood);
    }
    const [ax, az] = at(0, 0);
    awning.add(ax, 2.33, az, -0.22, yaw, 0, 3.2, 0.03, 2.2, new THREE.Color(color));
    const [cx, cz] = at(0, 0.55);
    this.b.crateL.add(cx, 0.45, cz, 0, yaw, 0, 2.4 / 1.1, 0.9 / 1.1, 0.8 / 1.1, this._grey(0.85));
    for (const lx of [-0.8, 0.1, 0.8]) {
      const [gx, gz] = at(lx, 0.55);
      this.b.crateS.add(gx, 1.1, gz, 0, yaw + (this.rng() - 0.5) * 0.4, 0, 0.7, 1, 0.9, this._grey(0.75 + this.rng() * 0.25));
    }
    this.world.addBox(cx, 0.45, cz, 2.4, 0.9, 0.8, yaw, { material: 'wood', cover: true });
  }

  /** A palm inside the walls (with a trunk collider). */
  palm(x, z, yaw = 0, s = 1) {
    const palms = this._lazyBatch('palm', palmGeometry, this.mats.palm);
    palms.add(x, -0.05, z, 0, yaw, 0, s, s, s);
    this.world.addBox(x, 2, z, 0.45 * s, 4, 0.45 * s, 0, { material: 'wood' });
  }

  /** Clay jars by doorways and stalls (decoration only). list: [x, z, scale] */
  jars(list) {
    const jar = this._lazyBatch('jar', () => {
      const pts = [[0, 0], [0.16, 0.02], [0.26, 0.18], [0.27, 0.32], [0.2, 0.5], [0.1, 0.6], [0.12, 0.66], [0.1, 0.68]]
        .map(([r, y]) => new THREE.Vector2(r, y));
      return new THREE.LatheGeometry(pts, 12);
    }, this._lazyMat('clay', { color: 0xa45a3a, roughness: 0.9 }));
    for (const [x, z, s] of list) {
      const v = 0.8 + this.rng() * 0.3;
      jar.add(x, 0, z, 0, this.rng() * 6, 0, s, s, s, new THREE.Color(v, v, v));
    }
  }
}
