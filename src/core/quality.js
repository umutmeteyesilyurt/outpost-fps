// Adaptive quality. Measures the real cost of each frame (GPU time via a timer
// query when the browser supports it, plus the CPU time of the update) and steps
// render resolution, shadow-map size and bloom down when frames get too expensive,
// and back up when there is headroom. Measuring cost rather than frame rate means
// a browser that caps requestAnimationFrame (power saving, 30 Hz panes) does not
// trigger needless downgrades. F4 cycles Auto and the fixed presets.

// msaa 0 = FXAA instead. Ordered from most to least expensive.
const PRESETS = [
  { name: 'High', scale: 1.0, msaa: 4, shadow: 2048, bloom: true },
  { name: 'Medium', scale: 1.0, msaa: 0, shadow: 2048, bloom: true },
  { name: 'Low', scale: 0.8, msaa: 0, shadow: 1024, bloom: true },
  { name: 'Very low', scale: 0.65, msaa: 0, shadow: 1024, bloom: false },
];

const BUDGET_DOWN = 13.5; // ms per frame: above this for a while -> lower quality
const BUDGET_UP = 7; // ms per frame: below this for a while -> raise quality
const WINDOW_DOWN = 2; // seconds
const WINDOW_UP = 6;

export class Quality {
  constructor(game) {
    this.game = game;
    this.mode = 'auto'; // 'auto' or a preset index
    this.level = 0;
    this.samples = [];
    this.overT = 0;
    this.underT = 0;
    this.cooldown = 3; // let shaders compile and the scene settle first

    const gl = game.renderer.getContext();
    this.gl = gl;
    this.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    this.queries = [];
    this.active = null;
    this.gpuMs = 0;
    this.cpuMs = 0;
    this.apply(0);
  }

  get label() {
    const p = PRESETS[this.level].name;
    return this.mode === 'auto' ? `Auto · ${p}` : p;
  }

  apply(level) {
    this.level = level;
    const p = PRESETS[level];
    this.game.pipeline.setSamples(p.msaa);
    this.game.pipeline.setScale(p.scale);
    this.game.pipeline.bloom.enabled = p.bloom;
    this.game.level.sky.setShadowMapSize(p.shadow);
  }

  cycle() {
    if (this.mode === 'auto') this.mode = 0;
    else if (this.mode < PRESETS.length - 1) this.mode++;
    else this.mode = 'auto';
    if (this.mode !== 'auto') this.apply(this.mode);
    this.overT = this.underT = 0;
    this.cooldown = 2;
    this.samples.length = 0;
    return this.label;
  }

  // ---- GPU timing around the render call

  beginGpu() {
    if (!this.ext || this.active) return;
    const q = this.gl.createQuery();
    this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, q);
    this.active = q;
  }

  endGpu() {
    if (!this.active) return;
    this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
    this.queries.push(this.active);
    this.active = null;
  }

  _pollGpu() {
    const gl = this.gl;
    const disjoint = gl.getParameter(this.ext.GPU_DISJOINT_EXT);
    while (this.queries.length) {
      const q = this.queries[0];
      if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) break;
      const ns = gl.getQueryParameter(q, gl.QUERY_RESULT);
      gl.deleteQuery(q);
      this.queries.shift();
      if (!disjoint) this.gpuMs += (ns / 1e6 - this.gpuMs) * 0.1;
    }
    // Never let a backlog build up.
    while (this.queries.length > 8) gl.deleteQuery(this.queries.shift());
  }

  /**
   * cpuMs: time spent in update + render submission this frame.
   * frameMs: the requestAnimationFrame interval (fallback when there is no timer).
   */
  update(dt, cpuMs, frameMs) {
    this.cpuMs += (cpuMs - this.cpuMs) * 0.1;
    if (this.ext) this._pollGpu();
    if (this.mode !== 'auto') return;
    if (this.cooldown > 0) { this.cooldown -= dt; return; }

    // GPU and CPU work overlap only partly; their sum is a conservative frame cost.
    const cost = this.ext ? this.gpuMs + this.cpuMs : frameMs;
    const down = this.ext ? BUDGET_DOWN : 24;
    const up = this.ext ? BUDGET_UP : 15;

    if (cost > down) { this.overT += dt; this.underT = 0; }
    else if (cost < up) { this.underT += dt; this.overT = 0; }
    else { this.overT = Math.max(0, this.overT - dt); this.underT = 0; }

    if (this.overT > WINDOW_DOWN && this.level < PRESETS.length - 1) {
      this.apply(this.level + 1);
      this.overT = 0;
      this.cooldown = 1.5;
    } else if (this.underT > WINDOW_UP && this.level > 0) {
      this.apply(this.level - 1);
      this.underT = 0;
      this.cooldown = 3;
    }
  }
}
