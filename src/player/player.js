// First-person controller: mouse look, walk / sprint / crouch / jump, slide / roll,
// ladders, health, recoil and camera shake.

import * as THREE from 'three';
import { clamp, damp, lerp } from '../core/noise.js';

export const PLAYER_RADIUS = 0.35;
const STAND_H = 1.8, CROUCH_H = 1.15;
const EYE_STAND = 1.65, EYE_CROUCH = 1.0;
const WALK = 4.6, SPRINT = 7.4, CROUCH_SPEED = 2.3, ADS_SPEED = 2.9;
const JUMP_V = 5.6, GRAVITY = 16.5, CLIMB = 3.2;
const SENSITIVITY = 0.0022;
const REGEN_DELAY = 5, REGEN_RATE = 7;
// Slide: C while sprinting. Starts fast, eases down to crouch speed.
const SLIDE_TIME = 0.8, SLIDE_START = 11.5, SLIDE_END = CROUCH_SPEED, SLIDE_COOLDOWN = 0.35;
const EYE_SLIDE = 0.78;
// Roll: Q, towards the held WASD direction. Weapon can't fire mid-roll.
const ROLL_TIME = 0.65, ROLL_SPEED = 7.2, ROLL_COOLDOWN = 1.2, EYE_ROLL = 0.55;

const _rollAxis = new THREE.Vector3();
const _rollQuat = new THREE.Quaternion();

export class Player {
  constructor(game) {
    this.game = game;
    this.camera = game.camera;
    this.position = new THREE.Vector3(); // feet
    this.velocity = new THREE.Vector3();
    this.maxHealth = 100;
    this.reset();
  }

  reset() {
    const spawn = this.game.level.spawn;
    this.position.copy(spawn.position);
    this.velocity.set(0, 0, 0);
    this.yaw = spawn.yaw;
    this.pitch = 0;
    this.health = this.maxHealth;
    this.alive = true;
    this.grounded = true;
    this.crouching = false;
    this.sprinting = false;
    this.onLadder = false;
    this.ladderCooldown = 0;
    this.sliding = false;
    this.slideT = 0;
    this.slideCooldown = 0;
    this.slideDirX = 0;
    this.slideDirZ = 0;
    this.slideAir = 0;
    this.slideTilt = 0;
    this.rolling = false;
    this.rollT = 0;
    this.rollCooldown = 0;
    this.rollDirX = 0;
    this.rollDirZ = 0;
    this.rollWasCrouching = false;
    this.eye = EYE_STAND;
    this.stepOffset = 0;
    this.bobPhase = 0;
    this.bobAmount = 0;
    this.stepDist = 0;
    this.trauma = 0;
    this.recoilPitch = 0;
    this.recoilYaw = 0;
    this.pendingPitch = 0;
    this.pendingYaw = 0;
    this.lastDamageTime = -100;
    this.deathT = 0;
    this.time = 0;
    this._applyCamera(0);
  }

  get height() { return this.crouching ? CROUCH_H : STAND_H; }
  get horizontalSpeed() { return Math.hypot(this.velocity.x, this.velocity.z); }

  /** Point enemies aim at (roughly the chest). */
  getAimPoint(out) {
    return out.set(this.position.x, this.position.y + this.height * 0.68, this.position.z);
  }

  addRecoil(pitch, yaw) {
    this.pendingPitch += pitch;
    this.pendingYaw += yaw;
  }

