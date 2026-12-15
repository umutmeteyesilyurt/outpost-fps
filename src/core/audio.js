// All sound is synthesized with the Web Audio API: no audio files.
// Sounds with a world position are attenuated, low-passed, panned and delayed
// (speed of sound) relative to the listener.

const SPEED_OF_SOUND = 340;

// Gunshot voices: a filtered noise burst (body), a low thump and a high crack.
// `carry` scales how slowly the sound fades with distance, `tail` is the reverb send.
const SHOTS = {
  rifle: { vol: 0.85, carry: 1, body: 5200, bodyEnd: 500, dur: 0.2, thump: 190, thumpEnd: 48, thumpDur: 0.13, crack: 0.7, tail: 0.3, action: true },
  pistol: { vol: 0.7, carry: 0.8, body: 6800, bodyEnd: 1000, dur: 0.11, thump: 270, thumpEnd: 90, thumpDur: 0.07, crack: 0.85, tail: 0.2, action: true },
  shotgun: { vol: 1.0, carry: 1.15, body: 3000, bodyEnd: 200, dur: 0.4, thump: 125, thumpEnd: 34, thumpDur: 0.26, crack: 0.55, tail: 0.5, boom: 0.7 },
  sniper: { vol: 1.05, carry: 1.5, body: 4300, bodyEnd: 240, dur: 0.6, thump: 150, thumpEnd: 30, thumpDur: 0.32, crack: 1.0, tail: 0.75, boom: 0.5 },
  // Heavier, lower and rougher than the 5.56 rifle.
  ak47: { vol: 0.95, carry: 1.2, body: 3900, bodyEnd: 330, dur: 0.27, thump: 150, thumpEnd: 38, thumpDur: 0.17, crack: 0.8, tail: 0.42, boom: 0.28, action: true },
  lmg: { vol: 0.9, carry: 1.2, body: 3700, bodyEnd: 360, dur: 0.24, thump: 150, thumpEnd: 42, thumpDur: 0.16, crack: 0.6, tail: 0.4 },
};

export class AudioSystem {
  constructor() {
    this.ctx = null;
    this.listener = { x: 0, z: 0, yaw: 0 };
    this._lastStep = 0;
  }

