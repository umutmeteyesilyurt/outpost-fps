// Bootstrap, game state and the main loop.

import * as THREE from 'three';
import './ui/style.css';
import { createRenderer, RenderPipeline, viewportSize } from './core/renderer.js';
import { Input } from './core/input.js';
import { World } from './core/physics.js';
import { AudioSystem } from './core/audio.js';
import { Level } from './level/level.js';
import { MAPS, getMap } from './level/maps/index.js';
import { Player } from './player/player.js';
import { Weapon } from './weapon/weapon.js';
import { Grenades } from './weapon/grenades.js';
import { Rockets } from './weapon/rockets.js';
import { WEAPON_ORDER } from './weapon/weaponDefs.js';
import { Tracers } from './effects/tracers.js';
import { Particles } from './effects/particles.js';
import { Explosions } from './effects/explosion.js';
import { EnemyManager } from './enemies/enemyManager.js';
import { Hud } from './ui/hud.js';
import { Screens } from './ui/screens.js';
import { Quality } from './core/quality.js';

const MAX_DT = 0.05;
const DEATH_SCREEN_DELAY = 2.2;
const MAP_PREF_KEY = 'outpost-fps.map';

/** The map to load: ?map=<id> in the address, else the last one picked, else the first. */
function chooseMap() {
  let id = new URLSearchParams(location.search).get('map');
  if (!id) {
    try { id = localStorage.getItem(MAP_PREF_KEY); } catch { /* storage blocked */ }
  }
  return getMap(id);
}

class Game {
  constructor() {
    const canvas = document.getElementById('game');
    this.renderer = createRenderer(canvas);
    this.scene = new THREE.Scene();
    this.weaponScene = new THREE.Scene();

    this.baseFov = 75; // hip-fire field of view; aiming zooms relative to it
    const { width, height } = viewportSize();
    const aspect = width / height;
    this.camera = new THREE.PerspectiveCamera(this.baseFov, aspect, 0.1, 3200);
    this.weaponCamera = new THREE.PerspectiveCamera(58, aspect, 0.01, 10);

    this.world = new World();
    this.input = new Input(canvas);
    this.audio = new AudioSystem();
    this._resetStats();

    this.maps = MAPS;
    this.map = chooseMap();
    this.level = new Level(this, this.map);
    this.particles = new Particles(this);
    this.tracers = new Tracers(this);
    this.explosions = new Explosions(this);
    this.player = new Player(this);
    this.weapon = new Weapon(this);
    this.grenades = new Grenades(this);
    this.rockets = new Rockets(this);
    this.enemies = new EnemyManager(this);
    this.hud = new Hud(this);
    this.screens = new Screens(this);

    this.pipeline = new RenderPipeline(this.renderer, this.scene, this.camera, this.weaponScene, this.weaponCamera);
    this.quality = new Quality(this);

    this.state = 'menu'; // menu | playing | paused | dead
    this.time = 0;
    this.hud.setVisible(false);

    this.input.onLockChange = (locked) => this._onLockChange(locked);
    window.addEventListener('resize', () => this._resize());
    this._resize();
    this._prewarm();
    this.pipeline.weaponPass.enabled = false; // no weapon behind the start screen

    this._last = performance.now();
    this._loop = this._loop.bind(this);
    requestAnimationFrame(this._loop);
  }

  _resetStats() {
    this.score = 0;
    this.stats = {
      kills: 0, headshots: 0, shots: 0, hits: 0, wave: 1, time: 0,
      grenades: 0, damageTaken: 0,
      weapons: Object.fromEntries(WEAPON_ORDER.map((id) => [id, { shots: 0, hits: 0, kills: 0 }])),
      causes: {}, // kills by what did it (weapon id incl. 'rpg', 'grenade', 'barrel')
    };
  }

  /**
   * Compile every shader up front. Pooled effects are normally invisible until
   * first use, which would otherwise cause a hitch on the first shot / explosion.
   */
  _prewarm() {
    const systems = [this.tracers, this.particles, this.explosions, this.enemies, this.grenades, this.rockets]
      .filter((s) => s && s.setPrewarm);
    systems.forEach((s) => s.setPrewarm(true));
    this.weapon.flash.visible = true;
    this.renderer.compile(this.scene, this.camera);
    this.renderer.compile(this.weaponScene, this.weaponCamera);
    this.pipeline.weaponPass.enabled = true;
    this.pipeline.render(0);
    this.weapon.flash.visible = false;
    systems.forEach((s) => s.setPrewarm(false));
  }

  // ------------------------------------------------------------ game events

  /** A bullet or blast struck a collider that may react (barrels, later crates). */
  damageCollider(collider, amount) {
    if (collider.barrel) this.explosions.damageBarrel(collider.barrel, amount);
  }

  /**
   * cause: weapon id, 'grenade' or 'barrel'. owner: who set an explosion off
   * ('player', an enemy, or null for a barrel).
   */
  onEnemyKilled(enemy, head, cause = 'rifle', owner = null) {
    if (owner && owner !== 'player') {
      // Caught by one of their own grenades: no credit for the player.
      this.hud.killFeed('Enemy caught in their own blast');
      return;
    }
    this.stats.kills++;
    if (head) this.stats.headshots++;
    if (this.stats.weapons[cause]) this.stats.weapons[cause].kills++;
    this.stats.causes[cause] = (this.stats.causes[cause] || 0) + 1;
    const explosion = cause === 'grenade' || cause === 'barrel' || cause === 'rpg';
    const points = explosion || head ? 150 : 100;
    this.score += points;
    const label = cause === 'grenade' ? 'Grenade kill' : cause === 'rpg' ? 'Rocket kill'
      : cause === 'barrel' ? 'Explosion kill' : head ? 'Headshot' : 'Enemy down';
    this.hud.killFeed(label, points);
    // Fallen soldiers leave some ammunition behind.
    this.weapon.addAmmoPack(head ? 1.5 : 1);
  }

