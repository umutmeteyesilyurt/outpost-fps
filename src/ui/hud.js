// In-game HUD (DOM overlay): crosshair, hit marker, sniper scope, weapon slots,
// ammo, grenades, health, score, compass, kill feed, banners, damage and
// grenade warnings, and an FPS counter.

import { Compass } from './compass.js';

const el = (tag, cls, parent, html = '') => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.innerHTML = html;
  parent.appendChild(e);
  return e;
};

const RAD2DEG = 180 / Math.PI;
const GRENADE_WARN_RANGE = 14;

export class Hud {
  constructor(game) {
    this.game = game;
    const root = (this.root = el('div', 'hud', document.getElementById('ui')));

    // Damage feedback sits underneath everything else.
    this.vignette = el('div', 'vignette', root);
    this.flashEl = el('div', 'flash', root);
    this.dirs = [];
    for (let i = 0; i < 4; i++) this.dirs.push({ el: el('div', 'dmg-dir', root), t: 0, bearing: 0 });
    this.nextDir = 0;
    this.flashT = 0;

    // Sniper scope: everything outside the lens is blacked out.
    this.scope = el('div', 'scope', root, '<div class="lens"></div><i class="h"></i><i class="v"></i>');

    this.crosshair = el('div', 'crosshair', root, '<i class="l"></i><i class="r"></i><i class="u"></i><i class="d"></i><i class="c"></i>');
    [this.chL, this.chR, this.chU, this.chD] = this.crosshair.querySelectorAll('i');
    this.hit = el('div', 'hitmarker', root);
    this.hitT = 0;

    // Arrows pointing at live grenades close to the player.
    this.nadeDirs = [];
    this._nadeOn = [false, false, false];
    for (let i = 0; i < 3; i++) this.nadeDirs.push(el('div', 'nade-dir', root, '<span></span>'));

    this.compass = new Compass(root);

    this.ammo = el('div', 'panel ammo', root,
      '<div class="state"></div><span class="count">30</span><span class="reserve">/ 150</span><div class="label"></div>');
    this.ammoCount = this.ammo.querySelector('.count');
    this.ammoReserve = this.ammo.querySelector('.reserve');
    this.ammoState = this.ammo.querySelector('.state');
    this.ammoLabel = this.ammo.querySelector('.label');

    this.slotBar = el('div', 'slots', root);
    this.slotEls = game.weapon.slots.map((s, i) =>
      el('div', 'slot', this.slotBar, `<b>${i + 1}</b><span>${s.def.short}</span><i></i>`));
    this.nades = el('div', 'slot nades', this.slotBar, '<b>G</b><span>Frag</span><i></i>');

    this.health = el('div', 'panel health', root,
      '<div class="row"><span class="label">Health</span><span class="value">100</span></div><div class="bar"><div class="fill"></div></div>');
    this.healthValue = this.health.querySelector('.value');
    this.healthFill = this.health.querySelector('.fill');

    this.scoreEl = el('div', 'panel score', root,
      '<div class="label">Score</div><div class="value">0</div><div class="sub"></div>');
    this.scoreValue = this.scoreEl.querySelector('.value');
    this.scoreSub = this.scoreEl.querySelector('.sub');

    this.feed = el('div', 'feed', root);
    this.bannerEl = el('div', 'banner', root, '<div class="title"></div><div class="sub"></div>');
    this.bannerT = 0;

    this.fps = el('div', 'fps', root);
    this.showFps = true;
    this._frames = 0;
    this._fpsTime = 0;
    this._last = {};
    this._shownScore = 0;
  }

  setVisible(v) {
    this.root.classList.toggle('hidden', !v);
  }

  reset() {
    this.flashT = 0;
    this.hitT = 0;
    this.bannerT = 0;
    this._shownScore = 0;
    for (const d of this.dirs) d.t = 0;
    this.feed.innerHTML = '';
    this.bannerEl.classList.remove('show');
    this._last = {};
  }

  _set(key, value, apply) {
    if (this._last[key] === value) return;
    this._last[key] = value;
    apply(value);
  }

  // ------------------------------------------------------------- events

