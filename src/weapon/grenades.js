// Hand grenades. The player holds G to see the throw arc and releases to throw;
// enemies throw them too. Pooled meshes, bouncing ballistics, a fuse and a blast.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GRENADE } from './weaponDefs.js';
import { clamp, damp } from '../core/noise.js';

const MAX_LIVE = 10;
const RADIUS = 0.06;
const GRAVITY = 15;
const ARC_DOTS = 28;
const ARC_STEP = 0.045; // seconds between preview dots
const RELEASE_AT = 0.16; // the grenade leaves the hand this long into the throw
const THROW_TIME = 0.45;
const COOLDOWN = 0.85;

const _dir = new THREE.Vector3();
const _right = new THREE.Vector3();
const _d = new THREE.Vector3();
const _p = new THREE.Vector3();
const _v = new THREE.Vector3();
const _n = new THREE.Vector3();
const _dummy = new THREE.Object3D();
const UP = new THREE.Vector3(0, 1, 0);

function grenadeGeometry() {
  const body = new THREE.SphereGeometry(0.052, 10, 8).scale(1, 1.2, 1);
  const cap = new THREE.CylinderGeometry(0.018, 0.022, 0.03, 8).translate(0, 0.07, 0);
  const lever = new THREE.BoxGeometry(0.012, 0.07, 0.006).translate(0.03, 0.035, 0);
  return mergeGeometries([body, cap, lever]);
}

/**
 * One ballistic step with bouncing. Mutates pos / vel and returns the impact
 * speed (0 when nothing was hit); the surface normal is left in `_n`.
 */
function step(world, pos, vel, dt) {
  vel.y -= GRAVITY * dt;
  const speed = vel.length();
  const dist = speed * dt;
  let impact = 0;
  if (dist > 1e-6) {
    _d.copy(vel).divideScalar(speed);
    const hit = world.raycast(pos, _d, dist + RADIUS);
    if (hit) {
      pos.addScaledVector(_d, Math.max(0, hit.dist - RADIUS));
      const vn = vel.dot(hit.normal);
      if (vn < 0) {
        impact = -vn;
        _n.copy(hit.normal);
        vel.addScaledVector(hit.normal, -vn); // keep the tangential part
        const settle = hit.normal.y > 0.7 && impact < 1.7;
        vel.multiplyScalar(settle ? Math.exp(-6 * dt) : 0.7);
        if (!settle) vel.addScaledVector(hit.normal, impact * 0.36);
      }
    } else {
      pos.addScaledVector(_d, dist);
    }
  }
  if (pos.y <= RADIUS) {
    pos.y = RADIUS;
    if (vel.y < 0) vel.y = 0;
    const k = Math.exp(-2.5 * dt); // rolling friction
    vel.x *= k;
    vel.z *= k;
  }
  const b = world.bounds - 0.3;
  if (Math.abs(pos.x) > b) { pos.x = clamp(pos.x, -b, b); vel.x *= -0.4; }
  if (Math.abs(pos.z) > b) { pos.z = clamp(pos.z, -b, b); vel.z *= -0.4; }
  return impact;
}

