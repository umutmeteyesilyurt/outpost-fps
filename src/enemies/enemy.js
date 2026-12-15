// One enemy soldier: procedural model, animation and the AI state machine
//   patrol -> (sees / hears the player) -> investigate / combat
//   combat: run to cover, hide, pop out to fire bursts, push forward when the player is lost.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rayAabb } from '../core/physics.js';
import { clamp, damp, lerp } from '../core/noise.js';

const WALK = 1.7, JOG = 3.4, RUN = 4.9;
const RADIUS = 0.34;
const HIP_Y = 0.92;
const EYE = 1.62, EYE_CROUCH = 1.0;
const VIEW_RANGE = 75;
const SHOT_INTERVAL = 0.11;
const DAMAGE = 8;

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

const rand = (a, b) => a + Math.random() * (b - a);
/** Approximately normal, mean 0, standard deviation 1. */
const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) * 2;
const angleDiff = (a, b) => {
  let d = (a - b) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
};

// ------------------------------------------------------------------- assets

let assets = null;

function buildAssets() {
  const U = 0x3a3f33, V = 0x1f221c, H = 0x2a2f26, S = 0x9c7455, B = 0x141413, G = 0x111214;
  const paint = (geo, hex) => {
    const c = new THREE.Color(hex);
    const n = geo.attributes.position.count;
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
    geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    return geo;
  };
  const box = (sx, sy, sz, x, y, z, hex) => paint(new THREE.BoxGeometry(sx, sy, sz).translate(x, y, z), hex);
  const limb = (from, to, thick, hex) => {
    const d = new THREE.Vector3().subVectors(to, from);
    const len = d.length();
    const g = new THREE.BoxGeometry(thick, thick, len);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), d.normalize());
    g.applyQuaternion(q);
    g.translate((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2);
    return paint(g, hex);
  };
  const V3 = (x, y, z) => new THREE.Vector3(x, y, z);

  // Everything faces +Z. Origins are the joints the parts rotate around.
  const torso = mergeGeometries([
    box(0.36, 0.2, 0.22, 0, 0.06, 0, U),
    box(0.42, 0.46, 0.24, 0, 0.4, 0, U),
    box(0.45, 0.37, 0.29, 0, 0.4, 0.005, V),
    box(0.3, 0.12, 0.08, 0, 0.27, 0.17, V),
    box(0.3, 0.34, 0.14, 0, 0.42, -0.2, V),
  ]);
  const head = mergeGeometries([
    box(0.12, 0.08, 0.12, 0, 0.02, 0, S),
    paint(new THREE.SphereGeometry(0.115, 10, 8).translate(0, 0.16, 0), S),
    box(0.2, 0.1, 0.19, 0, 0.1, 0.02, V),
    paint(new THREE.SphereGeometry(0.14, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.56).translate(0, 0.18, -0.005), H),
  ]);
  const leg = mergeGeometries([
    box(0.16, 0.82, 0.18, 0, -0.41, 0, U),
    box(0.17, 0.12, 0.06, 0, -0.42, 0.1, V),
    box(0.17, 0.12, 0.28, 0, -0.86, 0.04, B),
  ]);
  const arms = mergeGeometries([
    box(0.05, 0.07, 0.6, 0.12, -0.08, 0.38, G),
    box(0.045, 0.09, 0.2, 0.12, -0.1, 0.02, G),
    box(0.03, 0.14, 0.05, 0.12, -0.17, 0.3, G),
    box(0.02, 0.02, 0.2, 0.12, -0.07, 0.76, G),
    limb(V3(0.24, 0.02, 0), V3(0.26, -0.16, 0.04), 0.11, U),
    limb(V3(0.26, -0.16, 0.04), V3(0.13, -0.13, 0.22), 0.09, U),
    limb(V3(-0.24, 0.02, 0), V3(-0.18, -0.14, 0.2), 0.11, U),
    limb(V3(-0.18, -0.14, 0.2), V3(0.1, -0.12, 0.5), 0.09, U),
  ]);

  const flashTex = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.3, 'rgba(255,210,130,0.8)');
    grad.addColorStop(1, 'rgba(255,120,30,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  })();

  return {
    torso, head, leg, arms,
    material: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.05 }),
    flashMaterial: new THREE.SpriteMaterial({
      map: flashTex, color: new THREE.Color(15, 9, 3.8), transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    }),
  };
}