  hitMarker(kill, head = false) {
    this.hit.classList.toggle('kill', kill);
    this.hit.classList.toggle('head', head && !kill);
    this.hitT = kill ? 0.4 : 0.2;
  }

  killFeed(text, points) {
    const row = el('div', '', this.feed, points === undefined ? text : `${text} <b>+${points}</b>`);
    setTimeout(() => row.remove(), 2700);
    while (this.feed.children.length > 5) this.feed.firstChild.remove();
  }

  banner(title, sub = '') {
    this.bannerEl.querySelector('.title').textContent = title;
    this.bannerEl.querySelector('.sub').textContent = sub;
    this.bannerEl.classList.add('show');
    this.bannerT = 3.2;
  }

  /** Called by the player when hurt; `from` is the world position of the source. */
  onDamage(amount, from) {
    this.flashT = Math.min(0.6, this.flashT + 0.12 + amount * 0.012);
    if (from) {
      const p = this.game.player.position;
      const d = this.dirs[this.nextDir];
      this.nextDir = (this.nextDir + 1) % this.dirs.length;
      d.bearing = Math.atan2(from.x - p.x, -(from.z - p.z)) * RAD2DEG;
      d.t = 1.3;
    }
  }

  // ------------------------------------------------------------- update

  update(dt, rawDt) {
    const { weapon, player, input, camera, renderer, enemies, grenades } = this.game;
    const heading = -player.yaw * RAD2DEG;

    // Crosshair gap follows the real bullet spread.
    const pxPerRad = (window.innerHeight / 2) / Math.tan((camera.fov * Math.PI) / 360);
    const gap = Math.round(4 + weapon.crosshairSpread * pxPerRad);
    this._set('gap', gap, (g) => {
      this.chL.style.left = `${-g - 9}px`;
      this.chR.style.left = `${g}px`;
      this.chU.style.top = `${-g - 9}px`;
      this.chD.style.top = `${g}px`;
    });
    const hide = weapon.adsT > 0.5 || weapon.reloading || !player.alive || weapon.sprintT > 0.6 ||
      weapon.switching || grenades.busy;
    this._set('chOpacity', hide ? 0 : 1, (o) => { this.crosshair.style.opacity = o; });
    this._set('scope', weapon.scopeT.toFixed(2), (o) => { this.scope.style.opacity = o; });

    if (this.hitT > 0) this.hitT = Math.max(0, this.hitT - dt);
    this._set('hit', Math.min(1, this.hitT * 6).toFixed(2), (o) => { this.hit.style.opacity = o; });

    // Ammo
    this._set('weapon', weapon.def.id, () => { this.ammoLabel.textContent = weapon.def.label; });
    this._set('ammo', weapon.ammo, (a) => {
      this.ammoCount.textContent = a;
      const low = Math.max(1, Math.round(weapon.def.magSize * 0.27));
      this.ammo.classList.toggle('low', a > 0 && a <= low);
      this.ammo.classList.toggle('empty', a === 0);
    });
    this._set('reserve', weapon.reserve, (r) => { this.ammoReserve.textContent = `/ ${r}`; });
    const state = weapon.reloading ? 'RELOADING' : weapon.ammo === 0 ? (weapon.reserve > 0 ? 'PRESS R' : 'NO AMMO') : '';
    this._set('state', state, (s) => { this.ammoState.textContent = s; });

    // Weapon slots and grenades
    const active = weapon.nextIndex >= 0 ? weapon.nextIndex : weapon.index;
    weapon.slots.forEach((s, i) => {
      this._set(`slot${i}`, `${s.ammo + s.reserve}|${i === active}`, () => {
        const e = this.slotEls[i];
        e.lastChild.textContent = s.ammo + s.reserve;
        e.classList.toggle('active', i === active);
        e.classList.toggle('dry', s.ammo + s.reserve === 0);
      });
    });
    this._set('nades', `${grenades.count}|${grenades.aiming}`, () => {
      this.nades.lastChild.textContent = grenades.count;
      this.nades.classList.toggle('dry', grenades.count === 0);
      this.nades.classList.toggle('active', grenades.aiming);
    });

    // Health
    const hp = Math.ceil(player.health);
    this._set('hp', hp, (h) => {
      this.healthValue.textContent = h;
      this.healthFill.style.width = `${h}%`;
      this.health.classList.toggle('low', h <= 30);
    });

    // Score counts up smoothly
    this._shownScore += (this.game.score - this._shownScore) * Math.min(1, dt * 10);
    if (Math.abs(this.game.score - this._shownScore) < 1) this._shownScore = this.game.score;
    this._set('score', Math.round(this._shownScore), (s) => { this.scoreValue.textContent = s.toLocaleString('en-US'); });
    this._set('wave', `${enemies.wave}|${enemies.remaining}`, () => {
      this.scoreSub.textContent = `Wave ${enemies.wave} · ${enemies.remaining} hostile${enemies.remaining === 1 ? '' : 's'}`;
    });

    // Compass with markers where enemies fired recently
    const markers = [];
    const now = this.game.time;
    for (const e of enemies.enemies) {
      if (!e.alive || e.firedAt === undefined) continue;
      const age = now - e.firedAt;
      if (age > 2.5) continue;
      markers.push({
        bearing: Math.atan2(e.position.x - player.position.x, -(e.position.z - player.position.z)) * RAD2DEG,
        alpha: 1 - age / 2.5,
      });
    }
    this.compass.draw(heading, markers);

    // Damage feedback
    this.flashT = Math.max(0, this.flashT - dt * 1.6);
    this._set('flash', this.flashT.toFixed(2), (f) => { this.flashEl.style.opacity = f; });
    const missing = 1 - player.health / player.maxHealth;
    const pulse = player.health < 30 && player.alive ? 0.12 * (1 + Math.sin(now * 6)) : 0;
    this._set('vig', (Math.max(0, missing - 0.25) * 1.15 + pulse).toFixed(2), (v) => { this.vignette.style.opacity = v; });
    for (const d of this.dirs) {
      if (d.t <= 0 && d._shown === 0) continue;
      d.t = Math.max(0, d.t - dt);
      const op = Math.min(1, d.t / 0.6);
      d._shown = op;
      d.el.style.opacity = op.toFixed(2);
      if (op > 0) d.el.style.transform = `rotate(${(d.bearing - heading).toFixed(1)}deg)`;
    }

    // Grenade warnings: the closer it is, the stronger the arrow
    let used = 0;
    for (const g of grenades.live) {
      if (!g.active || used >= this.nadeDirs.length || !player.alive) continue;
      const dx = g.pos.x - player.position.x, dz = g.pos.z - player.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist > GRENADE_WARN_RANGE) continue;
      const e = this.nadeDirs[used];
      this._nadeOn[used++] = true;
      const blink = g.fuse < 1 ? 0.55 + 0.45 * Math.sin(now * 30) : 1;
      e.style.opacity = (Math.min(1, 1.25 - dist / GRENADE_WARN_RANGE) * blink).toFixed(2);
      e.style.transform = `rotate(${(Math.atan2(dx, -dz) * RAD2DEG - heading).toFixed(1)}deg)`;
    }
    for (let i = used; i < this.nadeDirs.length; i++) {
      if (!this._nadeOn[i]) continue;
      this._nadeOn[i] = false;
      this.nadeDirs[i].style.opacity = 0;
    }

    // Banner
    if (this.bannerT > 0) {
      this.bannerT -= dt;
      if (this.bannerT <= 0) this.bannerEl.classList.remove('show');
    }

    // FPS counter
    if (input.pressed('F3')) {
      this.showFps = !this.showFps;
      this.fps.classList.toggle('hidden', !this.showFps);
    }
    this._frames++;
    this._fpsTime += rawDt;
    if (this._fpsTime >= 0.5) {
      this.fpsValue = this._frames / this._fpsTime;
      if (this.showFps) {
        const info = renderer.info.render;
        const q = this.game.quality ? `  ${this.game.quality.label}` : '';
        this.fps.textContent = `${Math.round(this.fpsValue)} FPS${q}\n${info.calls} draws  ${(info.triangles / 1000).toFixed(0)}k tris`;
      }
      this._frames = 0;
      this._fpsTime = 0;
    }
  }
}