export class Grenades {
  constructor(game) {
    this.game = game;
    const scene = game.scene;

    const geo = grenadeGeometry();
    const mat = new THREE.MeshStandardMaterial({ color: 0x2f3a24, roughness: 0.6, metalness: 0.5 });
    this.live = [];
    for (let i = 0; i < MAX_LIVE; i++) {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = true;
      mesh.visible = false;
      scene.add(mesh);
      this.live.push({
        mesh, pos: new THREE.Vector3(), vel: new THREE.Vector3(), fuse: 0, active: false,
        owner: 'player', spin: new THREE.Vector3(), trailT: 0,
      });
    }

    // Throw preview: a dotted arc and a ring where it first lands.
    const arcMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(2.2, 1.9, 0.9), transparent: true, opacity: 0.85, depthWrite: false, fog: false,
    });
    this.arc = new THREE.InstancedMesh(new THREE.SphereGeometry(0.03, 6, 4), arcMat, ARC_DOTS);
    this.arc.count = 0;
    this.arc.frustumCulled = false;
    this.arc.visible = false;
    this.arc.renderOrder = 12;
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.32, 0.42, 24), arcMat);
    this.ring.visible = false;
    this.ring.renderOrder = 12;
    scene.add(this.arc, this.ring);

    this.reset();
  }

  reset() {
    this.count = GRENADE.start;
    this.aiming = false;
    this.throwT = -1;
    this.released = false;
    this.cooldown = 0;
    this.pose = 0;
    this.arc.visible = this.ring.visible = false;
    for (const g of this.live) {
      g.active = false;
      g.mesh.visible = false;
    }
  }

  setPrewarm(on) {
    this.live[0].mesh.visible = on;
    this.arc.visible = this.ring.visible = on;
    this.arc.count = on ? 1 : 0;
  }

  /** True while the player is aiming or throwing (the gun is lowered). */
  get busy() { return this.aiming || this.throwT >= 0; }

  add(n = 1) {
    if (this.count >= GRENADE.max) return false;
    this.count = Math.min(GRENADE.max, this.count + n);
    return true;
  }

  // ---------------------------------------------------------------- throwing

  /** Start position and velocity of a throw along the player's line of sight. */
  _launch(pos, vel) {
    const { camera, player, world } = this.game;
    camera.getWorldDirection(_dir);
    _right.setFromMatrixColumn(camera.matrixWorld, 0);
    pos.copy(camera.position).addScaledVector(_dir, 0.45).addScaledVector(_right, -0.18);
    pos.y -= 0.1;
    // Never start on the far side of a wall the player is hugging.
    if (world.blocked(camera.position, pos)) pos.copy(camera.position);
    // Aim a little above the line of sight so a level throw still carries.
    _dir.addScaledVector(UP, GRENADE.lift).normalize();
    vel.copy(_dir).multiplyScalar(GRENADE.speed);
    vel.x += player.velocity.x * 0.6;
    vel.z += player.velocity.z * 0.6;
  }

  spawn(pos, vel, owner = 'player', fuse = GRENADE.fuse) {
    let g = this.live.find((x) => !x.active);
    if (!g) g = this.live.reduce((a, b) => (a.fuse < b.fuse ? a : b)); // recycle the one about to go off
    g.active = true;
    g.pos.copy(pos);
    g.vel.copy(vel);
    g.fuse = fuse;
    g.owner = owner;
    g.trailT = 0;
    g.spin.set(8 + Math.random() * 8, Math.random() * 4, 6 + Math.random() * 6);
    g.mesh.position.copy(pos);
    g.mesh.visible = true;
    return g;
  }

  /**
   * Lob a grenade from `from` so it lands near `target` (used by enemies).
   * Returns the fuse length, timed to go off shortly after it lands.
   */
  lob(from, target, owner) {
    const dx = target.x - from.x, dz = target.z - from.z;
    const dist = Math.hypot(dx, dz);
    const T = clamp(dist / 13, 0.9, 2.1);
    _v.set(dx / T, (target.y - from.y + 0.5 * GRAVITY * T * T) / T, dz / T);
    const fuse = T + 1.0 + Math.random() * 0.4;
    this.spawn(from, _v, owner, fuse);
    this.game.audio.throwWhoosh(from);
    return fuse;
  }

  _updateArc() {
    const world = this.game.world;
    this._launch(_p, _v);
    let n = 0, landed = false;
    for (let i = 0; i < ARC_DOTS * 3 && n < ARC_DOTS; i++) {
      const impact = step(world, _p, _v, ARC_STEP / 3);
      if (impact > 0 || _p.y <= RADIUS + 1e-4) {
        landed = true;
        if (impact === 0) _n.copy(UP);
        break;
      }
      if (i % 3 === 2) {
        _dummy.position.copy(_p);
        _dummy.scale.setScalar(1 - 0.5 * (n / ARC_DOTS));
        _dummy.updateMatrix();
        this.arc.setMatrixAt(n++, _dummy.matrix);
      }
    }
    this.arc.count = n;
    this.arc.instanceMatrix.needsUpdate = true;
    this.ring.visible = landed;
    if (landed) {
      this.ring.position.copy(_p).addScaledVector(_n, 0.03 - RADIUS);
      this.ring.quaternion.setFromUnitVectors(_dir.set(0, 0, 1), _n);
    }
  }

  // ------------------------------------------------------------------ update

  update(dt) {
    const { input, player, weapon, audio, particles, explosions, stats } = this.game;

    this.cooldown -= dt;
    if (!player.alive) {
      this.aiming = false;
    } else if (!this.aiming && this.throwT < 0 && this.count > 0 && this.cooldown <= 0 &&
        !weapon.switching && input.pressed('KeyG')) {
      this.aiming = true;
      audio.pinPull();
    }
    if (this.aiming) {
      if (input.down('KeyG')) {
        this._updateArc();
      } else {
        this.aiming = false;
        this.throwT = 0;
        this.released = false;
      }
    }
    if (this.throwT >= 0) {
      this.throwT += dt;
      if (!this.released && this.throwT >= RELEASE_AT) {
        this.released = true;
        this._launch(_p, _v);
        this.spawn(_p, _v, 'player');
        this.count--;
        stats.grenades++;
        audio.throwWhoosh();
      }
      if (this.throwT >= THROW_TIME) {
        this.throwT = -1;
        this.cooldown = COOLDOWN;
      }
    }
    this.arc.visible = this.aiming;
    if (!this.aiming) this.ring.visible = false;
    const poseTarget = this.aiming || (this.throwT >= 0 && this.throwT < THROW_TIME - 0.12) ? 1 : 0;
    this.pose += (poseTarget - this.pose) * damp(16, dt);

    const world = this.game.world;
    const sub = dt > 0.02 ? 2 : 1;
    for (const g of this.live) {
      if (!g.active) continue;
      g.fuse -= dt;
      for (let i = 0; i < sub; i++) {
        const impact = step(world, g.pos, g.vel, dt / sub);
        if (impact > 1.2) {
          audio.grenadeBounce(g.pos, impact);
          g.spin.multiplyScalar(0.6);
        }
      }
      const speed = g.vel.length();
      const k = Math.min(1, speed / 6) * dt;
      g.mesh.position.copy(g.pos);
      g.mesh.rotation.x += g.spin.x * k;
      g.mesh.rotation.y += g.spin.y * k;
      g.mesh.rotation.z += g.spin.z * k;

      g.trailT -= dt;
      if (g.trailT <= 0 && speed > 3) {
        g.trailT = 0.05;
        particles.smoke(g.pos, { count: 1, size: 0.22, life: 0.7, dark: 0.7, spread: 0.02, rise: 0.15 });
      }

      if (g.fuse <= 0) {
        g.active = false;
        g.mesh.visible = false;
        explosions.explode(g.pos.clone(), {
          radius: GRENADE.radius, damage: GRENADE.damage, playerDamage: GRENADE.playerDamage,
          scale: 0.8, fire: 2.5, cause: 'grenade', owner: g.owner,
        });
      }
    }
  }
}
