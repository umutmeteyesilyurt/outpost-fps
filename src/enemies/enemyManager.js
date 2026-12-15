// Owns all enemies: waves, hit detection for the player's bullets, hearing,
// squad alerts and cover selection.

import * as THREE from 'three';
import { Enemy } from './enemy.js';
import { NavGrid, buildCoverPoints } from './nav.js';
import { rayAabb, raySphere } from '../core/physics.js';

const HEAR_RANGE = 65;
const ALERT_RANGE = 26;
const NEXT_WAVE_DELAY = 6;
const MAX_ALIVE = 11;

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();

export class EnemyManager {
  constructor(game) {
    this.game = game;
    this.nav = new NavGrid(game.world, game.level.half);
    this.cover = buildCoverPoints(game.world, this.nav);
    this.enemies = [];
    this.reset();
  }

  reset() {
    for (const e of this.enemies) e.dispose();
    this.enemies = [];
    for (const cp of this.cover) cp.owner = null;
    this.wave = 0;
    this.waveTimer = 0;
    this.accuracy = 1;
    this.pending = 0;
    this.spawnT = 0;
    this.startWave(1);
  }

  get aliveCount() {
    let n = 0;
    for (const e of this.enemies) if (e.alive) n++;
    return n;
  }

  get remaining() { return this.aliveCount + this.pending; }

  // ------------------------------------------------------------------- waves

  startWave(n) {
    this.wave = n;
    this.waveTimer = 0;
    // Later waves shoot a little straighter and more of them fire at once.
    this.accuracy = Math.max(0.7, 1.12 - n * 0.06);
    this.maxShooters = Math.min(4, 2 + Math.floor(n / 2));
    const level = this.game.level;

    if (n === 1) {
      // The garrison: soldiers walking patrol loops around the base.
      level.patrolRoutes.forEach((route, i) => {
        const start = Math.floor(Math.random() * route.length);
        this.enemies.push(new Enemy(this, route[start], { route, routeIndex: (start + 1) % route.length }));
        if (i === 0) {
          // Second soldier on the first route, walking a few points behind.
          const s2 = (start + 2) % route.length;
          this.enemies.push(new Enemy(this, route[s2], { route, routeIndex: (s2 + 1) % route.length }));
        }
      });
      this.pending = 0;
    } else {
      // Reinforcements come over the north wall in groups and hunt the player.
      this.pending = Math.min(4 + n * 2, 18);
      this.spawnT = 0;
    }
    if (this.game.onWaveStart) this.game.onWaveStart(n);
  }

  _spawnReinforcement() {
    const { player, level } = this.game;
    // Prefer spawn points the player is far away from and cannot see.
    const eye = this.game.camera.position;
    const spots = level.enemySpawns
      .map((p) => ({ p, d: p.distanceTo(player.position) }))
      .filter((s) => s.d > 22)
      .sort((x, y) => {
        const vx = this.game.world.blocked(eye, _a.set(x.p.x, 1.5, x.p.z)) ? 0 : 30;
        const vy = this.game.world.blocked(eye, _b.set(y.p.x, 1.5, y.p.z)) ? 0 : 30;
        return (vx - x.d * 0.2 + Math.random() * 8) - (vy - y.d * 0.2 + Math.random() * 8);
      });
    const spot = (spots[0] || { p: level.enemySpawns[0] }).p;
    const pos = spot.clone();
    pos.x += (Math.random() - 0.5) * 3;
    pos.z += (Math.random() - 0.5) * 1.5;
    const e = new Enemy(this, pos, { hunt: true });
    e.lastKnown.copy(player.position);
    e.huntT = 0;
    this.enemies.push(e);
  }

  // ---------------------------------------------------------- hit detection