// --------------------------------------------------------------------- enemy

export class Enemy {
  constructor(manager, position, { route = null, routeIndex = 0, hunt = false } = {}) {
    this.manager = manager;
    this.game = manager.game;
    this.position = position.clone();
    this.yaw = Math.random() * Math.PI * 2;
    this.health = 100;
    this.alive = true;
    this.removable = false;

    this.route = route;
    this.routeIndex = routeIndex;
    this.hunt = hunt;
    this.state = hunt ? 'investigate' : 'patrol';
    this.sub = 'toCover';
    this.phase = 'hide';
    this.phaseT = 0;

    this.path = null;
    this.pathI = 0;
    this.repathT = 0;
    this.waitT = rand(0, 2);
    this.lookT = 0;
    this.huntT = 0;

    this.awareness = 0;
    this.seesPlayer = false;
    this.lastSeenT = 100;
    this.lastKnown = new THREE.Vector3();
    this.senseT = Math.random() * 0.15;

    this.cover = null;
    this.coverCheckT = 0;
    this.reaction = 0;
    this.burstLeft = 0;
    this.burstPause = 0;
    this.hasToken = false;
    this.shotT = 0;
    this.aimHeat = 1; // first shots after spotting are less accurate
    this.aimPitch = 0;
    this.crouch = 0;
    this.crouchT = 0;
    this.lowReady = 1;

    this.moveSpeed = 0;
    this.walkPhase = Math.random() * 6;
    this.stuckT = 0;
    this.flinch = 0;
    this.flashT = 0;
    this.deathT = 0;
    this.time = Math.random() * 10;

    this._build();
  }

  _build() {
    if (!assets) assets = buildAssets();
    const mk = (geo) => {
      const m = new THREE.Mesh(geo, assets.material);
      m.castShadow = true;
      m.receiveShadow = true;
      return m;
    };
    this.root = new THREE.Group();
    this.root.rotation.order = 'YXZ';
    this.hips = new THREE.Group();
    this.hips.position.y = HIP_Y;
    this.legL = mk(assets.leg); this.legL.position.x = -0.1;
    this.legR = mk(assets.leg); this.legR.position.x = 0.1;
    this.upper = new THREE.Group();
    this.torso = mk(assets.torso);
    this.head = mk(assets.head); this.head.position.y = 0.66;
    this.aim = new THREE.Group(); this.aim.position.y = 0.53;
    this.arms = mk(assets.arms);
    this.flash = new THREE.Sprite(assets.flashMaterial);
    this.flash.position.set(0.12, -0.07, 0.95);
    this.flash.scale.setScalar(0.4);
    this.flash.visible = false;
    this.aim.add(this.arms, this.flash);
    this.upper.add(this.torso, this.head, this.aim);
    this.hips.add(this.legL, this.legR, this.upper);
    this.root.add(this.hips);
    this.root.position.copy(this.position);
    this.game.scene.add(this.root);
  }

  dispose() {
    this.game.scene.remove(this.root);
    this._releaseCover();
  }

  // ---------------------------------------------------------------- queries

  getEye(out) {
    return out.set(this.position.x, this.position.y + lerp(EYE, EYE_CROUCH, this.crouchT), this.position.z);
  }

  getMuzzle(out) {
    this.root.updateWorldMatrix(false, true);
    return out.set(0.12, -0.07, 0.9).applyMatrix4(this.aim.matrixWorld);
  }

  /** Body box height and head centre height above the feet (depends on stance). */
  get bodyTop() { return lerp(1.52, 1.02, this.crouchT); }
  get headY() { return lerp(1.7, 1.2, this.crouchT); }

  get inCombat() { return this.state === 'combat'; }

  // ----------------------------------------------------------------- senses