  /** Must be called from a user gesture (click / key press). */
  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());

    this.master = ctx.createGain();
    this.master.gain.value = 0.8;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.knee.value = 12;
    comp.ratio.value = 5;
    comp.attack.value = 0.002;
    comp.release.value = 0.2;
    this.master.connect(comp);
    comp.connect(ctx.destination);

    // Shared white-noise buffer.
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

    // Outdoor "slap-back" reverb from a generated impulse response.
    const irLen = Math.floor(ctx.sampleRate * 2.4);
    const ir = ctx.createBuffer(2, irLen, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < irLen; i++) {
        const t = i / irLen;
        lp += (Math.random() * 2 - 1 - lp) * (0.5 - 0.42 * t); // gets duller over time
        d[i] = lp * Math.pow(1 - t, 3.2);
      }
    }
    const conv = ctx.createConvolver();
    conv.buffer = ir;
    this.reverbIn = ctx.createGain();
    const wet = ctx.createGain();
    wet.gain.value = 0.55;
    this.reverbIn.connect(conv);
    conv.connect(wet);
    wet.connect(this.master);

    this._startWind();
  }

  get ready() { return !!this.ctx && this.ctx.state === 'running'; }

  setListener(x, z, yaw) {
    this.listener.x = x;
    this.listener.z = z;
    this.listener.yaw = yaw;
  }

  setMuffled(on) {
    if (!this.ctx) return;
    this.master.gain.setTargetAtTime(on ? 0.35 : 0.8, this.ctx.currentTime, 0.2);
  }

  // ---------------------------------------------------------------- helpers

  _spatial(pos) {
    if (!pos) return { dist: 0, pan: 0 };
    const L = this.listener;
    const dx = pos.x - L.x, dz = pos.z - L.z;
    const dist = Math.hypot(dx, dz);
    const rx = Math.cos(L.yaw), rz = -Math.sin(L.yaw);
    const pan = ((dx * rx + dz * rz) / Math.max(dist, 1)) * 0.85;
    return { dist, pan };
  }

  /** Output bus for one sound: gain -> (lowpass) -> pan -> master, plus a reverb send. */
  _bus({ volume = 1, pan = 0, reverb = 0, cutoff = 0 } = {}) {
    const ctx = this.ctx;
    const g = ctx.createGain();
    g.gain.value = volume;
    let tail = g;
    if (cutoff > 0) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = cutoff;
      tail.connect(lp);
      tail = lp;
    }
    if (ctx.createStereoPanner && pan !== 0) {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      tail.connect(p);
      tail = p;
    }
    tail.connect(this.master);
    if (reverb > 0) {
      const s = ctx.createGain();
      s.gain.value = reverb;
      tail.connect(s);
      s.connect(this.reverbIn);
    }
    return g;
  }

  _noise(dest, { t0, dur, peak = 1, attack = 0.002, type = 'lowpass', freq = 2000, freqEnd = 0, q = 0.7 }) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(freq, t0);
    if (freqEnd > 0) f.frequency.exponentialRampToValueAtTime(freqEnd, t0 + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f); f.connect(g); g.connect(dest);
    src.start(t0, Math.random() * 1.5);
    src.stop(t0 + dur + 0.05);
  }

  _tone(dest, { t0, dur, peak = 1, attack = 0.002, type = 'sine', freq = 440, freqEnd = 0 }) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    if (freqEnd > 0) o.frequency.exponentialRampToValueAtTime(freqEnd, t0 + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(dest);
    o.start(t0);
    o.stop(t0 + dur + 0.05);
  }

  _startWind() {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const lp = ctx.createBiquadFilter();
    lp.type = 'bandpass';
    lp.frequency.value = 320;
    lp.Q.value = 0.4;
    const g = ctx.createGain();
    g.gain.value = 0.05;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.11;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.025;
    lfo.connect(lfoGain); lfoGain.connect(g.gain);
    const lfo2 = ctx.createOscillator();
    lfo2.frequency.value = 0.07;
    const lfo2Gain = ctx.createGain();
    lfo2Gain.gain.value = 120;
    lfo2.connect(lfo2Gain); lfo2Gain.connect(lp.frequency);
    src.connect(lp); lp.connect(g); g.connect(this.master);
    src.start(); lfo.start(); lfo2.start();
  }

  // ----------------------------------------------------------------- sounds

  /**
   * Gunshot. With no position it is the player's own weapon.
   * kind: 'rifle' | 'pistol' | 'shotgun' | 'sniper' | 'ak47' | 'lmg' | 'rpg'
   */
  shot(pos = null, kind = 'rifle') {
    if (!this.ready) return;
    if (kind === 'rpg') return this.rocketLaunch(pos);
    const s = SHOTS[kind] || SHOTS.rifle;
    const { dist, pan } = this._spatial(pos);
    const own = !pos;
    const t0 = this.ctx.currentTime + dist / SPEED_OF_SOUND;
    // Louder weapons also carry further.
    const volume = own ? s.vol : (s.vol * 0.94) / (1 + Math.pow(dist / (16 * s.carry), 1.25));
    const bus = this._bus({
      volume, pan,
      reverb: own ? s.tail : s.tail + 0.2,
      cutoff: own ? 0 : 11000 / (1 + dist / 22),
    });
    const pitch = 0.94 + Math.random() * 0.12;
    this._noise(bus, { t0, dur: s.dur, peak: 1.0, freq: s.body * pitch, freqEnd: s.bodyEnd, q: 0.5 });
    this._noise(bus, { t0, dur: 0.035, peak: s.crack, type: 'highpass', freq: 3200 });
    this._tone(bus, { t0, dur: s.thumpDur, peak: 0.95, type: 'triangle', freq: s.thump * pitch, freqEnd: s.thumpEnd });
    if (s.boom) this._tone(bus, { t0, dur: s.dur * 1.4, peak: s.boom, freq: 78 * pitch, freqEnd: 30 });
    if (own && s.action) this._tone(bus, { t0: t0 + 0.02, dur: 0.05, peak: 0.12, type: 'square', freq: 2300, freqEnd: 1500 });
  }

  /** RPG: a hollow launch thump, then the motor roaring away with a crackle. */
  rocketLaunch(pos = null) {
    if (!this.ready) return;
    const { dist, pan } = this._spatial(pos);
    const own = !pos;
    const t0 = this.ctx.currentTime + dist / SPEED_OF_SOUND;
    const bus = this._bus({
      volume: own ? 1 : 1 / (1 + Math.pow(dist / 24, 1.25)),
      pan, reverb: 0.6, cutoff: own ? 0 : 11000 / (1 + dist / 22),
    });
    this._tone(bus, { t0, dur: 0.4, peak: 1, attack: 0.003, freq: 95, freqEnd: 32 });
    this._noise(bus, { t0, dur: 0.28, peak: 0.9, freq: 2600, freqEnd: 260, q: 0.5 });
    this._noise(bus, { t0, dur: 0.04, peak: 0.5, type: 'highpass', freq: 2500 });
    // Motor: a rising, then receding hiss.
    this._noise(bus, { t0: t0 + 0.02, dur: 1.2, peak: 0.55, attack: 0.08, type: 'bandpass', freq: 700, freqEnd: 2600, q: 0.9 });
    this._noise(bus, { t0: t0 + 0.05, dur: 0.9, peak: 0.35, attack: 0.05, freq: 900, freqEnd: 200, q: 0.6 });
    for (let i = 0; i < 6; i++) {
      this._noise(bus, {
        t0: t0 + 0.08 + Math.random() * 0.55, dur: 0.02 + Math.random() * 0.03, peak: 0.18,
        type: 'highpass', freq: 3000 + Math.random() * 2000,
      });
    }
  }

  /** Picking up supplies. */
  pickup() {
    if (!this.ready) return;
    const t0 = this.ctx.currentTime;
    const bus = this._bus({ volume: 0.45, reverb: 0.08 });
    this._click(bus, t0, 1200, 0.7, 0.05);
    this._noise(bus, { t0: t0 + 0.05, dur: 0.14, peak: 0.25, type: 'bandpass', freq: 800, freqEnd: 1800, q: 1.2 });
    this._click(bus, t0 + 0.2, 1700, 0.8, 0.04);
    this._tone(bus, { t0: t0 + 0.2, dur: 0.08, peak: 0.35, freq: 170, freqEnd: 90 });
  }

  dryFire() {
    if (!this.ready) return;
    const t0 = this.ctx.currentTime;
    const bus = this._bus({ volume: 0.5 });
    this._noise(bus, { t0, dur: 0.03, peak: 0.6, type: 'bandpass', freq: 2600, q: 3 });
    this._tone(bus, { t0, dur: 0.03, peak: 0.2, type: 'square', freq: 1400 });
  }

  _click(bus, t0, freq, peak = 0.6, dur = 0.04) {
    this._noise(bus, { t0, dur, peak, type: 'bandpass', freq, q: 2.5 });
    this._tone(bus, { t0, dur: dur * 0.8, peak: peak * 0.25, type: 'square', freq: freq * 0.6 });
  }

  magOut() {
    if (!this.ready) return;
    const t0 = this.ctx.currentTime;
    const bus = this._bus({ volume: 0.55, reverb: 0.05 });
    this._click(bus, t0, 1900, 0.6);
    this._noise(bus, { t0: t0 + 0.04, dur: 0.16, peak: 0.25, type: 'bandpass', freq: 900, freqEnd: 2400, q: 1.5 });
  }

  magIn() {
    if (!this.ready) return;
    const t0 = this.ctx.currentTime;
    const bus = this._bus({ volume: 0.6, reverb: 0.05 });
    this._noise(bus, { t0, dur: 0.1, peak: 0.2, type: 'bandpass', freq: 2200, freqEnd: 900, q: 1.5 });
    this._click(bus, t0 + 0.1, 1300, 0.8, 0.05);
    this._tone(bus, { t0: t0 + 0.1, dur: 0.07, peak: 0.5, freq: 150, freqEnd: 70 });
  }

  bolt() {
    if (!this.ready) return;
    const t0 = this.ctx.currentTime;
    const bus = this._bus({ volume: 0.6, reverb: 0.06 });
    this._click(bus, t0, 2400, 0.7, 0.035);
    this._noise(bus, { t0: t0 + 0.03, dur: 0.07, peak: 0.2, type: 'bandpass', freq: 1500, q: 1 });
    this._click(bus, t0 + 0.11, 3000, 0.9, 0.04);
    this._tone(bus, { t0: t0 + 0.11, dur: 0.05, peak: 0.3, freq: 220, freqEnd: 110 });
  }

  /** Shotgun fore-end: back, then forward. */
  pump() {
    if (!this.ready) return;
    const t0 = this.ctx.currentTime;
    const bus = this._bus({ volume: 0.7, reverb: 0.08 });
    this._click(bus, t0, 950, 0.9, 0.06);
    this._noise(bus, { t0, dur: 0.12, peak: 0.25, type: 'bandpass', freq: 1700, freqEnd: 800, q: 1.2 });
    this._click(bus, t0 + 0.21, 1250, 1.0, 0.05);
    this._tone(bus, { t0: t0 + 0.21, dur: 0.06, peak: 0.4, freq: 180, freqEnd: 90 });
  }

  /** One shell pushed into the tube. */
  shell() {
    if (!this.ready) return;
    const t0 = this.ctx.currentTime;
    const bus = this._bus({ volume: 0.5, reverb: 0.05 });
    this._noise(bus, { t0, dur: 0.07, peak: 0.25, type: 'bandpass', freq: 2400, freqEnd: 1200, q: 1.5 });
    this._click(bus, t0 + 0.06, 1500 + Math.random() * 300, 0.7, 0.035);
    this._tone(bus, { t0: t0 + 0.06, dur: 0.05, peak: 0.25, freq: 210, freqEnd: 120 });
  }

  /** Bolt action: lift, pull back, push forward, lock down. */
  boltAction() {
    if (!this.ready) return;
    const t0 = this.ctx.currentTime;
    const bus = this._bus({ volume: 0.65, reverb: 0.07 });
    this._click(bus, t0, 2100, 0.6, 0.03);
    this._noise(bus, { t0: t0 + 0.12, dur: 0.14, peak: 0.22, type: 'bandpass', freq: 1300, freqEnd: 2200, q: 1.2 });
    this._click(bus, t0 + 0.26, 1500, 0.8, 0.04);
    this._noise(bus, { t0: t0 + 0.42, dur: 0.12, peak: 0.22, type: 'bandpass', freq: 2200, freqEnd: 1300, q: 1.2 });
    this._click(bus, t0 + 0.56, 1700, 0.9, 0.04);
    this._click(bus, t0 + 0.7, 2600, 0.7, 0.03);
    this._tone(bus, { t0: t0 + 0.7, dur: 0.05, peak: 0.3, freq: 200, freqEnd: 100 });
  }

  /** Cloth and sling rustle when changing weapons. */
  switchWeapon() {
    if (!this.ready) return;
    const t0 = this.ctx.currentTime;
    const bus = this._bus({ volume: 0.35 });
    this._noise(bus, { t0, dur: 0.16, peak: 0.5, attack: 0.03, type: 'bandpass', freq: 900, freqEnd: 2600, q: 0.8 });
    this._click(bus, t0 + 0.2, 1800, 0.5, 0.03);
  }

  pinPull() {
    if (!this.ready) return;
    const t0 = this.ctx.currentTime;
    const bus = this._bus({ volume: 0.4 });
    this._click(bus, t0, 3200, 0.7, 0.025);
    this._tone(bus, { t0: t0 + 0.03, dur: 0.12, peak: 0.25, freq: 4200, freqEnd: 3600 });
  }

  /** The swish of a thrown grenade; positional for enemy throws. */
  throwWhoosh(pos = null) {
    if (!this.ready) return;
    const { dist, pan } = this._spatial(pos);
    if (dist > 40) return;
    const t0 = this.ctx.currentTime + dist / SPEED_OF_SOUND;
    const bus = this._bus({ volume: 0.4 / (1 + dist / 10), pan });
    this._noise(bus, { t0, dur: 0.22, peak: 0.6, attack: 0.06, type: 'bandpass', freq: 500, freqEnd: 1700, q: 1.2 });
  }

  grenadeBounce(pos, impact = 3) {
    if (!this.ready) return;
    const { dist, pan } = this._spatial(pos);
    if (dist > 45) return;
    const t0 = this.ctx.currentTime + dist / SPEED_OF_SOUND;
    const bus = this._bus({ volume: (0.5 * Math.min(1, impact / 6)) / (1 + dist / 10), pan, reverb: 0.2 });
    const f = 1500 + Math.random() * 500;
    this._tone(bus, { t0, dur: 0.09, peak: 0.6, freq: f, freqEnd: f * 0.9 });
    this._tone(bus, { t0, dur: 0.06, peak: 0.3, freq: f * 2.3 });
    this._noise(bus, { t0, dur: 0.04, peak: 0.5, type: 'bandpass', freq: 2600, q: 1.5 });
  }

  /** `size` 1 is a fuel barrel; grenades are a little smaller and shorter. */
  explosion(pos = null, size = 1) {
    if (!this.ready) return;
    const { dist, pan } = this._spatial(pos);
    const t0 = this.ctx.currentTime + dist / SPEED_OF_SOUND;
    const volume = (1.25 * (0.6 + 0.4 * size)) / (1 + Math.pow(dist / 40, 1.3));
    const bus = this._bus({ volume, pan: pan * 0.6, reverb: 0.75, cutoff: 14000 / (1 + dist / 45) });

    // Shaped noise through a soft clipper for the body of the blast.
    const ctx = this.ctx;
    const shaper = ctx.createWaveShaper();
    if (!this._clipCurve) {
      this._clipCurve = new Float32Array(256);
      for (let i = 0; i < 256; i++) this._clipCurve[i] = Math.tanh(((i / 255) * 2 - 1) * 3.5);
    }
    shaper.curve = this._clipCurve;
    shaper.connect(bus);
    const len = 0.55 + 0.45 * size;
    this._noise(shaper, { t0, dur: 1.9 * len, peak: 1.0, attack: 0.004, freq: 1500 / len, freqEnd: 60, q: 0.4 });
    this._noise(bus, { t0, dur: 0.09, peak: 0.9, type: 'highpass', freq: 1800 });
    this._tone(bus, { t0, dur: 1.1 * len, peak: 1.0, attack: 0.004, freq: 95 / len, freqEnd: 26 });
    this._tone(bus, { t0: t0 + 0.03, dur: 0.5, peak: 0.5, type: 'triangle', freq: 160, freqEnd: 40 });
    // Debris rattle
    for (let i = 0; i < 5; i++) {
      this._noise(bus, {
        t0: t0 + 0.25 + Math.random() * 0.9, dur: 0.05 + Math.random() * 0.06, peak: 0.12,
        type: 'bandpass', freq: 1200 + Math.random() * 2500, q: 2,
      });
    }
  }

  footstep(hard = false) {
    if (!this.ready) return;
    const t0 = this.ctx.currentTime;
    if (t0 - this._lastStep < 0.12) return;
    this._lastStep = t0;
    const bus = this._bus({ volume: hard ? 0.4 : 0.2 });
    const f = 260 + Math.random() * 140;
    this._noise(bus, { t0, dur: 0.09, peak: 0.8, freq: f * 2.2, freqEnd: f, q: 0.8 });
    this._noise(bus, { t0: t0 + 0.012, dur: 0.05, peak: 0.25, type: 'bandpass', freq: 2600 + Math.random() * 1200, q: 1.2 });
    this._tone(bus, { t0, dur: 0.06, peak: hard ? 0.7 : 0.3, freq: 95, freqEnd: 55 });
  }

  /** Bullet striking a surface. */
  impact(pos, material = 'dirt') {
    if (!this.ready) return;
    const { dist, pan } = this._spatial(pos);
    if (dist > 70) return;
    const t0 = this.ctx.currentTime + dist / SPEED_OF_SOUND;
    const bus = this._bus({ volume: 0.5 / (1 + dist / 9), pan, reverb: 0.15 });
    if (material === 'metal') {
      const f = 2200 + Math.random() * 2600;
      this._tone(bus, { t0, dur: 0.16, peak: 0.5, freq: f, freqEnd: f * 0.92 });
      this._tone(bus, { t0, dur: 0.09, peak: 0.25, freq: f * 1.52 });
      this._noise(bus, { t0, dur: 0.03, peak: 0.6, type: 'highpass', freq: 3000 });
    } else if (material === 'wood') {
      this._noise(bus, { t0, dur: 0.06, peak: 0.8, type: 'bandpass', freq: 900 + Math.random() * 400, q: 2 });
      this._tone(bus, { t0, dur: 0.05, peak: 0.4, freq: 240, freqEnd: 120 });
    } else if (material === 'flesh') {
      this._noise(bus, { t0, dur: 0.07, peak: 0.8, freq: 700, freqEnd: 250 });
      this._tone(bus, { t0, dur: 0.06, peak: 0.5, freq: 130, freqEnd: 70 });
    } else {
      this._noise(bus, { t0, dur: 0.07, peak: 0.8, freq: 2400, freqEnd: 500, q: 0.6 });
      this._noise(bus, { t0: t0 + 0.02, dur: 0.12, peak: 0.15, type: 'bandpass', freq: 3500, q: 1 });
    }
  }

  /** Bullet passing close to the listener. */
  whiz(pan = 0) {
    if (!this.ready) return;
    const t0 = this.ctx.currentTime;
    const bus = this._bus({ volume: 0.35, pan });
    this._noise(bus, { t0, dur: 0.13, peak: 0.7, attack: 0.02, type: 'bandpass', freq: 4200, freqEnd: 1100, q: 4 });
  }

  hitMarker(kill = false) {
    if (!this.ready) return;
    const t0 = this.ctx.currentTime;
    const bus = this._bus({ volume: 0.3 });
    this._tone(bus, { t0, dur: 0.05, peak: 0.6, type: 'triangle', freq: kill ? 1250 : 1750 });
    if (kill) this._tone(bus, { t0: t0 + 0.07, dur: 0.12, peak: 0.6, type: 'triangle', freq: 1880 });
  }

  hurt() {
    if (!this.ready) return;
    const t0 = this.ctx.currentTime;
    const bus = this._bus({ volume: 0.6 });
    this._tone(bus, { t0, dur: 0.16, peak: 0.9, freq: 150, freqEnd: 55 });
    this._noise(bus, { t0, dur: 0.1, peak: 0.5, freq: 900, freqEnd: 200 });
  }

  /** Short UI blip for wave announcements. */
  alert() {
    if (!this.ready) return;
    const t0 = this.ctx.currentTime;
    const bus = this._bus({ volume: 0.22, reverb: 0.2 });
    this._tone(bus, { t0, dur: 0.14, peak: 0.6, type: 'triangle', freq: 660 });
    this._tone(bus, { t0: t0 + 0.16, dur: 0.22, peak: 0.6, type: 'triangle', freq: 880 });
  }

  /** Muffled enemy shout when they first spot the player. */
  shout(pos) {
    if (!this.ready) return;
    const { dist, pan } = this._spatial(pos);
    if (dist > 60) return;
    const t0 = this.ctx.currentTime + dist / SPEED_OF_SOUND;
    const bus = this._bus({ volume: 0.35 / (1 + dist / 14), pan, reverb: 0.4, cutoff: 2600 });
    const f = 170 + Math.random() * 70;
    this._tone(bus, { t0, dur: 0.16, peak: 0.7, attack: 0.02, type: 'sawtooth', freq: f, freqEnd: f * 1.35 });
    this._tone(bus, { t0: t0 + 0.17, dur: 0.2, peak: 0.6, attack: 0.02, type: 'sawtooth', freq: f * 1.3, freqEnd: f * 0.9 });
  }
}