  /** Closest enemy hit by a ray, nearer than maxDist. */
  raycast(origin, dir, maxDist) {
    let best = maxDist, result = null;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const p = e.position;
      const dx = p.x - origin.x, dz = p.z - origin.z;
      if (dx * dx + dz * dz > (best + 2) * (best + 2)) continue;

      // Head: a sphere slightly in front of the body axis.
      const hx = p.x + Math.sin(e.yaw) * 0.03, hz = p.z + Math.cos(e.yaw) * 0.03;
      const th = raySphere(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, hx, p.y + e.headY, hz, 0.17, best);
      if (th >= 0 && th < best) {
        best = th;
        result = { enemy: e, dist: th, head: true };
      }
      // Body: a box from the feet to the shoulders.
      const top = e.bodyTop;
      const tb = rayAabb(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z,
        p.x - 0.27, p.y, p.z - 0.27, p.x + 0.27, p.y + top, p.z + 0.27, best);
      if (tb >= 0 && tb < best) {
        best = tb;
        result = { enemy: e, dist: tb, head: false };
      }
    }
    if (result) result.point = origin.clone().addScaledVector(dir, result.dist);
    return result;
  }

  /**
   * Apply one shot's worth of damage. `hit` is { enemy, damage, head, point, dir }
   * with the head multiplier already included; `cause` is the weapon id.
   */
  applyHit(hit, cause) {
    const { audio, hud } = this.game;
    const e = hit.enemy;
    const killed = e.takeDamage(hit.damage, hit.dir, hit.head);
    audio.impact(hit.point, 'flesh');
    audio.hitMarker(killed);
    hud.hitMarker(killed, hit.head);
    if (killed) this.game.onEnemyKilled(e, hit.head, cause);
  }

  /** Visual puff where a bullet struck a soldier. */
  hitEffect(point, dir) {
    this.game.particles.blood(point, dir);
  }

  /** Damage from explosions. `cause` says what blew up, `owner` who set it off. */
  applyBlast(center, radius, maxDamage, cause = 'barrel', owner = null) {
    let kills = 0;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const d = e.position.distanceTo(center);
      if (d > radius) continue;
      _a.set(e.position.x, e.position.y + 1, e.position.z);
      if (this.game.world.blocked(center, _a)) continue;
      const dmg = maxDamage * (1 - d / radius) ** 0.7;
      _b.subVectors(e.position, center).setY(0).normalize();
      if (e.takeDamage(dmg, _b)) {
        kills++;
        this.game.onEnemyKilled(e, false, cause, owner);
      }
    }
    return kills;
  }

  // ---------------------------------------------------------------- senses

  /** `loudness` scales how far the sound carries (1 = a rifle shot). */
  hearGunshot(origin, loudness = 1) {
    const range = HEAR_RANGE * loudness;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const d = e.position.distanceTo(origin);
      if (d < range) e.hear(origin, d);
    }
  }

  /** An enemy spotted the player: squad mates nearby join the fight. */
  alertNearby(source) {
    for (const e of this.enemies) {
      if (e === source || !e.alive || e.inCombat) continue;
      const d = e.position.distanceTo(source.position);
      if (d > ALERT_RANGE) continue;
      const delay = d / 14;
      setTimeout(() => e.alert(source.lastKnown), delay * 1000);
    }
  }

  // ---------------------------------------------------------- attack tokens

  requestToken(enemy) {
    if (enemy.hasToken) return true;
    let held = 0;
    for (const e of this.enemies) if (e.alive && e.hasToken) held++;
    if (held >= this.maxShooters) return false;
    enemy.hasToken = true;
    return true;
  }

  releaseToken(enemy) {
    enemy.hasToken = false;
  }

  // ----------------------------------------------------------------- cover

  /** Is the threat on the far side of this cover point's obstacle? */
  coverValid(cp, threat) {
    const tx = threat.x - cp.pos.x, tz = threat.z - cp.pos.z;
    const d = Math.hypot(tx, tz);
    if (d < 5) return false;
    if ((tx * cp.normal.x + tz * cp.normal.z) / d > -0.55) return false;
    _a.set(cp.pos.x, cp.low ? 0.95 : 1.5, cp.pos.z);
    return this.game.world.blocked(_a, threat);
  }

  findCover(enemy, threat) {
    let best = null, bestScore = Infinity;
    const candidates = [];
    for (const cp of this.cover) {
      if (cp.owner && cp.owner !== enemy && cp.owner.alive) continue;
      const de = cp.pos.distanceTo(enemy.position);
      if (de > 20) continue;
      const tx = threat.x - cp.pos.x, tz = threat.z - cp.pos.z;
      const dt = Math.hypot(tx, tz);
      if (dt < 7 || dt > 55) continue;
      if ((tx * cp.normal.x + tz * cp.normal.z) / dt > -0.55) continue;
      let score = de * 1.2 + Math.abs(dt - 22) * 0.35;
      if (!cp.low) score -= 1.5; // full cover is safer
      // Spread the squad out.
      for (const o of this.enemies) {
        if (o !== enemy && o.alive && o.cover && o.cover.pos.distanceTo(cp.pos) < 3.5) score += 8;
      }
      // Don't run straight past the player to get there.
      const ex = threat.x - enemy.position.x, ez = threat.z - enemy.position.z;
      const towards = ((cp.pos.x - enemy.position.x) * ex + (cp.pos.z - enemy.position.z) * ez) / (Math.hypot(ex, ez) || 1);
      if (towards > Math.hypot(ex, ez) - 6) score += 20;
      candidates.push({ cp, score });
    }
    candidates.sort((x, y) => x.score - y.score);
    // Line-of-sight checks only for the most promising few.
    for (let i = 0; i < Math.min(5, candidates.length); i++) {
      const { cp, score } = candidates[i];
      _a.set(cp.pos.x, cp.low ? 0.95 : 1.5, cp.pos.z);
      if (!this.game.world.blocked(_a, threat)) continue;
      if (score < bestScore) { best = cp; bestScore = score; break; }
    }
    return best;
  }

  // ---------------------------------------------------------------- update

  setPrewarm(on) {
    for (const e of this.enemies) e.flash.visible = on;
  }

  update(dt) {
    for (const e of this.enemies) e.update(dt);

    for (let i = this.enemies.length - 1; i >= 0; i--) {
      if (this.enemies[i].removable) {
        this.enemies[i].dispose();
        this.enemies.splice(i, 1);
      }
    }

    // Trickle reinforcements in.
    if (this.pending > 0) {
      this.spawnT -= dt;
      if (this.spawnT <= 0 && this.aliveCount < MAX_ALIVE) {
        const group = Math.min(this.pending, 2 + Math.floor(Math.random() * 2));
        for (let i = 0; i < group; i++) this._spawnReinforcement();
        this.pending -= group;
        this.spawnT = 7 + Math.random() * 4;
      }
    }

    if (this.remaining === 0) {
      this.waveTimer += dt;
      if (this.waveTimer === dt && this.game.onWaveCleared) this.game.onWaveCleared(this.wave, NEXT_WAVE_DELAY);
      if (this.waveTimer >= NEXT_WAVE_DELAY) this.startWave(this.wave + 1);
    }
  }
}
