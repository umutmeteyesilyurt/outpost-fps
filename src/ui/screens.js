// Full-screen overlays: start (with map selection), pause and death.

const KEYS = `
  <b>W A S D</b><span>Move</span>
  <b>Mouse</b><span>Look</span>
  <b>Left click</b><span>Fire</span>
  <b>Right click</b><span>Aim down sights</span>
  <b>R</b><span>Reload</span>
  <b>1 – 6</b><span>Switch weapon</span>
  <b>G</b><span>Grenade</span>
  <b>Shift</b><span>Sprint</span>
  <b>Space</b><span>Jump</span>
  <b>C</b><span>Crouch (slide while sprinting)</span>
  <b>Q</b><span>Roll</span>
  <b>Esc</b><span>Pause</span>
  <b>F3</b><span>FPS counter</span>
  <b>F4</b><span>Graphics quality</span>`;

const MENU_BUTTON = '<button class="menu-link" data-action="menu">Main menu</button>';

export class Screens {
  constructor(game) {
    this.game = game;
    this.root = document.createElement('div');
    this.root.className = 'overlay';
    document.getElementById('ui').appendChild(this.root);
    this.root.addEventListener('click', (e) => this._onClick(e));
    this.show('start');
  }

  _onClick(e) {
    const card = e.target.closest('[data-map]');
    if (card) {
      // Picking a map only selects it; deploying is a separate click.
      if (card.dataset.map !== this.game.map.id) {
        card.classList.add('loading');
        this.root.querySelector('.cta').textContent = 'Loading map…';
        this.game.selectMap(card.dataset.map);
      }
      return;
    }
    if (e.target.closest('[data-action="menu"]')) {
      this.game.toMainMenu();
      return;
    }
    this.game.requestPlay();
  }

  _mapCards() {
    const current = this.game.map.id;
    return this.game.maps.map((m) => `
      <button class="map-card${m.id === current ? ' selected' : ''}" data-map="${m.id}">
        <b>${m.name}</b>
        <span>${m.description}</span>
        <i>${m.id === current ? 'Selected' : 'Click to load'}</i>
      </button>`).join('');
  }

  show(kind, stats = null) {
    this.kind = kind;
    this.root.classList.remove('hidden', 'death');
    const mapName = this.game.map.name;
    if (kind === 'death') {
      const s = stats;
      const acc = s.shots ? Math.round((s.hits / s.shots) * 100) : 0;
      const mins = Math.floor(s.time / 60), secs = Math.floor(s.time % 60).toString().padStart(2, '0');
      this.root.classList.add('death');
      this.root.innerHTML = `
        <h2>You were killed in action</h2>
        <h1>KIA</h1>
        <div class="stats">
          <span>Map</span><b>${mapName}</b>
          <span>Score</span><b>${s.score}</b>
          <span>Wave reached</span><b>${s.wave}</b>
          <span>Kills</span><b>${s.kills}</b>
          <span>Headshots</span><b>${s.headshots}</b>
          <span>Accuracy</span><b>${acc}%</b>
          <span>Time survived</span><b>${mins}:${secs}</b>
        </div>
        <div class="cta">Click to redeploy</div>
        ${MENU_BUTTON}`;
      return;
    }
    if (kind === 'start') {
      this.root.innerHTML = `
        <h2>${mapName}</h2>
        <h1>Outpost</h1>
        <div class="maps" role="group" aria-label="Select a map">
          <div class="label">Select a map</div>
          <div class="map-list">${this._mapCards()}</div>
        </div>
        <div class="cta">Click to deploy</div>
        <div class="keys">${KEYS}</div>`;
    } else if (kind === 'pause') {
      this.root.innerHTML = `
        <h2>${mapName}</h2>
        <h1>Paused</h1>
        <div class="cta">Click to resume</div>
        ${MENU_BUTTON}
        <div class="keys">${KEYS}</div>`;
    }
  }

  hide() {
    this.kind = null;
    this.root.classList.add('hidden');
  }
}
