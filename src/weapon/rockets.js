// RPG rockets: pooled projectiles that fly (motor boost, then a gentle drop),
// leave a smoke trail, and blow up on contact through the shared explosion
// system. Also handles the rocket crates in the level that refill the launcher.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const MAX_LIVE = 6;
const TRAIL_STEP = 0.4; // metres between smoke puffs
const CRATE_RANGE = 1.7; // how close the player must walk to a crate
const CRATE_GIVE = 3; // rockets per crate
const CRATE_RESPAWN = 45; // seconds until an emptied crate is restocked

const AXIS_Z = new THREE.Vector3(0, 0, 1);
const _d = new THREE.Vector3();
const _p = new THREE.Vector3();
const _q = new THREE.Vector3();
const _t = new THREE.Vector3();

/** A small rocket pointing down +Z: warhead in front, fins at the back. */
function rocketGeometry() {
  const z = (g) => g.rotateX(Math.PI / 2);
  const parts = [
    z(new THREE.CylinderGeometry(0.045, 0.045, 0.14, 10)).translate(0, 0, 0.12), // warhead body
    z(new THREE.CylinderGeometry(0.006, 0.045, 0.13, 10)).translate(0, 0, 0.255), // nose cone
    z(new THREE.CylinderGeometry(0.045, 0.022, 0.06, 10)).translate(0, 0, 0.02), // taper
    z(new THREE.CylinderGeometry(0.02, 0.02, 0.24, 8)).translate(0, 0, -0.13), // motor
  ];
  for (let i = 0; i < 4; i++) {
    const fin = new THREE.BoxGeometry(0.004, 0.07, 0.07).translate(0, 0.04, -0.22);
    fin.rotateZ((i * Math.PI) / 2 + Math.PI / 4);
    parts.push(fin);
  }
  return mergeGeometries(parts.map((g) => g.toNonIndexed()));
}

export class Rockets {
  constructor(game) {
    this.game = game;
    const geo = rocketGeometry();
    const mat = new THREE.MeshStandardMaterial({ color: 0x3e4730, roughness: 0.6, metalness: 0.35 });
    this.live = [];
    for (let i = 0; i < MAX_LIVE; i++) {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = true;
      mesh.visible = false;
      game.scene.add(mesh);
      this.live.push({ mesh, pos: new THREE.Vector3(), vel: new THREE.Vector3(), age: 0, trail: 0, p: null, owner: 'player', active: false });
    }
    // The motor glow. Always in the scene: adding / removing lights recompiles shaders.
    this.light = new THREE.PointLight(0xff8a3a, 0, 14, 2);
    game.scene.add(this.light);

    this.crates = game.level.rocketCrates || [];
    this.reset();
  }

  reset() {
    for (const r of this.live) {
      r.active = false;
      r.mesh.visible = false;
    }
    this.light.intensity = 0;
    for (const c of this.crates) this._restock(c);
  }

  setPrewarm(on) {
    this.live[0].mesh.visible = on;
  }

  /** Fire a rocket. `dir` must be normalized; `p` is the weapon's projectile block. */
  launch(pos, dir, p, owner = 'player') {
    let r = this.live.find((x) => !x.active);
    if (!r) r = this.live.reduce((a, b) => (a.age > b.age ? a : b)); // reuse the oldest
    r.active = true;
    r.p = p;
    r.owner = owner;
    r.age = 0;
    r.trail = 0;
    r.pos.copy(pos);
    r.vel.copy(dir).multiplyScalar(p.speed);
    r.mesh.position.copy(pos);
    r.mesh.quaternion.setFromUnitVectors(AXIS_Z, dir);
    r.mesh.visible = true;
    return r;
  }

  _detonate(r, at, barrel = null) {
    const { explosions } = this.game;
    r.active = false;
    r.mesh.visible = false;
    // A direct hit sets the barrel off on the spot, on top of the rocket's own blast.
    if (barrel) explosions.detonate(barrel);
    const p = r.p;
    explosions.explode(at.clone(), {
      radius: p.radius, damage: p.damage, playerDamage: p.playerDamage,
      scale: p.scale, fire: p.fire, cause: 'rpg', owner: r.owner,
    });
  }