  _sense(dt) {
    const { player, world } = this.game;
    this.senseT -= dt;
    if (this.senseT > 0) return;
    this.senseT = rand(0.1, 0.16);

    let visible = false;
    if (player.alive) {
      const eye = this.getEye(_a);
      const head = this.game.camera.position;
      const dist = eye.distanceTo(head);
      if (dist < VIEW_RANGE) {
        let inFov = this.inCombat || dist < 3;
        if (!inFov) {
          const dx = head.x - eye.x, dz = head.z - eye.z;
          const d = Math.hypot(dx, dz) || 1;
          inFov = (dx * Math.sin(this.yaw) + dz * Math.cos(this.yaw)) / d > 0.3;
        }
        if (inFov) visible = !world.blocked(eye, head) || !world.blocked(eye, player.getAimPoint(_b));
      }
      this.playerDist = dist;
    }
    this.seesPlayer = visible;
    if (visible) {
      this.lastKnown.copy(player.position);
      this.lastSeenT = 0;
    }
  }

  /** Called by the manager: a gunshot was fired at `origin`. */
  hear(origin, dist) {
    if (!this.alive || this.inCombat) return;
    this.awareness = Math.min(0.9, this.awareness + 0.45);
    this.lastKnown.copy(origin);
    this.lastKnown.x += rand(-4, 4) * (dist / 30);
    this.lastKnown.z += rand(-4, 4) * (dist / 30);
    if (this.state === 'patrol') {
      this.state = 'investigate';
      this.path = null;
      this.lookT = 0;
      this.waitT = rand(0.3, 0.9); // a beat of "what was that?"
    } else {
      this.repathT = 0;
    }
  }

  /** Called when a nearby squad mate spotted the player. */
  alert(position) {
    if (!this.alive || this.inCombat) return;
    this.lastKnown.copy(position);
    this.enterCombat(false);
    this.reaction += rand(0.3, 0.8);
  }

  enterCombat(shout) {
    if (this.inCombat) return;
    this.state = 'combat';
    this.sub = 'toCover';
    this.reaction = rand(0.35, 0.75);
    this.aimHeat = 1;
    this.coverCheckT = 0;
    this.burstLeft = 0;
    this.burstPause = rand(0.2, 0.5);
    this.path = null;
    this.lastSeenT = 0;
    if (shout) {
      this.game.audio.shout(this.position);
      this.manager.alertNearby(this);
    }
  }

  // -------------------------------------------------------------- movement

  _setPath(goal) {
    this.path = this.manager.nav.findPath(this.position.x, this.position.z, goal.x, goal.z);
    this.pathI = 0;
    this.repathT = rand(1.2, 1.8);
  }

