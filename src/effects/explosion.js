// Explosions and fires: explosive barrels (with cook-off when shot), the blast
// itself (flash, fireball, smoke column, debris, light, scorch mark, camera shake,
// area damage, chain reactions) and lingering fires afterwards.

import * as THREE from 'three';

const BLAST_RADIUS = 8;
const BLAST_DAMAGE = 140;
const PLAYER_BLAST_DAMAGE = 85;
const COOK_OFF_TIME = 2.6; // a punctured barrel burns this long before exploding
const FIRE_TIME = 11; // lingering fire after the blast
const MAX_SCORCH = 16;

const rand = (a, b) => a + Math.random() * (b - a);
const _v = new THREE.Vector3();
const _c = new THREE.Vector3();
const _dummy = new THREE.Object3D();

function scorchTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0, 'rgba(8,7,6,0.95)');
  grad.addColorStop(0.45, 'rgba(18,15,12,0.8)');
  grad.addColorStop(0.75, 'rgba(30,26,22,0.35)');
  grad.addColorStop(1, 'rgba(30,26,22,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  // radial streaks
  g.strokeStyle = 'rgba(10,9,8,0.45)';
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2 + Math.sin(i * 7.1) * 0.2;
    const r = 36 + Math.abs(Math.sin(i * 3.7)) * 26;
    g.lineWidth = 1 + (i % 3);
    g.beginPath();
    g.moveTo(64 + Math.cos(a) * 18, 64 + Math.sin(a) * 18);
    g.lineTo(64 + Math.cos(a) * r, 64 + Math.sin(a) * r);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Explosions {
  constructor(game) {
    this.game = game;
    this.pending = []; // chain reactions waiting to go off
    this.fires = [];

    // One dedicated light, always in the scene (changing light count recompiles shaders).
    this.light = new THREE.PointLight(0xff9a4a, 0, 40, 2);
    game.scene.add(this.light);
    this.lightT = 10;
    this.lightPeak = 900;

    this.scorch = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({
        map: scorchTexture(), transparent: true, depthWrite: false, roughness: 1,
        polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
      }),
      MAX_SCORCH,
    );
    this.scorch.count = 0;
    this.scorch.receiveShadow = true;
    this.scorch.frustumCulled = false;
    this.scorch.renderOrder = -3;
    game.scene.add(this.scorch);
    this.nextScorch = 0;
  }

  reset() {
    this.pending.length = 0;
    this.fires.length = 0;
    this.scorch.count = 0;
    this.nextScorch = 0;
    this.light.intensity = 0;
    this.lightT = 10;
    for (const b of this.game.level.barrels) this._restore(b);
  }

  setPrewarm(on) {
    this.scorch.count = on ? 1 : 0;
  }

  /** Bring destroyed barrels back (new wave). */
  restoreBarrels() {
    const player = this.game.player.position;
    for (const b of this.game.level.barrels) {
      if (!b.alive && b.position.distanceTo(player) > 12) this._restore(b);
    }
  }

  _restore(b) {
    b.alive = true;
    b.health = 60;
    b.burning = false;
    b.cookT = 0;
    b.mesh.visible = true;
    const world = this.game.world;
    if (!world.colliders.includes(b.collider)) world.colliders.push(b.collider);
  }

  // ------------------------------------------------------------- barrels

  damageBarrel(barrel, amount) {
    if (!barrel.alive) return;
    barrel.health -= amount;
    if (barrel.health <= 0) {
      this.detonate(barrel);
    } else if (!barrel.burning) {
      // Punctured: it starts venting fire and will cook off on its own.
      barrel.burning = true;
      barrel.cookT = COOK_OFF_TIME;
    }
  }

  detonate(barrel) {
    if (!barrel.alive) return;
    barrel.alive = false;
    barrel.burning = false;
    barrel.mesh.visible = false;
    this.game.world.remove(barrel.collider);
    this.explode(barrel.position.clone().setY(0.6));
  }

  // ---------------------------------------------------------- the blast

  /**
   * A blast at `pos`. Barrels use the defaults; grenades pass a smaller scale.
   *   scale: size of the visuals, light, shake and sound
   *   fire:  seconds the lingering fire burns (0 = none)
   *   cause: 'barrel' | 'grenade' (for the kill feed), owner: who set it off
   */
  explode(pos, {
    radius = BLAST_RADIUS, damage = BLAST_DAMAGE, playerDamage = PLAYER_BLAST_DAMAGE,
    scale = 1, fire = FIRE_TIME, cause = 'barrel', owner = null,
  } = {}) {
    const { particles, audio, player, enemies, camera, level, world } = this.game;
    const n = (count) => Math.max(1, Math.round(count * scale));

    // Flash + light
    particles.flash(pos.clone().setY(pos.y + 0.6), 9 * scale);
    particles.flash(pos.clone().setY(pos.y + 0.3), 5 * scale, [40, 30, 18]);
    this.light.position.copy(pos).setY(pos.y + 1.5);
    this.lightPeak = 900 * scale;
    this.light.intensity = this.lightPeak;
    this.lightT = 0;

    // Fireball: fast, expanding, short-lived flame puffs
    for (let i = 0, c = n(26); i < c; i++) {
      const dir = new THREE.Vector3(rand(-1, 1), rand(0.1, 1.2), rand(-1, 1)).normalize();
      const speed = rand(3, 9) * scale;
      particles.emit({
        pos: _v.copy(pos).addScaledVector(dir, rand(0, 0.6)),
        vel: dir.multiplyScalar(speed),
        life: rand(0.45, 0.95),
        size0: rand(1.4, 2.6) * scale, size1: rand(2.5, 4) * scale,
        color0: [22, 11, 3.5, 1], color1: [4, 0.9, 0.2, 0],
        frame: 2, drag: 4.5, rise: 3, additive: true, spin: rand(-1.5, 1.5),
      });
    }
    // Rolling dark smoke column, staggered so it billows upward
    for (let i = 0, c = n(26); i < c; i++) {
      const dir = new THREE.Vector3(rand(-1, 1), rand(0.2, 1), rand(-1, 1)).normalize();
      particles.emit({
        pos: _v.copy(pos).addScaledVector(dir, rand(0.2, 1.5) * scale),
        vel: dir.multiplyScalar(rand(1.5, 4.5)).add(new THREE.Vector3(0, rand(1.5, 3.5), 0)),
        life: rand(5, 9) * (0.5 + 0.5 * scale),
        size0: rand(1.5, 2.5) * scale, size1: rand(6, 10) * scale,
        color0: [0.12, 0.11, 0.1, 0.8], color1: [0.42, 0.42, 0.44, 0],
        frame: 0, drag: 1.6, rise: 0.5, fadeIn: 0.04, wind: 1.4, spin: rand(-0.3, 0.3),
      });
    }
    // Dust ring along the ground
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      particles.emit({
        pos: _v.set(pos.x, pos.y + 0.25, pos.z),
        vel: new THREE.Vector3(Math.cos(a) * rand(7, 11) * scale, rand(0.2, 0.8), Math.sin(a) * rand(7, 11) * scale),
        life: rand(1.5, 2.5),
        size0: 1, size1: rand(3, 4.5) * scale,
        color0: [0.5, 0.46, 0.4, 0.55], color1: [0.6, 0.58, 0.55, 0],
        frame: 0, drag: 3, wind: 1,
      });
    }
    particles.sparks(pos, null, { count: n(30), speed: 16, life: 1.1, size: 0.09 });
    if (cause === 'barrel') particles.debris(pos, { count: 18, speed: 13, size: 0.16, color: [0.3, 0.07, 0.05] });
    particles.debris(pos, { count: n(12), speed: 10, size: 0.1 });

    // Scorch mark
    const s = rand(5, 6.5) * scale;
    _dummy.position.set(pos.x, 0.012 + this.nextScorch * 0.0005, pos.z);
    _dummy.rotation.set(0, rand(0, Math.PI * 2), 0);
    _dummy.scale.set(s, 1, s);
    _dummy.updateMatrix();
    this.scorch.setMatrixAt(this.nextScorch, _dummy.matrix);
    this.scorch.instanceMatrix.needsUpdate = true;
    this.nextScorch = (this.nextScorch + 1) % MAX_SCORCH;
    this.scorch.count = Math.min(MAX_SCORCH, this.scorch.count + 1);

    // Lingering fire
    if (fire > 0) this.fires.push({ pos: pos.clone().setY(0.1), t: fire, emitF: 0, emitS: 0 });

    audio.explosion(pos, scale);

    // Line-of-sight checks start a little above the ground so that a grenade
    // lying in the dirt is not blocked by every kerb.
    const center = _c.copy(pos);
    center.y = Math.max(center.y, 0.5);

    // Camera shake and damage for the player
    const d = camera.position.distanceTo(pos);
    player.addTrauma(Math.max(0, 1.1 - d / 30) * (0.5 + 0.5 * scale));
    if (d < radius + 1 && player.alive) {
      _v.set(player.position.x, player.position.y + 1, player.position.z);
      if (!world.blocked(center, _v)) {
        const dmg = playerDamage * (1 - Math.min(1, d / (radius + 1))) ** 0.8;
        if (dmg > 1) player.takeDamage(dmg, pos, cause);
        // Knock the player back a little.
        _v.subVectors(player.position, pos).setY(0).normalize().multiplyScalar(dmg * 0.08);
        player.velocity.x += _v.x;
        player.velocity.z += _v.z;
        player.velocity.y += Math.min(3, dmg * 0.04);
        player.grounded = false;
      }
    }

    enemies.applyBlast(center, radius, damage, cause, owner);
    enemies.hearGunshot(pos, 1.5);

    // Chain reaction: nearby barrels go off a moment later
    for (const b of level.barrels) {
      if (!b.alive) continue;
      const bd = b.position.distanceTo(pos);
      if (bd < 4.5) this.pending.push({ barrel: b, t: 0.12 + bd * 0.06 + rand(0, 0.08) });
      else if (bd < 7 && !b.burning) { b.burning = true; b.cookT = rand(1.2, 2.2); }
    }
  }

  // ------------------------------------------------------------- update

  update(dt) {
    const { particles, level } = this.game;

    for (let i = this.pending.length - 1; i >= 0; i--) {
      const p = this.pending[i];
      p.t -= dt;
      if (p.t <= 0) {
        this.pending.splice(i, 1);
        this.detonate(p.barrel);
      }
    }

    // Punctured barrels: a jet of flame and smoke, then boom
    for (const b of level.barrels) {
      if (!b.alive || !b.burning) continue;
      b.cookT -= dt;
      b.emit = (b.emit || 0) + dt;
      while (b.emit > 0.04) {
        b.emit -= 0.04;
        const top = _v.set(b.position.x, 0.95, b.position.z);
        particles.fire(top, { count: 1, size: 0.8, life: 0.7, spread: 0.12, up: 3.8 });
        if (Math.random() < 0.4) particles.smoke(top, { count: 1, size: 0.9, life: 3, dark: 0.2, spread: 0.1, rise: 0.9 });
      }
      // Shake as pressure builds
      b.mesh.position.x = b.position.x + Math.sin(b.cookT * 60) * 0.012;
      if (b.cookT <= 0) this.detonate(b);
    }

    // Lingering fires
    for (let i = this.fires.length - 1; i >= 0; i--) {
      const f = this.fires[i];
      f.t -= dt;
      if (f.t <= 0) { this.fires.splice(i, 1); continue; }
      const strength = Math.min(1, f.t / 4);
      f.emitF += dt * 22 * strength;
      f.emitS += dt * 4;
      while (f.emitF > 1) {
        f.emitF -= 1;
        particles.fire(f.pos, { count: 1, size: 0.9 * strength + 0.3, life: 0.9, spread: 0.9 * strength + 0.2, up: 2 });
      }
      while (f.emitS > 1) {
        f.emitS -= 1;
        particles.smoke(_v.copy(f.pos).setY(1.4), { count: 1, size: 1.6, life: 6, dark: 0.16, spread: 0.5, rise: 0.7 });
      }
    }

    // Light: bright flash, then a flicker while the nearest fire burns
    this.lightT += dt;
    if (this.lightT < 0.5) {
      this.light.intensity = this.lightPeak * Math.exp(-this.lightT * 9) + 40;
    } else if (this.fires.length) {
      const f = this.fires[this.fires.length - 1];
      this.light.position.lerp(_v.copy(f.pos).setY(1.2), 0.2);
      const flick = 0.75 + 0.25 * Math.sin(this.lightT * 23) * Math.sin(this.lightT * 7.3 + 1);
      this.light.intensity = 45 * Math.min(1, f.t / 4) * flick;
    } else {
      this.light.intensity = 0;
    }
  }
}
