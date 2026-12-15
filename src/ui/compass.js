// Compass bar at the top of the screen, drawn on a canvas. Shows heading ticks,
// cardinal labels, the numeric heading, and red markers where enemies just fired.

const SPAN = 130; // degrees visible across the bar
const LABELS = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
const FONT = "'Bahnschrift', 'DIN Alternate', 'Roboto Condensed', 'Segoe UI', sans-serif";

const wrap180 = (d) => ((((d + 180) % 360) + 360) % 360) - 180;

export class Compass {
  constructor(parent) {
    this.el = document.createElement('div');
    this.el.className = 'compass';
    this.canvas = document.createElement('canvas');
    this.el.appendChild(this.canvas);
    parent.appendChild(this.el);
    this.ctx = this.canvas.getContext('2d');
    this._lastKey = '';
  }

  _fit() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(this.el.clientWidth * dpr), h = Math.round(this.el.clientHeight * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
      this._lastKey = '';
    }
    return dpr;
  }

  /** heading: degrees clockwise from north. markers: [{ bearing, alpha }] */
  draw(heading, markers) {
    const dpr = this._fit();
    const key = `${heading.toFixed(1)}|${markers.map((m) => `${m.bearing.toFixed(0)}:${m.alpha.toFixed(1)}`).join(',')}`;
    if (key === this._lastKey) return;
    this._lastKey = key;

    const { ctx, canvas } = this;
    const W = canvas.width, H = canvas.height;
    const pxPerDeg = W / SPAN;
    const cx = W / 2;
    ctx.clearRect(0, 0, W, H);

    // Background strip that fades out at both ends.
    const bg = ctx.createLinearGradient(0, 0, W, 0);
    bg.addColorStop(0, 'rgba(10,14,12,0)');
    bg.addColorStop(0.18, 'rgba(10,14,12,0.45)');
    bg.addColorStop(0.82, 'rgba(10,14,12,0.45)');
    bg.addColorStop(1, 'rgba(10,14,12,0)');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H * 0.62);

    const baseY = H * 0.62;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    const start = Math.floor((heading - SPAN / 2) / 5) * 5;
    for (let d = start; d <= heading + SPAN / 2; d += 5) {
      const x = cx + wrap180(d - heading) * pxPerDeg;
      const deg = ((d % 360) + 360) % 360;
      const edge = 1 - Math.min(1, Math.abs(x - cx) / (W / 2)) ** 3; // fade near the ends
      const label = LABELS[deg];
      ctx.globalAlpha = edge;
      ctx.fillStyle = 'rgba(232,239,230,0.9)';
      if (label) {
        const cardinal = label.length === 1;
        ctx.fillRect(x - dpr, baseY - 9 * dpr, 2 * dpr, 9 * dpr);
        ctx.font = `${cardinal ? 600 : 500} ${(cardinal ? 15 : 12) * dpr}px ${FONT}`;
        ctx.fillStyle = deg === 0 ? '#ffc94a' : 'rgba(232,239,230,0.95)';
        ctx.fillText(label, x, baseY - 12 * dpr);
      } else if (deg % 15 === 0) {
        ctx.fillRect(x - dpr * 0.75, baseY - 7 * dpr, 1.5 * dpr, 7 * dpr);
        ctx.font = `500 ${9.5 * dpr}px ${FONT}`;
        ctx.fillStyle = 'rgba(232,239,230,0.55)';
        ctx.fillText(String(deg), x, baseY - 11 * dpr);
      } else {
        ctx.fillRect(x - dpr * 0.5, baseY - 4 * dpr, dpr, 4 * dpr);
      }
    }
    ctx.globalAlpha = 1;

    // Enemy fire markers
    for (const m of markers) {
      const off = wrap180(m.bearing - heading);
      const clamped = Math.max(-SPAN / 2 + 3, Math.min(SPAN / 2 - 3, off));
      const x = cx + clamped * pxPerDeg;
      const s = 5 * dpr;
      ctx.globalAlpha = m.alpha * (clamped !== off ? 0.6 : 1);
      ctx.fillStyle = '#ff4a3d';
      ctx.beginPath();
      ctx.moveTo(x, baseY - 26 * dpr - s);
      ctx.lineTo(x + s, baseY - 26 * dpr);
      ctx.lineTo(x, baseY - 26 * dpr + s);
      ctx.lineTo(x - s, baseY - 26 * dpr);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Centre pointer + numeric heading
    ctx.fillStyle = '#ffc94a';
    ctx.beginPath();
    ctx.moveTo(cx, baseY + 2 * dpr);
    ctx.lineTo(cx + 5 * dpr, baseY + 8 * dpr);
    ctx.lineTo(cx - 5 * dpr, baseY + 8 * dpr);
    ctx.closePath();
    ctx.fill();
    ctx.font = `600 ${11 * dpr}px ${FONT}`;
    ctx.textBaseline = 'top';
    ctx.fillStyle = 'rgba(232,239,230,0.9)';
    ctx.fillText(String(Math.round(((heading % 360) + 360) % 360)).padStart(3, '0'), cx, baseY + 9 * dpr);
  }
}