  /** Smoke puffs evenly spaced along the path flown this frame (r.trail carries the leftover). */
  _trail(r, from, to, burning) {
    const { particles } = this.game;
    const len = from.distanceTo(to);
    let s = TRAIL_STEP - r.trail;
    for (; s < len; s += TRAIL_STEP) {
      _t.lerpVectors(from, to, s / len);
      particles.emit({
        pos: _t, vel: new THREE.Vector3((Math.random() - 0.5) * 0.4, 0.15 + Math.random() * 0.25, (Math.random() - 0.5) * 0.4),
        life: 1.6 + Math.random() * 1.0,
        size0: 0.55 + Math.random() * 0.15, size1: 1.5 + Math.random() * 0.9,
        color0: [0.62, 0.6, 0.58, 0.6], color1: [0.78, 0.78, 0.8, 0],
        frame: 0, drag: 1.8, rise: 0.25, fadeIn: 0.05, wind: 1, spin: (Math.random() - 0.5) * 0.6,
      });
    }
    r.trail = len - (s - TRAIL_STEP); // distance flown since the last puff
    if (burning) {
      particles.emit({
        pos: to, life: 0.07, size0: 0.42, size1: 0.2,
        color0: [18, 9, 3, 1], color1: [6, 1.5, 0.3, 0],
        frame: 1, additive: true, spin: 0,
      });
    }
  }

  _restock(c) {
    c.ready = true;
    c.respawnT = 0;
    c.rockets.visible = true;
  }

  _updateCrates(dt) {
    const { player, weapon, audio, hud } = this.game;
    const slot = weapon.slots.find((s) => s.def.projectile);
    if (!slot) return;
    for (const c of this.crates) {
      if (!c.ready) {
        c.respawnT -= dt;
        if (c.respawnT <= 0) this._restock(c);
        continue;
      }
      if (!player.alive) continue;
      const dx = player.position.x - c.position.x, dz = player.position.z - c.position.z;
      if (dx * dx + dz * dz > CRATE_RANGE * CRATE_RANGE) continue;
      const give = Math.min(CRATE_GIVE, slot.def.reserveMax - slot.reserve);
      if (give <= 0) continue; // launcher already full: leave the crate for later
      slot.reserve += give;
      c.ready = false;
      c.respawnT = CRATE_RESPAWN;
      c.rockets.visible = false;
      audio.pickup();
      if (hud) hud.killFeed(`Rockets`, give);
    }
  }

  update(dt) {
    const { world, enemies } = this.game;
    let glow = null;

    for (const r of this.live) {
      if (!r.active) continue;
      const p = r.p;
      r.age += dt;
      const burning = r.age < p.burn;
      _d.copy(r.vel).normalize();
      if (burning) r.vel.addScaledVector(_d, (p.boost / p.burn) * dt);
      else r.vel.y -= p.gravity * dt;

      const speed = r.vel.length();
      const step = speed * dt;
      _d.copy(r.vel).divideScalar(speed);
      _p.copy(r.pos);

      const hit = world.raycast(r.pos, _d, step);
      const reach = hit ? hit.dist : step;
      const enemyHit = enemies.raycast(r.pos, _d, reach);
      const groundT = _d.y < 0 ? (r.pos.y - 0.05) / -_d.y : Infinity;

      if (enemyHit && enemyHit.dist <= groundT) {
        this._trail(r, _p, enemyHit.point, burning);
        this._detonate(r, enemyHit.point.addScaledVector(_d, -0.15));
        continue;
      }
      if (hit && hit.dist <= groundT) {
        // Back off along the surface normal so the wall does not block its own blast.
        const at = hit.point.clone().addScaledVector(hit.normal, 0.3);
        this._trail(r, _p, at, burning);
        this._detonate(r, at, hit.collider && hit.collider.barrel && hit.collider.barrel.alive ? hit.collider.barrel : null);
        continue;
      }
      if (groundT <= step) {
        const at = r.pos.clone().addScaledVector(_d, groundT);
        at.y = 0.15;
        this._trail(r, _p, at, burning);
        this._detonate(r, at);
        continue;
      }
      r.pos.addScaledVector(_d, step);
      if (r.age >= p.life) {
        this._detonate(r, r.pos); // self-destruct at the end of its flight
        continue;
      }

      r.mesh.position.copy(r.pos);
      r.mesh.quaternion.setFromUnitVectors(AXIS_Z, _d);
      // Puffs start a little behind the fins.
      _q.copy(r.pos).addScaledVector(_d, -0.3);
      _p.addScaledVector(_d, -0.3);
      this._trail(r, _p, _q, burning);
      if (burning) glow = r;
    }

    if (glow) {
      this.light.position.copy(glow.pos);
      this.light.intensity = 60;
    } else {
      this.light.intensity = 0;
    }

    this._updateCrates(dt);
  }
}