  /** Walk straight towards a point. Returns the remaining distance. */
  _stepToward(tx, tz, speed, dt, face = true) {
    const dx = tx - this.position.x, dz = tz - this.position.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.02) { this.moveSpeed = 0; return d; }
    const step = Math.min(d, speed * dt);
    const px = this.position.x, pz = this.position.z;
    this.position.x += (dx / d) * step;
    this.position.z += (dz / d) * step;
    this.game.world.resolveCylinder(this.position, RADIUS, 1.7);
    const moved = Math.hypot(this.position.x - px, this.position.z - pz);
    this.moveSpeed = moved / Math.max(dt, 1e-4);
    this.stuckT = moved < step * 0.3 ? this.stuckT + dt : 0;
    if (face) this.desiredYaw = Math.atan2(dx, dz);
    return d - step;
  }

  /** Follow the current path. Returns true once the end is reached (or there is no path). */
  _followPath(speed, dt, face = true) {
    if (!this.path || this.pathI >= this.path.length) { this.moveSpeed = 0; return true; }
    const wp = this.path[this.pathI];
    const left = this._stepToward(wp.x, wp.z, speed, dt, face);
    if (left < 0.35) this.pathI++;
    if (this.stuckT > 0.8) { // wedged against something: plan again from here
      this.stuckT = 0;
      const goal = this.path[this.path.length - 1];
      this._setPath(goal);
    }
    return this.pathI >= this.path.length;
  }

  _face(yaw, dt, rate = 9) {
    this.yaw += angleDiff(yaw, this.yaw) * damp(rate, dt);
  }

  // ------------------------------------------------------------------ cover

  _releaseCover() {
    if (this.cover && this.cover.owner === this) this.cover.owner = null;
    this.cover = null;
  }

  _takeCover(cp) {
    this._releaseCover();
    this.cover = cp;
    if (cp) {
      cp.owner = this;
      this._setPath(cp.pos);
      this.sub = 'toCover';
    }
  }

  // --------------------------------------------------------------- shooting

  _shoot() {
    const { player, world, tracers, audio } = this.game;
    const muzzle = this.getMuzzle(_a);
    const target = player.getAimPoint(_b);
    _dir.subVectors(target, muzzle);
    const dist = _dir.length();
    _dir.divideScalar(dist);

    let sigma = 0.026 * this.manager.accuracy * (1 + dist / 70);
    if (this.moveSpeed > 0.5) sigma *= 1.9;
    sigma *= 1 + this.aimHeat * 0.9;
    if (player.sprinting) sigma *= 1.35;
    else if (player.horizontalSpeed > 2) sigma *= 1.15;
    if (player.crouching) sigma *= 1.15;
    _right.crossVectors(_dir, UP).normalize();
    _up.crossVectors(_right, _dir);
    _dir.addScaledVector(_right, gauss() * sigma).addScaledVector(_up, gauss() * sigma).normalize();
    this.aimHeat = Math.max(0, this.aimHeat - 0.12);

    const hit = world.raycast(muzzle, _dir, 160);
    const maxDist = hit ? hit.dist : 160;
    const p = player.position;
    const tPlayer = player.alive
      ? rayAabb(muzzle.x, muzzle.y, muzzle.z, _dir.x, _dir.y, _dir.z,
        p.x - 0.3, p.y, p.z - 0.3, p.x + 0.3, p.y + player.height, p.z + 0.3, maxDist)
      : -1;

    const end = _c;
    if (tPlayer >= 0) {
      end.copy(muzzle).addScaledVector(_dir, tPlayer);
      player.takeDamage(DAMAGE * rand(0.85, 1.2), this.position);
    } else {
      if (hit) {
        end.copy(hit.point);
        tracers.impact(hit);
        audio.impact(hit.point, hit.material);
        // Stray enemy rounds can set off barrels too.
        if (hit.collider) this.game.damageCollider(hit.collider, 20, 'enemy');
      } else {
        end.copy(muzzle).addScaledVector(_dir, 160);
      }
      // Near miss: closest approach of the bullet to the player's head.
      const head = this.game.camera.position;
      const t = clamp(_b.subVectors(head, muzzle).dot(_dir), 0, maxDist);
      const miss = _b.copy(muzzle).addScaledVector(_dir, t).distanceTo(head);
      if (miss < 1.3 && t > 2) {
        const rx = Math.cos(player.yaw), rz = -Math.sin(player.yaw);
        const side = (_b.x - head.x) * rx + (_b.z - head.z) * rz;
        audio.whiz(clamp(side * 1.2, -1, 1));
      }
    }

    tracers.tracer(muzzle, end, true);
    if (dist < 45) tracers.flashLight(muzzle, 18);
    this.firedAt = this.game.time;
    audio.shot(muzzle);
    this.flash.visible = true;
    this.flash.scale.setScalar(rand(0.3, 0.5));
    this.flash.material.rotation = Math.random() * 6.28;
    this.flashT = 0.05;
  }

  /**
   * Runs the burst timer; fires when aimed at a visible player. Only a few
   * enemies may shoot at the same time (the manager hands out "attack tokens"),
   * so a large squad pressures the player without shredding them instantly.
   */
  _updateBurst(dt, canFire) {
    this.shotT -= dt;
    if (this.reaction > 0) return;
    if (this.burstLeft > 0) {
      if (!canFire) { this.manager.releaseToken(this); return; }
      if (!this.hasToken && !this.manager.requestToken(this)) return;
      if (this.shotT <= 0) {
        this._shoot();
        this.burstLeft--;
        this.shotT = SHOT_INTERVAL + rand(0, 0.03);
        if (this.burstLeft === 0) {
          this.burstPause = rand(1.0, 2.2);
          this.manager.releaseToken(this);
        }
      }
    } else if (canFire) {
      this.burstPause -= dt;
      if (this.burstPause <= 0) this.burstLeft = 2 + Math.floor(Math.random() * 4);
    }
  }

  // ----------------------------------------------------------------- states

  _patrol(dt) {
    this.crouch = 0;
    this.lowReady = 1;
    if (this.waitT > 0) {
      this.waitT -= dt;
      this.moveSpeed = 0;
      this.desiredYaw = this.yaw + Math.sin(this.time * 0.7) * 0.02;
      return;
    }
    if (!this.route) return;
    if (!this.path) this._setPath(this.route[this.routeIndex]);
    if (this._followPath(WALK, dt)) {
      this.routeIndex = (this.routeIndex + 1) % this.route.length;
      this.waitT = rand(1, 3.5);
      this.path = null;
    }
  }

  _investigate(dt) {
    this.crouch = 0;
    this.lowReady = 0.5;
    if (this.waitT > 0) {
      this.waitT -= dt;
      this.moveSpeed = 0;
      this.desiredYaw = Math.atan2(this.lastKnown.x - this.position.x, this.lastKnown.z - this.position.z);
      return;
    }
    if (this.hunt) {
      // Reinforcements know roughly where the player is and keep closing in.
      this.huntT -= dt;
      if (this.huntT <= 0) {
        this.huntT = rand(4, 7);
        const p = this.game.player.position;
        this.lastKnown.set(p.x + rand(-7, 7), 0, p.z + rand(-7, 7));
        this.path = null;
      }
    }
    this.repathT -= dt;
    if (!this.path || this.repathT <= 0) this._setPath(this.lastKnown);
    if (this._followPath(JOG, dt)) {
      this.lookT += dt;
      this.desiredYaw = this.yaw + Math.sin(this.time * 1.3) * 0.05;
      if (this.lookT > 4.5 && !this.hunt) {
        this.state = 'patrol';
        this.path = null;
        this.lookT = 0;
        this.awareness = 0;
      }
    } else {
      this.lookT = 0;
    }
  }

  _combat(dt) {
    const { player } = this.game;
    this.lowReady = 0;
    this.lastSeenT += dt;
    this.reaction -= dt;
    this.aimHeat = Math.min(1, this.aimHeat + (this.seesPlayer ? 0 : dt * 0.15));

    const threat = this.game.camera.position;
    const tx = this.seesPlayer ? player.position.x : this.lastKnown.x;
    const tz = this.seesPlayer ? player.position.z : this.lastKnown.z;
    const faceYaw = Math.atan2(tx - this.position.x, tz - this.position.z);
    const aimed = Math.abs(angleDiff(faceYaw, this.yaw)) < 0.25;
    const close = this.seesPlayer && this.playerDist < 7;

    // Re-evaluate cover now and then: the player moves, cover gets flanked.
    this.coverCheckT -= dt;
    if (this.coverCheckT <= 0 && player.alive) {
      this.coverCheckT = rand(0.9, 1.5);
      const known = this.lastSeenT < 4;
      if (known && (!this.cover || !this.manager.coverValid(this.cover, threat))) {
        const cp = this.manager.findCover(this, threat);
        if (cp) this._takeCover(cp);
        else if (!this.cover) this.sub = 'open';
      }
    }

    if (close) {
      // Too close to bother with cover: stand and fight.
      this.crouch = 0;
      this.moveSpeed = 0;
      this.desiredYaw = faceYaw;
      this._updateBurst(dt, aimed);
      return;
    }

    switch (this.sub) {
      case 'toCover': {
        this.crouch = 0;
        if (!this.cover) { this.sub = 'open'; break; }
        const arrived = this._followPath(RUN, dt, !this.seesPlayer);
        if (this.seesPlayer) this.desiredYaw = faceYaw;
        this._updateBurst(dt, this.seesPlayer && aimed && this.playerDist < 45);
        if (arrived) {
          this.sub = 'inCover';
          this.phase = 'hide';
          this.phaseT = rand(0.4, 1.1);
        }
        break;
      }
      case 'inCover': {
        const cp = this.cover;
        if (!cp) { this.sub = 'open'; break; }
        this.phaseT -= dt;
        this.desiredYaw = faceYaw;
        if (this.phase === 'hide') {
          this.crouch = cp.low ? 1 : 0;
          this._stepToward(cp.pos.x, cp.pos.z, JOG, dt, false);
          if (this.phaseT <= 0) {
            this.phase = 'peek';
            this.phaseT = rand(1.8, 3.2);
            this.burstLeft = 3 + Math.floor(Math.random() * 4);
            this.shotT = rand(0.3, 0.5); // time to shoulder the rifle
          }
        } else {
          this.crouch = 0;
          const spot = cp.low ? cp.pos : cp.peek;
          const left = this._stepToward(spot.x, spot.z, JOG, dt, false);
          const ready = left < 0.3 && this.crouchT < 0.3;
          this._updateBurst(dt, ready && this.seesPlayer && aimed);
          if (this.phaseT <= 0 || (this.burstLeft === 0 && this.shotT < -0.15)) {
            this.phase = 'hide';
            this.phaseT = rand(0.9, 2.4);
            this.burstLeft = 0;
            this.manager.releaseToken(this);
          }
        }
        if (this.lastSeenT > 6) {
          this.sub = 'push';
          this.path = null;
          this._releaseCover();
        }
        break;
      }
      case 'push': {
        this.crouch = 0;
        this.repathT -= dt;
        if (!this.path || this.repathT <= 0) this._setPath(this.lastKnown);
        const arrived = this._followPath(JOG, dt, !this.seesPlayer);
        if (this.seesPlayer) {
          this.desiredYaw = faceYaw;
          this.coverCheckT = Math.min(this.coverCheckT, 0.2);
        }
        this._updateBurst(dt, this.seesPlayer && aimed);
        if (arrived && this.lastSeenT > 14) {
          this.state = this.hunt ? 'investigate' : 'patrol';
          this.path = null;
          this.awareness = 0;
        }
        break;
      }
      default: { // 'open': no usable cover; crouch between bursts to be a smaller target
        this.moveSpeed = 0;
        this.desiredYaw = faceYaw;
        this.crouch = this.burstLeft > 0 ? 0 : 1;
        this._updateBurst(dt, this.seesPlayer && aimed && this.crouchT < 0.4);
        if (this.lastSeenT > 6) { this.sub = 'push'; this.path = null; }
      }
    }
  }

  // ----------------------------------------------------------------- damage

  takeDamage(amount, dir, head = false) {
    if (!this.alive) return false;
    this.health -= amount;
    this.flinch = 1;
    this.aimHeat = Math.min(1, this.aimHeat + 0.5);
    this.shotT = Math.max(this.shotT, 0.25);
    if (this.health <= 0) {
      this._die(dir);
      return true;
    }
    if (!this.inCombat) {
      this.lastKnown.copy(this.game.player.position);
      this.enterCombat(true);
      this.reaction = rand(0.15, 0.35);
    } else {
      this.lastKnown.copy(this.game.player.position);
      this.lastSeenT = Math.min(this.lastSeenT, 2);
      if (this.sub === 'push') this.coverCheckT = 0;
    }
    return false;
  }

  _die(dir) {
    this.alive = false;
    this.state = 'dead';
    this.deathT = 0;
    this.flash.visible = false;
    this._releaseCover();
    this.manager.releaseToken(this);
    // Fall away from the shot.
    if (dir) this.yaw = Math.atan2(-dir.x, -dir.z) + rand(-0.4, 0.4);
    this.deathSide = rand(-0.5, 0.5);
  }

  // ----------------------------------------------------------------- update

  update(dt) {
    this.time += dt;
    if (!this.alive) {
      this._animateDeath(dt);
      return;
    }
    this._sense(dt);
    this.desiredYaw = this.yaw;

    if (this.state !== 'combat') {
      const player = this.game.player;
      if (this.seesPlayer) {
        let rate = clamp(2.3 - this.playerDist / 38, 0.4, 2.6);
        if (player.crouching) rate *= 0.6;
        if (this.state === 'investigate') rate *= 2;
        this.awareness += rate * dt;
        this.desiredYaw = Math.atan2(player.position.x - this.position.x, player.position.z - this.position.z);
        if (this.awareness >= 1) this.enterCombat(true);
      } else {
        this.awareness = Math.max(0, this.awareness - dt * 0.25);
      }
    }

    if (this.state === 'patrol') {
      if (this.seesPlayer) { this.moveSpeed = 0; this._face(this.desiredYaw, dt, 5); }
      else this._patrol(dt);
    } else if (this.state === 'investigate') this._investigate(dt);
    else if (this.state === 'combat') this._combat(dt);

    this._face(this.desiredYaw, dt);
    this._animate(dt);
  }

  _animate(dt) {
    const { player } = this.game;
    this.crouchT += (this.crouch - this.crouchT) * damp(9, dt);
    this.flinch = Math.max(0, this.flinch - dt * 5);

    // Aim pitch towards the player while fighting.
    let pitch = 0;
    if (this.inCombat) {
      const eye = this.getEye(_a);
      const t = player.getAimPoint(_b);
      pitch = Math.atan2(t.y - eye.y, Math.hypot(t.x - eye.x, t.z - eye.z));
    }
    this.aimPitch += (clamp(pitch, -0.9, 0.9) - this.aimPitch) * damp(10, dt);

    const speedK = Math.min(this.moveSpeed / 2.2, 1.6);
    this.walkPhase += this.moveSpeed * dt * 2.3;
    const swing = Math.sin(this.walkPhase) * 0.6 * Math.min(speedK, 1);
    const c = this.crouchT;

    this.root.position.copy(this.position);
    this.root.rotation.set(0, this.yaw, 0);
    this.hips.position.y = HIP_Y - 0.47 * c + Math.abs(Math.cos(this.walkPhase)) * 0.035 * speedK;
    this.legL.rotation.x = lerp(swing, -1.15, c);
    this.legR.rotation.x = lerp(-swing, 0.95, c);
    this.upper.rotation.x = 0.06 * speedK + 0.2 * c + this.flinch * 0.2;
    this.upper.rotation.y = Math.sin(this.walkPhase) * 0.06 * speedK;
    const ready = this.lowReady;
    this.aim.rotation.x = -this.aimPitch * (1 - ready) + 0.55 * ready - this.upper.rotation.x;
    this.head.rotation.x = -this.aimPitch * 0.5;

    if (this.flashT > 0) {
      this.flashT -= dt;
      if (this.flashT <= 0) this.flash.visible = false;
    }
  }

  _animateDeath(dt) {
    this.deathT += dt;
    const t = Math.min(1, this.deathT / 0.55);
    const e = 1 - Math.pow(1 - t, 3);
    this.root.position.set(this.position.x, this.position.y + 0.14 * e, this.position.z);
    this.root.rotation.set(-Math.PI / 2 * e, this.yaw, this.deathSide * e);
    this.hips.position.y = HIP_Y - 0.1 * e;
    this.legL.rotation.x = lerp(this.legL.rotation.x, 0.25, e);
    this.legR.rotation.x = lerp(this.legR.rotation.x, -0.1, e);
    this.upper.rotation.x = lerp(this.upper.rotation.x, 0.08, e);
    this.aim.rotation.x = lerp(this.aim.rotation.x, 0.9, e);
    this.aim.rotation.z = 0.5 * e;
    // Sink into the ground before being removed.
    if (this.deathT > 14) this.root.position.y -= (this.deathT - 14) * 0.25;
    if (this.deathT > 16) this.removable = true;
  }
}