  onWaveStart(n) {
    this.stats.wave = n;
    if (this.explosions && n > 1) this.explosions.restoreBarrels();
    if (this.hud && this.hud.banner && n > 1) {
      this.hud.banner(`Wave ${n}`, 'Enemy reinforcements incoming');
      this.audio.alert();
    }
  }

  onWaveCleared(n, delay) {
    const bonus = 250 * n;
    this.score += bonus;
    if (this.hud.banner) this.hud.banner(`Wave ${n} cleared`, `+${bonus} bonus · next wave in ${delay}s`);
    this.weapon.addAmmoPack(3);
    this.grenades.add(1);
  }

  onPlayerDeath() {
    this.state = 'dead';
    this.deathTimer = 0;
    this.audio.setMuffled(true);
  }

  restart() {
    this._resetStats();
    this.time = 0;
    this.player.reset();
    this.weapon.reset();
    this.grenades.reset();
    this.rockets.reset();
    this.tracers.reset();
    this.enemies.reset();
    this.stats.wave = 1;
    if (this.particles) this.particles.reset();
    if (this.explosions) this.explosions.reset();
    if (this.hud.reset) this.hud.reset();
    this.audio.setMuffled(false);
  }

  // ------------------------------------------------------------ state flow

  /**
   * Switch to another map. Every system holds on to the current level (colliders,
   * nav grid, effects), so the page is reloaded with the new map instead of
   * rebuilding it in place. The start screen comes back with that map behind it.
   */
  selectMap(id) {
    try { localStorage.setItem(MAP_PREF_KEY, id); } catch { /* storage blocked */ }
    const url = new URL(location.href);
    url.searchParams.set('map', id);
    location.assign(url);
  }

  /** Back to the start screen (and its map selection) by reloading the current map. */
  toMainMenu() {
    this.selectMap(this.map.id);
  }

  /** Dev helper: start playing without pointer lock (used for automated checks). */
  debugStart() {
    this.input.locked = true;
    this._onLockChange(true);
  }

  /**
   * Dev helper: run `n` frames by hand with a fixed time step. A browser tab that
   * is not visible does not tick requestAnimationFrame, so automated checks drive
   * the game through this instead.
   */
  debugStep(n = 1, dt = 1 / 60, render = true) {
    for (let i = 0; i < n; i++) this.frame(dt, render || i === n - 1);
  }

  /** Called by the overlays when the player clicks to start, resume or restart. */
  requestPlay() {
    this.audio.init();
    this.input.requestLock();
  }

  _onLockChange(locked) {
    if (locked) {
      if (this.state === 'dead') this.restart();
      this.state = 'playing';
      this.screens.hide();
      this.hud.setVisible(true);
      this.pipeline.weaponPass.enabled = true;
    } else if (this.state === 'playing') {
      this.state = 'paused';
      this.screens.show('pause');
    }
  }

  _resize() {
    const { width, height } = viewportSize();
    this.camera.aspect = this.weaponCamera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.weaponCamera.updateProjectionMatrix();
    this.pipeline.setSize(width, height);
  }

  /** One frame: update the simulation, then draw it. */
  frame(rawDt, render = true) {
    const dt = Math.min(rawDt, MAX_DT);
    const cpuStart = performance.now();

    if (this.input.pressed('F4')) {
      const label = this.quality.cycle();
      if (this.hud.banner) this.hud.banner(`Graphics: ${label}`);
    }

    if (this.state === 'playing' || this.state === 'dead') {
      this.time += dt;
      if (this.state === 'playing') this.stats.time += dt;
      this.player.update(dt);
      this.weapon.update(dt);
      this.grenades.update(dt);
      this.rockets.update(dt);
      this.enemies.update(dt);
      this.explosions.update(dt);
      this.tracers.update(dt);
      this.particles.update(dt);
      this.audio.setListener(this.player.position.x, this.player.position.z, this.player.yaw);
      this.hud.update(dt, rawDt);

      if (this.state === 'dead') {
        this.deathTimer += dt;
        if (this.deathTimer >= DEATH_SCREEN_DELAY && this.screens.kind !== 'death') {
          this.hud.setVisible(false);
          this.pipeline.weaponPass.enabled = false;
          this.screens.show('death', { score: this.score, ...this.stats });
          this.input.exitLock();
        }
      }
    }
    this.level.update(dt, this.time, this.camera);
    this.input.endFrame();
    if (render) {
      this.quality.beginGpu();
      this.pipeline.render(dt);
      this.quality.endGpu();
    }
    if (this.state === 'playing') this.quality.update(dt, performance.now() - cpuStart, rawDt * 1000);
  }

  _loop(now) {
    requestAnimationFrame(this._loop);
    const rawDt = (now - this._last) / 1000;
    this._last = now;
    this.frame(rawDt);
  }
}

const game = new Game();
if (import.meta.env.DEV) window.__game = game;