  addTrauma(amount) {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  /** `cause` names what did it ('rifleman', 'grenade', 'barrel', ...) for the end screen. */
  takeDamage(amount, from = null, cause = 'enemy') {
    if (!this.alive || this.game.godMode) return;
    this.health = Math.max(0, this.health - amount);
    this.lastDamageTime = this.time;
    this.game.stats.damageTaken += amount;
    this.addTrauma(0.2 + amount * 0.012);
    this.game.audio.hurt();
    if (this.game.hud && this.game.hud.onDamage) this.game.hud.onDamage(amount, from);
    if (this.health <= 0) {
      this.alive = false;
      this.deathT = 0;
      this.sprinting = false;
      this.sliding = false;
      this.rolling = false;
      if (this.game.onPlayerDeath) this.game.onPlayerDeath(cause);
    }
  }

  _tryStand() {
    const head = this.position.y + STAND_H;
    const ceil = this.game.world.ceilingHeight(this.position.x, this.position.z, PLAYER_RADIUS, this.position.y + CROUCH_H);
    if (ceil >= head) this.crouching = false;
  }

  /** True while a slide or roll is driving the body (stance / sprint input is ignored). */
  get inMove() { return this.sliding || this.rolling; }

  /** Roll progress 0..1, or 0 when not rolling. */
  get rollU() { return this.rolling ? clamp(this.rollT / ROLL_TIME, 0, 1) : 0; }

  _startSlide() {
    const hs = this.horizontalSpeed;
    if (hs > 0.5) {
      this.slideDirX = this.velocity.x / hs;
      this.slideDirZ = this.velocity.z / hs;
    } else {
      this.slideDirX = -Math.sin(this.yaw);
      this.slideDirZ = -Math.cos(this.yaw);
    }
    this.sliding = true;
    this.slideT = 0;
    this.slideAir = 0;
    this.sprinting = false;
    this.crouching = true; // low hitbox; the slide ends in a crouch
    this.game.audio.throwWhoosh();
  }

  _endSlide() {
    this.sliding = false;
    this.slideCooldown = SLIDE_COOLDOWN;
  }

  _startRoll(wx, wz) {
    const wl = Math.hypot(wx, wz);
    if (wl > 0.01) {
      this.rollDirX = wx / wl;
      this.rollDirZ = wz / wl;
    } else {
      this.rollDirX = -Math.sin(this.yaw);
      this.rollDirZ = -Math.cos(this.yaw);
    }
    this.rolling = true;
    this.rollT = 0;
    this.sprinting = false;
    this.rollWasCrouching = this.crouching;
    this.crouching = true;
    this.game.audio.throwWhoosh();
  }

  _endRoll() {
    this.rolling = false;
    this.rollCooldown = ROLL_COOLDOWN;
    if (!this.rollWasCrouching) this._tryStand();
    this.game.audio.footstep(true);
  }

  update(dt) {
    this.time += dt;
    if (!this.alive) {
      this._updateDead(dt);
      return;
    }
    const { input, world, weapon, audio } = this.game;
    const adsT = weapon ? weapon.adsT : 0;

    // ---- look (slower while zoomed in, by the same factor as the magnification)
    const sens = SENSITIVITY * (weapon ? weapon.sensScale : 1);
    this.yaw -= input.mouse.dx * sens;
    this.pitch = clamp(this.pitch - input.mouse.dy * sens, -1.5, 1.5);

    // ---- stance (C while sprinting on the ground slides instead of crouching)
    this.slideCooldown -= dt;
    if (!this.rolling) this.rollCooldown -= dt;
    if (input.pressed('KeyC') && !this.inMove) {
      if (this.sprinting && this.grounded && !this.onLadder && this.slideCooldown <= 0) this._startSlide();
      else if (this.crouching) this._tryStand();
      else this.crouching = true;
    }

    // ---- wish direction
    const f = (input.down('KeyW') ? 1 : 0) - (input.down('KeyS') ? 1 : 0);
    const s = (input.down('KeyD') ? 1 : 0) - (input.down('KeyA') ? 1 : 0);
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    let wx = -sin * f + cos * s;
    let wz = -cos * f - sin * s;
    const wl = Math.hypot(wx, wz);
    if (wl > 1) { wx /= wl; wz /= wl; }

    // ---- roll
    if (input.pressed('KeyQ') && !this.inMove && this.grounded && !this.onLadder && this.rollCooldown <= 0) {
      this._startRoll(wx, wz);
    }

    const shift = input.down('ShiftLeft') || input.down('ShiftRight');
    const wantSprint = !this.inMove && shift && f > 0 && this.grounded && adsT < 0.3 && !(weapon && weapon.blocksSprint);
    if (wantSprint && this.crouching) this._tryStand();
    this.sprinting = wantSprint && !this.crouching;

    let speed = this.crouching ? CROUCH_SPEED : this.sprinting ? SPRINT : WALK;
    speed = lerp(speed, Math.min(speed, weapon ? weapon.def.adsMove : ADS_SPEED), adsT);

    // ---- ladder
    this.ladderCooldown -= dt;
    const ladder = this.ladderCooldown <= 0 && !this.inMove ? world.ladderAt(this.position) : null;
    this.onLadder = !!ladder && (!this.grounded || f > 0);
    let horizontal = 1;
    if (this.onLadder) {
      horizontal = this.position.y > ladder.top - 0.8 ? 0.7 : 0.08;
      this.velocity.y = f * CLIMB;
      this.crouching = false;
      if (input.pressed('Space')) {
        this.onLadder = false;
        this.ladderCooldown = 0.5;
        this.velocity.y = 2.5;
      }
    }

    // ---- horizontal velocity (a slide / roll drives it while grounded; in the air momentum carries)
    if (this.sliding) {
      this.slideT += dt;
      const u = clamp(this.slideT / SLIDE_TIME, 0, 1);
      const sp = lerp(SLIDE_END, SLIDE_START, (1 - u) * (1 - u));
      if (this.grounded) {
        this.velocity.x = this.slideDirX * sp;
        this.velocity.z = this.slideDirZ * sp;
      }
    } else if (this.rolling) {
      this.rollT += dt;
      const sp = ROLL_SPEED * (1 - 0.45 * this.rollU);
      if (this.grounded) {
        this.velocity.x = this.rollDirX * sp;
        this.velocity.z = this.rollDirZ * sp;
      }
    } else {
      const k = damp(this.onLadder ? 14 : this.grounded ? 13 : 2.2, dt);
      this.velocity.x += (wx * speed * horizontal - this.velocity.x) * k;
      this.velocity.z += (wz * speed * horizontal - this.velocity.z) * k;
    }

    // ---- jump / gravity (a slide can be cancelled into a jump; a roll can't)
    if (!this.onLadder) {
      if (input.pressed('Space') && this.grounded && this.ladderCooldown <= 0 && !this.rolling) {
        if (this.sliding) this._endSlide();
        if (this.crouching) this._tryStand();
        if (!this.crouching) {
          this.velocity.y = JUMP_V;
          this.grounded = false;
        }
      }
      this.velocity.y -= GRAVITY * dt;
    }

    // ---- integrate + collide
    const prevY = this.position.y;
    const prevX = this.position.x, prevZ = this.position.z;
    this.position.x += this.velocity.x * dt;
    this.position.z += this.velocity.z * dt;
    world.resolveCylinder(this.position, PLAYER_RADIUS, this.height);
    const wantMove = Math.hypot(this.velocity.x, this.velocity.z) * dt;
    const blocked = wantMove > 1e-4 && Math.hypot(this.position.x - prevX, this.position.z - prevZ) < wantMove * 0.35;
    this.position.y += this.velocity.y * dt;

    if (this.velocity.y > 0) {
      const ceil = world.ceilingHeight(this.position.x, this.position.z, PLAYER_RADIUS, prevY + this.height);
      if (this.position.y + this.height > ceil) {
        this.position.y = ceil - this.height;
        this.velocity.y = 0;
      }
    }

    const ground = world.groundHeight(this.position.x, this.position.z, PLAYER_RADIUS, Math.max(prevY, this.position.y));
    const wasGrounded = this.grounded;
    if (this.position.y <= ground) {
      const rise = ground - this.position.y;
      if (wasGrounded && rise > 0.02) this.stepOffset = Math.max(-0.4, this.stepOffset - rise);
      this.position.y = ground;
      if (this.velocity.y <= 0) {
        if (!wasGrounded && this.velocity.y < -4) {
          audio.footstep(true);
          this.stepOffset = Math.max(-0.25, this.stepOffset + this.velocity.y * 0.018);
        }
        this.velocity.y = 0;
        this.grounded = true;
      }
    } else {
      this.grounded = false;
    }

    // ---- slide / roll end
    if (this.sliding) {
      this.slideAir = this.grounded ? 0 : this.slideAir + dt;
      // Short ungrounded moments (bumps, downhill) are tolerated; a real drop or a wall ends it.
      if (this.slideT >= SLIDE_TIME || this.slideAir > 0.15 || blocked) this._endSlide();
    }
    if (this.rolling && this.rollT >= ROLL_TIME) this._endRoll();

    // ---- footsteps + bob
    const hs = this.horizontalSpeed;
    if (this.grounded && hs > 1 && !this.inMove) {
      this.stepDist += hs * dt;
      const stride = (this.sprinting ? 2.5 : 2.0) * (this.crouching ? 0.7 : 1);
      if (this.stepDist > stride) { this.stepDist = 0; audio.footstep(this.sprinting); }
      this.bobPhase += hs * dt * 1.65;
    } else if (this.onLadder && Math.abs(this.velocity.y) > 0.5) {
      this.stepDist += Math.abs(this.velocity.y) * dt;
      if (this.stepDist > 0.7) { this.stepDist = 0; audio.footstep(false); }
    }
    const bobTarget = this.grounded && !this.inMove ? Math.min(hs / WALK, 1.5) : 0;
    this.bobAmount += (bobTarget - this.bobAmount) * damp(8, dt);

    // ---- health regeneration
    if (this.health < this.maxHealth && this.time - this.lastDamageTime > REGEN_DELAY) {
      this.health = Math.min(this.maxHealth, this.health + REGEN_RATE * dt);
    }

    // ---- recoil: part stays (the player has to pull down), part springs back
    const apply = damp(45, dt);
    const dp = this.pendingPitch * apply, dy = this.pendingYaw * apply;
    this.pendingPitch -= dp;
    this.pendingYaw -= dy;
    this.pitch = clamp(this.pitch + dp * 0.5, -1.5, 1.5);
    this.yaw += dy * 0.5;
    this.recoilPitch += dp * 0.5;
    this.recoilYaw += dy * 0.5;
    const rec = Math.exp(-7 * dt);
    this.recoilPitch *= rec;
    this.recoilYaw *= rec;

    this.trauma = Math.max(0, this.trauma - dt * 1.4);
    this._applyCamera(dt);
  }

  _updateDead(dt) {
    this.deathT += dt;
    this.velocity.x *= Math.exp(-6 * dt);
    this.velocity.z *= Math.exp(-6 * dt);
    this.position.x += this.velocity.x * dt;
    this.position.z += this.velocity.z * dt;
    const ground = this.game.world.groundHeight(this.position.x, this.position.z, PLAYER_RADIUS, this.position.y);
    this.velocity.y -= GRAVITY * dt;
    this.position.y = Math.max(ground, this.position.y + this.velocity.y * dt);
    this.trauma = Math.max(0, this.trauma - dt * 1.4);
    this.recoilPitch *= Math.exp(-7 * dt);
    this.recoilYaw *= Math.exp(-7 * dt);
    this._applyCamera(dt);
  }

  _applyCamera(dt) {
    const weapon = this.game.weapon;
    const adsT = weapon ? weapon.adsT : 0;
    const dead = !this.alive;
    const rollU = this.rollU;
    const eyeTarget = dead ? 0.28
      : this.sliding ? EYE_SLIDE
      : this.rolling ? lerp(EYE_CROUCH, EYE_ROLL, Math.sin(Math.PI * rollU))
      : this.crouching ? EYE_CROUCH : EYE_STAND;
    this.eye += (eyeTarget - this.eye) * damp(dead ? 4 : this.inMove ? 18 : 12, dt);
    this.slideTilt += ((this.sliding ? 0.07 : 0) - this.slideTilt) * damp(10, dt);
    this.stepOffset *= Math.exp(-12 * dt);

    const bobK = this.bobAmount * (1 - 0.8 * adsT);
    const bobY = Math.sin(this.bobPhase * 2) * 0.028 * bobK;
    const bobX = Math.cos(this.bobPhase) * 0.016 * bobK;
    const cos = Math.cos(this.yaw), sin = Math.sin(this.yaw);

    const t = this.time, sh = this.trauma * this.trauma;
    const shakePitch = sh * 0.05 * (Math.sin(t * 63) + Math.sin(t * 37.7)) * 0.5;
    const shakeYaw = sh * 0.05 * (Math.sin(t * 51 + 2) + Math.sin(t * 29.3)) * 0.5;
    const shakeRoll = sh * 0.04 * Math.sin(t * 44 + 1);
    const deathRoll = dead ? Math.min(1, this.deathT * 1.6) * 0.55 : 0;

    this.camera.position.set(
      this.position.x + cos * bobX,
      this.position.y + this.eye + bobY + this.stepOffset,
      this.position.z - sin * bobX,
    );
    this.camera.rotation.set(
      this.pitch + this.recoilPitch + shakePitch + (weapon ? weapon.aimSwayY : 0),
      this.yaw + this.recoilYaw + shakeYaw + (weapon ? weapon.aimSwayX : 0),
      shakeRoll + deathRoll + this.slideTilt,
      'YXZ',
    );

    // Roll: one full turn around the horizontal axis perpendicular to the roll direction
    // (forward roll tumbles the view down and over, a side roll spins it sideways).
    if (this.rolling) {
      const e = rollU * rollU * (3 - 2 * rollU);
      _rollAxis.set(-this.rollDirZ, 0, this.rollDirX);
      _rollQuat.setFromAxisAngle(_rollAxis, -Math.PI * 2 * e);
      this.camera.quaternion.premultiply(_rollQuat);
    }
  }
}
