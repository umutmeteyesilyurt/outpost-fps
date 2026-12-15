// The player's weapons: six procedural view-models (rifle, pistol, shotgun,
// sniper, AK-47, RPG), switching, hip fire / aim down sights (a scope overlay
// for the sniper), recoil, spread, magazines, reloads, hitscan shooting and
// rocket launches (the rockets themselves fly in rockets.js).

import * as THREE from 'three';
import { clamp, damp, lerp, smoothstep } from '../core/noise.js';
import { WEAPONS, WEAPON_ORDER, falloffAt } from './weaponDefs.js';
import { buildViewModels } from './viewmodels.js';

const WEAPON_HIP_FOV = 58;
const DEG = Math.PI / 180;
const LOWER_TIME = 0.16; // putting the weapon in hand away
const TRIGGER_BUFFER = 0.14; // a semi-auto click this long before the gun is ready still fires
const WHEEL_INTERVAL = 0.14;

const _dir = new THREE.Vector3();
const _base = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _from = new THREE.Vector3();
const _end = new THREE.Vector3();
const _pos = new THREE.Vector3();
const _vel = new THREE.Vector3();

function flashTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.translate(64, 64);
  const grad = g.createRadialGradient(0, 0, 0, 0, 0, 60);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.25, 'rgba(255,220,150,0.8)');
  grad.addColorStop(1, 'rgba(255,140,40,0)');
  g.fillStyle = grad;
  for (let i = 0; i < 7; i++) {
    g.rotate((Math.PI * 2) / 7 + (i % 2) * 0.3);
    g.beginPath();
    g.moveTo(-9, 0); g.lineTo(0, -62 + (i % 3) * 10); g.lineTo(9, 0);
    g.closePath(); g.fill();
  }
  g.beginPath(); g.arc(0, 0, 30, 0, Math.PI * 2); g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Weapon {
  constructor(game) {
    this.game = game;
    this.root = new THREE.Group(); // pose: hip / ADS / sway / reload / switching
    this.kick = new THREE.Group(); // recoil kick
    this.root.add(this.kick);
    game.weaponCamera.add(this.root);
    game.weaponScene.add(game.weaponCamera);

    this._buildLights();
    this.models = buildViewModels();
    for (const id of WEAPON_ORDER) this.kick.add(this.models[id].group);
    this._buildFlash();

    this.slots = WEAPON_ORDER.map((id) => ({
      id, def: WEAPONS[id], model: this.models[id], ammo: 0, reserve: 0, cooldown: 0,
    }));
    this._hits = new Map();
    this.reset();
  }

  // The weapon in hand (read by the HUD, the player and the enemies).
  get slot() { return this.slots[this.index]; }
  get def() { return this.slots[this.index].def; }
  get ammo() { return this.slots[this.index].ammo; }
  get reserve() { return this.slots[this.index].reserve; }
  get switching() { return this.nextIndex >= 0 || this.lowerT > 0.25; }

  reset() {
    for (const s of this.slots) {
      s.ammo = s.def.magSize;
      s.reserve = s.def.reserveStart;
      s.cooldown = 0;
    }
    this.index = 0;
    this.nextIndex = -1;
    this.lowerT = 0; // 0 = raised, 1 = fully lowered
    this.adsT = 0;
    this.scopeT = 0;
    this.sprintT = 0;
    this.triggerT = 0;
    this.reloading = false;
    this.reloadT = 0;
    this.shellAt = 0;
    this.reloadEndAt = Infinity;
    this.reloadStop = false;
    this.emptyReload = false;
    this.autoReloadAt = -1;
    this.cycling = false;
    this.cycleT = 0;
    this.cycleDur = 1;
    this.bloom = 0;
    this.spread = 0.02;
    this.crosshairSpread = 0.02;
    this.kickZ = 0;
    this.kickRot = 0;
    this.slideT = 0;
    this.shellBob = 0;
    this.swayX = 0;
    this.swayY = 0;
    this.aimSwayX = 0;
    this.aimSwayY = 0;
    this.sensScale = 1;
    this.flashT = 0;
    this.lastShot = -10;
    this.lastWheel = -10;
    this.blocksSprint = false;
    this.time = 0;
    this.shadeT = 0;
    this.sunlit = 1;
    this._show();
  }

  /** One ammo pack tops up every weapon a little. Returns false if nothing needed it. */
  addAmmoPack(scale = 1) {
    let used = false;
    for (const s of this.slots) {
      if (!s.def.pickup || s.reserve >= s.def.reserveMax) continue; // rockets only come from rocket crates
      s.reserve = Math.min(s.def.reserveMax, s.reserve + Math.max(1, Math.round(s.def.pickup * scale)));
      used = true;
    }
    return used;
  }

  // ------------------------------------------------------------------- build

  _buildLights() {
    const { weaponScene, level } = this.game;
    weaponScene.environment = level.sky.environment;
    weaponScene.environmentIntensity = 0.55;
    // Same sun and sky colours as the map, so the gun sits in the same light.
    const { sun, hemi } = level.sky;
    this.sunIntensity = level.sky.sunIntensity;
    this.sunLight = new THREE.DirectionalLight(sun.color, this.sunIntensity);
    this.sunLight.position.copy(level.sky.sunDir);
    weaponScene.add(this.sunLight);
    weaponScene.add(new THREE.HemisphereLight(hemi.color, hemi.groundColor, 0.8));
    this.flashLight = new THREE.PointLight(0xffb060, 0, 3, 2);
    weaponScene.add(this.flashLight);
  }

  _buildFlash() {
    const mat = new THREE.MeshBasicMaterial({
      map: flashTexture(),
      color: new THREE.Color(16, 10, 4.5),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.flash = new THREE.Group();
    this.flashStar = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.2), mat);
    const side = new THREE.PlaneGeometry(0.11, 0.3).rotateX(-Math.PI / 2).translate(0, 0, -0.11);
    const sideA = new THREE.Mesh(side, mat);
    const sideB = new THREE.Mesh(side, mat);
    sideB.rotation.z = Math.PI / 2;
    this.flash.add(this.flashStar, sideA, sideB);
    this.flash.visible = false;
  }

  /** Make the model of the current slot the visible one. */
  _show() {
    for (const s of this.slots) s.model.group.visible = s === this.slot;
    this.muzzle = this.slot.model.muzzle;
    this.muzzle.add(this.flash);
    this.flash.visible = false;
    this.flashT = 0;
    this.cycling = false;
    this.kickZ = this.kickRot = this.slideT = 0;
    this.bloom = 0;
  }

  // --------------------------------------------------------------- switching

  select(i) {
    if (i < 0 || i >= this.slots.length || i === this.nextIndex) return;
    if (i === this.index) {
      this.nextIndex = -1; // changed their mind while it was being lowered
      return;
    }
    this.nextIndex = i;
    this._cancelReload();
    this.game.audio.switchWeapon();
  }

  _switchToLoaded() {
    const i = this.slots.findIndex((s) => s.ammo + s.reserve > 0);
    if (i >= 0) this.select(i);
  }

  // ------------------------------------------------------------------ reload

  startReload() {
    const { slot, def } = this;
    if (this.reloading || this.switching || slot.ammo >= def.magSize || slot.reserve <= 0) return;
    this.reloading = true;
    this.reloadT = 0;
    this.autoReloadAt = -1;
    this.reloadStop = false;
    this.emptyReload = slot.ammo === 0;
    this.shellAt = def.reload.start || 0;
    this.reloadEndAt = Infinity;
    this.cycling = false;
  }

  _cancelReload() {
    this.reloading = false;
    this.reloadT = 0;
    this.autoReloadAt = -1;
  }

  _finishReload() {
    const { slot, def } = this;
    const take = Math.min(def.magSize - slot.ammo, slot.reserve);
    slot.ammo += take;
    slot.reserve -= take;
    this.reloading = false;
    this.reloadT = 0;
  }

  // -------------------------------------------------------------------- fire

  /** Where the muzzle appears in the world view (the view-model uses its own FOV). */
  _muzzleWorld(out) {
    const { camera, weaponCamera } = this.game;
    weaponCamera.updateMatrixWorld(true);
    this.muzzle.getWorldPosition(out);
    weaponCamera.worldToLocal(out);
    const k = Math.tan((camera.fov * DEG) / 2) / Math.tan((weaponCamera.fov * DEG) / 2);
    out.x *= k;
    out.y *= k;
    return out.applyMatrix4(camera.matrixWorld);
  }

  /** Throw a spent case out of the ejection port. */
  _eject(shell = false) {
    const { camera, particles, player } = this.game;
    if (!particles.casing) return;
    camera.getWorldDirection(_dir);
    _right.setFromMatrixColumn(camera.matrixWorld, 0);
    _up.setFromMatrixColumn(camera.matrixWorld, 1);
    const side = lerp(0.17, 0.04, this.adsT);
    _pos.copy(camera.position).addScaledVector(_dir, 0.42).addScaledVector(_right, side).addScaledVector(_up, -0.1);
    _vel.copy(_right).multiplyScalar(1.4 + Math.random() * 1.2)
      .addScaledVector(_up, 1.2 + Math.random())
      .addScaledVector(_dir, -0.4 + Math.random() * 0.6);
    _vel.x += player.velocity.x;
    _vel.z += player.velocity.z;
    particles.casing(_pos, _vel, shell);
  }

  fire() {
    const { camera, player, audio, tracers, enemies } = this.game;
    const slot = this.slot, def = slot.def, a = this.adsT;
    slot.ammo--;
    slot.cooldown += def.interval; // keeps the leftover time so the rate is frame-rate independent
    this.lastShot = this.time;

    camera.getWorldDirection(_base);
    _right.setFromMatrixColumn(camera.matrixWorld, 0);
    _up.setFromMatrixColumn(camera.matrixWorld, 1);
    const origin = camera.position;
    const cone = this.spread + lerp(def.pelletSpread, def.pelletSpreadAds, a);
    this._muzzleWorld(_from);

    if (def.projectile) this._launchRocket(def, origin, cone);
    else this._hitscan(def, origin, cone);

    tracers.flashLight(_from, def.flashLight);
    audio.shot(null, def.sound);
    enemies.hearGunshot(origin, def.loudness);

    // Kick. Some guns climb the longer the trigger is held (bloom builds up).
    const r = def.recoil;
    const climb = 1 + (r.climb || 0) * this.bloom;
    player.addRecoil(
      lerp(r.pitch, r.pitchAds, a) * (0.85 + Math.random() * 0.3) * climb,
      (Math.random() - 0.5 + (r.yawBias || 0)) * lerp(r.yaw, r.yawAds, a),
    );
    this.kickZ += lerp(r.kickZ, r.kickZAds, a);
    this.kickRot += lerp(r.kickRot, r.kickRotAds, a);
    this.bloom = Math.min(1.6, this.bloom + def.bloomPerShot);
    this.slideT = 1;
    if (def.projectile) player.addTrauma(0.3);
    else if (def.pellets > 1 || def.scope) player.addTrauma(0.12);

    this.flashT = 0.05;
    this.flash.visible = true;
    this.flash.rotation.z = Math.random() * Math.PI * 2;
    this.flash.scale.setScalar((0.75 + Math.random() * 0.6) * lerp(1, 0.55, a) * def.flash);
    this.flashLight.intensity = 2.5 * def.flash;

    if (def.cycle) {
      // Pump / bolt actions are worked by hand before the next shot.
      if (slot.ammo > 0) {
        this.cycling = true;
        this.cycleT = 0;
        this.cycleDur = def.interval * 0.92;
      }
    } else if (!def.projectile) {
      this._eject();
    }
    if (slot.ammo === 0 && slot.reserve > 0) this.autoReloadAt = this.time + 0.35;
  }

  /** Send a rocket from the muzzle toward whatever the (spread) aim ray points at. */
  _launchRocket(def, origin, cone) {
    const { world, enemies, rockets, particles, stats } = this.game;
    const ang = Math.tan(cone * Math.sqrt(Math.random()));
    const phi = Math.random() * Math.PI * 2;
    _dir.copy(_base).addScaledVector(_right, ang * Math.cos(phi)).addScaledVector(_up, ang * Math.sin(phi)).normalize();

    // The muzzle sits off to the side, so converge on the aim point instead of flying parallel.
    const hit = world.raycast(origin, _dir, def.range);
    let dist = hit ? hit.dist : def.range;
    const enemyHit = enemies.raycast(origin, _dir, dist);
    if (enemyHit) dist = enemyHit.dist;
    _end.copy(origin).addScaledVector(_dir, dist);
    if (world.blocked(origin, _from)) _from.copy(origin); // hugging a wall: launch from the eye
    _vel.subVectors(_end, _from);
    if (_vel.lengthSq() < 4) _vel.copy(_dir); // target right in front of the face
    _vel.normalize();
    rockets.launch(_from, _vel, def.projectile, 'player');

    stats.weapons[def.id].shots++; // rockets do not count toward rifle accuracy

    // Muzzle puff and the backblast behind the shooter.
    particles.smoke(_from, { count: 4, size: 0.7, life: 1.6, dark: 0.55, spread: 0.15, vel: _vel.clone().multiplyScalar(2) });
    _pos.copy(origin).addScaledVector(_base, -1.1).addScaledVector(_right, 0.25);
    particles.smoke(_pos, { count: 7, size: 1.3, life: 2.8, dark: 0.62, spread: 0.45, vel: _base.clone().multiplyScalar(-4) });
    particles.flash(_pos, 1.6, [14, 8, 3]);
  }

  /** Instant-hit bullets / pellets. */
  _hitscan(def, origin, cone) {
    const { world, audio, tracers, enemies, stats } = this.game;
    // Several pellets can strike the same soldier: add them up and report one hit.
    const hits = this._hits;
    hits.clear();
    for (let i = 0; i < def.pellets; i++) {
      const ang = Math.tan(cone * Math.sqrt(Math.random()));
      const phi = Math.random() * Math.PI * 2;
      _dir.copy(_base).addScaledVector(_right, ang * Math.cos(phi)).addScaledVector(_up, ang * Math.sin(phi)).normalize();

      const hit = world.raycast(origin, _dir, def.range);
      const enemyHit = enemies.raycast(origin, _dir, hit ? hit.dist : def.range);
      if (enemyHit) {
        _end.copy(enemyHit.point);
        const dmg = def.damage * falloffAt(def, enemyHit.dist) * (enemyHit.head ? def.headMult : 1);
        let h = hits.get(enemyHit.enemy);
        if (!h) {
          h = { enemy: enemyHit.enemy, damage: 0, head: false, point: enemyHit.point, dir: _dir.clone() };
          hits.set(enemyHit.enemy, h);
        }
        h.damage += dmg;
        h.head = h.head || enemyHit.head;
        enemies.hitEffect(enemyHit.point, _dir);
      } else if (hit) {
        _end.copy(hit.point);
        tracers.impact(hit);
        if (i < 3) audio.impact(hit.point, hit.material);
        if (hit.collider) this.game.damageCollider(hit.collider, def.damage * falloffAt(def, hit.dist), def.id);
      } else {
        _end.copy(origin).addScaledVector(_dir, def.range);
      }
      if (def.pellets === 1 || i % 2 === 0) tracers.tracer(_from, _end);
    }

    stats.shots++;
    const w = stats.weapons[def.id];
    w.shots++;
    if (hits.size) {
      stats.hits++;
      w.hits++;
    }
    for (const h of hits.values()) enemies.applyHit(h, def.id);
  }

  // ------------------------------------------------------------------ update

  update(dt) {
    const { input, player, camera, weaponCamera, audio, world, level, grenades } = this.game;
    this.time += dt;

    camera.updateMatrixWorld();
    weaponCamera.position.copy(camera.position);
    weaponCamera.quaternion.copy(camera.quaternion);

    const alive = player.alive;

    // ---- switching: 1-6 and the mouse wheel
    if (alive) {
      for (let i = 0; i < this.slots.length; i++) if (input.pressed(`Digit${i + 1}`)) this.select(i);
      if (input.mouse.wheel !== 0 && this.time - this.lastWheel > WHEEL_INTERVAL) {
        this.lastWheel = this.time;
        const n = this.slots.length;
        const from = this.nextIndex >= 0 ? this.nextIndex : this.index;
        this.select((from + (input.mouse.wheel > 0 ? 1 : n - 1)) % n);
      }
    }
    if (this.nextIndex >= 0) {
      this.lowerT = Math.min(1, this.lowerT + dt / LOWER_TIME);
      if (this.lowerT >= 1) {
        this.index = this.nextIndex;
        this.nextIndex = -1;
        this._show();
      }
    } else if (this.lowerT > 0) {
      this.lowerT = Math.max(0, this.lowerT - dt / Math.max(0.1, this.def.switchTime - LOWER_TIME));
    }

    const slot = this.slot, def = slot.def, model = slot.model;
    const busy = this.switching || (grenades ? grenades.busy : false);

    const wantAds = alive && input.mouse.right && !this.reloading && !player.sprinting && !player.rolling && !busy;
    this.adsT = clamp(this.adsT + (wantAds ? dt : -dt) / def.adsTime, 0, 1);
    this.scopeT = def.scope ? smoothstep(0.8, 1, this.adsT) : 0;
    this.sprintT += ((player.sprinting ? 1 : 0) - this.sprintT) * damp(10, dt);
    this.blocksSprint = input.mouse.left || this.time - this.lastShot < 0.25;

    for (const s of this.slots) {
      s.cooldown -= dt;
      const carry = s === slot && def.auto && input.mouse.left && !this.reloading && s.ammo > 0 && !busy;
      if (!carry && s.cooldown < 0) s.cooldown = 0;
    }

    // ---- spread (radians)
    this.bloom = Math.max(0, this.bloom - dt * def.bloomDecay);
    const move = clamp(player.horizontalSpeed / 7, 0, 1);
    const sp0 = def.spread;
    const hip = sp0.hip + move * sp0.move + this.bloom * sp0.bloom + (player.grounded ? 0 : sp0.air) - (player.crouching ? sp0.hip * 0.3 : 0);
    const ads = sp0.ads + move * sp0.moveAds + this.bloom * sp0.bloomAds + (player.grounded ? 0 : sp0.air * 0.5);
    this.spread = lerp(hip, ads, this.adsT);
    this.crosshairSpread = this.spread + lerp(def.pelletSpread, def.pelletSpreadAds, this.adsT);

    // ---- triggers
    if (input.mouse.leftPressed) this.triggerT = TRIGGER_BUFFER;
    else this.triggerT -= dt;
    if (alive && !busy) {
      if (input.pressed('KeyR')) this.startReload();
      if (this.autoReloadAt > 0 && this.time >= this.autoReloadAt) this.startReload();
      const pull = def.auto ? input.mouse.left : this.triggerT > 0;
      if (pull && slot.cooldown <= 0 && this.sprintT < 0.35 && !player.rolling) {
        if (this.reloading) {
          // Shells go in one at a time, so a loaded shotgun can stop and shoot.
          if (def.reload.type === 'shell' && slot.ammo > 0) this.reloadStop = true;
        } else if (slot.ammo > 0) {
          this.fire();
          if (def.auto && slot.cooldown <= 0 && slot.ammo > 0) this.fire(); // catch up at very low frame rates
          this.triggerT = 0;
        } else if (input.mouse.leftPressed) {
          audio.dryFire();
          slot.cooldown = 0.2;
          this.triggerT = 0;
          if (slot.reserve > 0) this.startReload();
          else this._switchToLoaded();
        }
      }
    }

    // ---- pump / bolt cycle
    let cycleU = -1;
    if (this.cycling) {
      const prev = this.cycleT;
      this.cycleT += dt;
      const soundAt = def.cycle === 'pump' ? 0.16 : 0.12;
      if (prev < soundAt && this.cycleT >= soundAt) {
        if (def.cycle === 'pump') audio.pump();
        else audio.boltAction();
      }
      const ejectAt = this.cycleDur * 0.34;
      if (prev < ejectAt && this.cycleT >= ejectAt) this._eject(def.cycle === 'pump');
      cycleU = this.cycleT / this.cycleDur;
      if (cycleU >= 1) this.cycling = false;
    }

    // ---- reload timeline
    let reloadPose = 0, magOut = 0, magVisible = true, endPump = 0;
    if (this.reloading) {
      const prev = this.reloadT;
      this.reloadT += dt;
      const t = this.reloadT;
      const crossed = (at) => prev < at && t >= at;
      const r = def.reload;
      if (r.type === 'mag') {
        const k = r.time / 2.2; // the rifle's timeline, stretched
        if (crossed(0.3 * k)) audio.magOut();
        if (crossed(1.25 * k)) audio.magIn();
        if (crossed(1.8 * k)) audio.bolt();
        reloadPose = smoothstep(0, 0.3, t) * (1 - smoothstep(r.time - 0.35, r.time, t));
        magOut = smoothstep(0.3 * k, 0.5 * k, t) * (1 - smoothstep(1.05 * k, 1.25 * k, t));
        magVisible = !(t > 0.55 * k && t < 1.0 * k);
        if (t >= r.time) this._finishReload();
      } else {
        if (this.reloadEndAt === Infinity && t >= this.shellAt) {
          slot.ammo++;
          slot.reserve--;
          this.shellBob = 1;
          audio.shell();
          if (slot.ammo < def.magSize && slot.reserve > 0 && !this.reloadStop) this.shellAt += r.each;
          else this.reloadEndAt = t + r.end;
        }
        const closing = this.reloadEndAt === Infinity ? 0 : smoothstep(this.reloadEndAt - r.end * 0.7, this.reloadEndAt, t);
        reloadPose = smoothstep(0, 0.3, t) * (1 - closing);
        if (this.reloadEndAt !== Infinity && this.emptyReload) {
          // Chamber the first shell after loading an empty gun.
          const u = (t - (this.reloadEndAt - r.end)) / r.end;
          endPump = Math.sin(Math.PI * clamp(u * 1.25, 0, 1));
          if (crossed(this.reloadEndAt - r.end + 0.06)) audio.pump();
        }
        if (t >= this.reloadEndAt) {
          this.reloading = false;
          this.reloadT = 0;
          slot.cooldown = Math.max(slot.cooldown, 0.1);
        }
      }
    }

    // ---- moving parts
    if (model.mag) {
      model.mag.visible = magVisible;
      model.mag.position.y = model.magBaseY - model.magDrop * magOut;
    }
    if (model.rocket) {
      // Gone once fired; a fresh one appears in front of the muzzle and slides in.
      const loading = this.reloading && this.reloadT > 0.55 * (def.reload.time / 2.2);
      model.rocket.visible = slot.ammo > 0 || loading;
      model.rocket.position.z = model.rocketBaseZ - 0.3 * magOut;
    }
    this.slideT = Math.max(0, this.slideT - dt * 14);
    if (model.slide) {
      const locked = slot.ammo === 0 && !this.reloading ? 1 : 0; // slide stays back on an empty pistol
      model.slide.position.z = 0.034 * Math.max(this.slideT, locked);
    }
    this.shellBob = Math.max(0, this.shellBob - dt * 5);
    let cant = 0;
    if (model.pump) {
      const back = cycleU >= 0 ? Math.sin(Math.PI * clamp((cycleU - 0.12) / 0.62, 0, 1)) : 0;
      model.pump.position.z = model.pumpBaseZ + 0.075 * Math.max(back, endPump);
    }
    if (model.bolt) {
      let lift = 0, back = 0;
      if (cycleU >= 0) {
        lift = smoothstep(0.08, 0.22, cycleU) * (1 - smoothstep(0.72, 0.86, cycleU));
        back = smoothstep(0.22, 0.42, cycleU) * (1 - smoothstep(0.5, 0.7, cycleU));
      }
      model.bolt.rotation.z = lift * 0.95;
      model.bolt.position.z = model.boltBaseZ + back * 0.07;
      cant = lift * 0.12;
    }

    // ---- pose
    const a = this.adsT * this.adsT * (3 - 2 * this.adsT);
    _pos.lerpVectors(model.hip, model.ads, a);
    const bobK = player.bobAmount * (1 - 0.88 * a);
    _pos.x += Math.cos(player.bobPhase) * 0.007 * bobK;
    _pos.y += Math.sin(player.bobPhase * 2) * 0.006 * bobK;
    _pos.y += clamp(-player.velocity.y * 0.004, -0.025, 0.025) * (1 - a);

    const swayK = damp(10, dt);
    this.swayX += (clamp(-input.mouse.dx * 0.0007, -0.06, 0.06) - this.swayX) * swayK;
    this.swayY += (clamp(-input.mouse.dy * 0.0007, -0.06, 0.06) - this.swayY) * swayK;
    const sw = 1 - 0.7 * a;

    const sp = this.sprintT;
    const low = this.lowerT * this.lowerT * (3 - 2 * this.lowerT);
    const thr = grenades ? grenades.pose : 0;
    _pos.x -= 0.03 * sp + 0.05 * thr;
    _pos.y -= 0.045 * sp + 0.075 * reloadPose + 0.32 * low + 0.16 * thr + 0.012 * this.shellBob;
    _pos.z += 0.03 * reloadPose + 0.06 * low;

    this.root.position.copy(_pos);
    this.root.rotation.set(
      this.swayY * sw - 0.28 * sp + 0.38 * reloadPose - 0.85 * low - 0.3 * thr,
      this.swayX * sw + 0.6 * sp + 0.15 * reloadPose + 0.25 * thr,
      this.swayX * 0.7 * sw + 0.55 * reloadPose + cant + 0.2 * thr,
    );

    this.kickZ *= Math.exp(-17 * dt);
    this.kickRot *= Math.exp(-15 * dt);
    this.kick.position.z = this.kickZ;
    this.kick.rotation.x = this.kickRot;

    // The sniper's scope takes over the whole view; the HUD draws the reticle.
    model.group.visible = !(def.scope && this.scopeT > 0.5);

    // ---- field of view
    const baseFov = this.game.baseFov;
    const adsFov = (2 * Math.atan(Math.tan((baseFov * DEG) / 2) / def.zoom)) / DEG;
    const fov = lerp(baseFov + 5 * sp, adsFov, a);
    if (Math.abs(camera.fov - fov) > 0.01) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    const vmFov = lerp(WEAPON_HIP_FOV, def.vmAdsFov, a);
    if (Math.abs(weaponCamera.fov - vmFov) > 0.01) {
      weaponCamera.fov = vmFov;
      weaponCamera.updateProjectionMatrix();
    }
    // Slow the mouse down by the same factor the view is magnified.
    this.sensScale = Math.min(1, Math.tan((fov * DEG) / 2) / Math.tan((baseFov * DEG) / 2));

    // ---- a scoped rifle is never perfectly still
    const swayAmp = this.scopeT * (0.0014 + 0.004 * move) * (player.crouching ? 0.45 : 1);
    this.aimSwayX = swayAmp * (Math.sin(this.time * 0.9) + 0.5 * Math.sin(this.time * 2.1 + 1.3));
    this.aimSwayY = swayAmp * (Math.sin(this.time * 1.3 + 0.7) + 0.5 * Math.sin(this.time * 2.7));

    // ---- muzzle flash
    if (this.flashT > 0) {
      this.flashT -= dt;
      if (this.flashT <= 0) this.flash.visible = false;
    }
    this.flashLight.intensity *= Math.exp(-40 * dt);
    this.muzzle.getWorldPosition(this.flashLight.position);

    // ---- the view-model has no world shadows, so dim its sun when the player stands in shade
    this.shadeT -= dt;
    if (this.shadeT <= 0) {
      this.shadeT = 0.12;
      this._inShade = !!world.raycast(camera.position, level.sky.sunDir, 200);
    }
    this.sunlit += ((this._inShade ? 0.12 : 1) - this.sunlit) * damp(8, dt);
    this.sunLight.intensity = this.sunIntensity * this.sunlit;
  }
}
