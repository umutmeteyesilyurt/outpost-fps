// Pooled billboard particles drawn with instancing: one draw call per layer.
//   additive layer: fire, sparks, flashes (bright values feed the bloom pass)
//   alpha layer:    smoke, dust, blood, debris (sorted back to front)

import * as THREE from 'three';
import { fbm } from '../core/noise.js';

const VERT = /* glsl */ `
  attribute vec3 iPos;
  attribute vec4 iColor;   // rgb (may exceed 1 for bloom) + alpha
  attribute vec3 iSize;    // size, rotation, texture frame (0..3)
  varying vec2 vUv;
  varying vec4 vColor;
  #include <fog_pars_vertex>
  void main() {
    float c = cos(iSize.y), s = sin(iSize.y);
    vec2 p = vec2(position.x * c - position.y * s, position.x * s + position.y * c) * iSize.x;
    vec4 mvPosition = viewMatrix * vec4(iPos, 1.0);
    mvPosition.xy += p;
    gl_Position = projectionMatrix * mvPosition;
    // 2x2 texture atlas
    float f = iSize.z;
    vec2 frame = vec2(mod(f, 2.0), floor(f / 2.0));
    vUv = (uv + frame) * 0.5;
    vColor = iColor;
    #include <fog_vertex>
  }
`;

const FRAG = /* glsl */ `
  uniform sampler2D map;
  varying vec2 vUv;
  varying vec4 vColor;
  #include <fog_pars_fragment>
  void main() {
    vec4 tex = texture2D(map, vUv);
    gl_FragColor = vec4(vColor.rgb * tex.rgb, vColor.a * tex.a);
    if (gl_FragColor.a < 0.004) discard;
    #include <fog_fragment>
  }
`;

/** 2x2 atlas: 0 smoke puff, 1 soft glow, 2 flame tongue, 3 hard chunk. */
function atlasTexture() {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = c.height = S * 2;
  const g = c.getContext('2d');
  const img = g.createImageData(S * 2, S * 2);
  const put = (fx, fy, fn) => {
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const u = (x + 0.5) / S, v = (y + 0.5) / S;
        const [r, gg, b, a] = fn(u, v);
        const i = ((fy * S + y) * S * 2 + fx * S + x) * 4;
        img.data[i] = r; img.data[i + 1] = gg; img.data[i + 2] = b; img.data[i + 3] = a;
      }
    }
  };
  // smoke: lumpy noisy puff, slightly darker underside
  put(0, 0, (u, v) => {
    const dx = u - 0.5, dy = v - 0.5;
    const r = Math.hypot(dx, dy) * 2;
    const n = fbm(u * 5, v * 5, 4, 7);
    const a = Math.max(0, 1 - r * (1.05 + (0.5 - n) * 0.9));
    const shade = 200 + n * 55 - dy * 40;
    return [shade, shade, shade, Math.pow(a, 1.4) * 255];
  });
  // glow
  put(1, 0, (u, v) => {
    const r = Math.hypot(u - 0.5, v - 0.5) * 2;
    const a = Math.max(0, 1 - r);
    return [255, 255, 255, Math.pow(a, 2.2) * 255];
  });
  // flame: noisy teardrop
  put(0, 1, (u, v) => {
    const dx = (u - 0.5) * 2, dy = (v - 0.5) * 2;
    const n = fbm(u * 6, v * 4, 3, 19);
    const shape = Math.hypot(dx * (1.25 + dy * 0.45), dy) + (n - 0.5) * 0.7;
    const a = Math.max(0, 1 - shape);
    const core = Math.max(0, 1 - shape * 1.8);
    return [255, 200 + core * 55, 140 + core * 115, Math.pow(a, 1.2) * 255];
  });
  // chunk: irregular hard-edged blob
  put(1, 1, (u, v) => {
    const dx = u - 0.5, dy = v - 0.5;
    const ang = Math.atan2(dy, dx);
    const rad = 0.3 + 0.12 * Math.sin(ang * 3 + 1) + 0.06 * Math.sin(ang * 5);
    const a = Math.hypot(dx, dy) < rad ? 255 : 0;
    const shade = 150 + 80 * (0.5 - dy);
    return [shade, shade, shade, a];
  });
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.generateMipmaps = true;
  return t;
}

class Layer {
  constructor(scene, map, max, additive) {
    this.max = max;
    this.list = [];
    this.additive = additive;
    const geo = new THREE.InstancedBufferGeometry();
    const quad = new THREE.PlaneGeometry(1, 1);
    geo.index = quad.index;
    geo.setAttribute('position', quad.attributes.position);
    geo.setAttribute('uv', quad.attributes.uv);
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 4);
    this.size = new Float32Array(max * 3);
    this.aPos = new THREE.InstancedBufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.aCol = new THREE.InstancedBufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage);
    this.aSize = new THREE.InstancedBufferAttribute(this.size, 3).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iPos', this.aPos);
    geo.setAttribute('iColor', this.aCol);
    geo.setAttribute('iSize', this.aSize);
    geo.instanceCount = 0;
    this.geo = geo;

    const mat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { map: { value: null } }]),
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      fog: true,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    mat.uniforms.map.value = map;
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = additive ? 11 : 10;
    scene.add(this.mesh);
  }

  spawn(p) {
    if (this.list.length >= this.max) {
      // Recycle the oldest particle.
      this.list.shift();
    }
    this.list.push(p);
  }
}

const rand = (a, b) => a + Math.random() * (b - a);
const _v = new THREE.Vector3();

export class Particles {
  constructor(game) {
    this.game = game;
    const map = atlasTexture();
    this.add = new Layer(game.scene, map, 700, true);
    this.alpha = new Layer(game.scene, map, 900, false);
    this.wind = new THREE.Vector3(0.6, 0, 0.25);
  }

  /**
   * Generic emitter. Options:
   *  pos, vel, life, size0, size1, color0 [r,g,b,a], color1, frame, drag,
   *  gravity, spin, additive, fadeIn (fraction of life), rise (buoyancy)
   */
  emit(o) {
    const p = {
      x: o.pos.x, y: o.pos.y, z: o.pos.z,
      vx: o.vel ? o.vel.x : 0, vy: o.vel ? o.vel.y : 0, vz: o.vel ? o.vel.z : 0,
      age: 0, life: o.life,
      s0: o.size0, s1: o.size1 === undefined ? o.size0 : o.size1,
      c0: o.color0, c1: o.color1 || o.color0,
      frame: o.frame || 0,
      drag: o.drag || 0,
      gravity: o.gravity || 0,
      rot: Math.random() * Math.PI * 2,
      spin: o.spin === undefined ? rand(-1, 1) : o.spin,
      fadeIn: o.fadeIn || 0,
      rise: o.rise || 0,
      wind: o.wind === undefined ? 0 : o.wind,
      collide: !!o.collide,
    };
    (o.additive ? this.add : this.alpha).spawn(p);
  }

  // ------------------------------------------------------------- presets

  smoke(pos, { count = 1, size = 2, life = 5, dark = 0.35, spread = 0.4, vel = null, rise = 0.6 } = {}) {
    for (let i = 0; i < count; i++) {
      const g = dark + rand(-0.05, 0.05);
      this.emit({
        pos: _v.set(pos.x + rand(-spread, spread), pos.y + rand(-spread, spread) * 0.5, pos.z + rand(-spread, spread)),
        vel: vel ? new THREE.Vector3(vel.x + rand(-0.4, 0.4), vel.y + rand(-0.2, 0.3), vel.z + rand(-0.4, 0.4))
          : new THREE.Vector3(rand(-0.3, 0.3), rand(0.3, 0.9), rand(-0.3, 0.3)),
        life: life * rand(0.75, 1.25),
        size0: size * rand(0.5, 0.8), size1: size * rand(1.6, 2.4),
        color0: [g, g, g * 1.02, 0.55], color1: [g * 1.25, g * 1.25, g * 1.28, 0],
        frame: 0, drag: 0.9, rise, fadeIn: 0.12, wind: 1, spin: rand(-0.3, 0.3),
      });
    }
  }

  fire(pos, { count = 1, size = 1, life = 0.8, spread = 0.3, up = 2.2 } = {}) {
    for (let i = 0; i < count; i++) {
      const hot = rand(0.8, 1.2);
      this.emit({
        pos: _v.set(pos.x + rand(-spread, spread), pos.y + rand(0, spread * 0.5), pos.z + rand(-spread, spread)),
        vel: new THREE.Vector3(rand(-0.4, 0.4), up * rand(0.7, 1.3), rand(-0.4, 0.4)),
        life: life * rand(0.6, 1.2),
        size0: size * rand(0.7, 1.1), size1: size * rand(0.15, 0.4),
        color0: [14 * hot, 6.5 * hot, 1.8 * hot, 1], color1: [3, 0.5, 0.1, 0],
        frame: 2, drag: 1.2, additive: true, fadeIn: 0.08, spin: rand(-0.8, 0.8), wind: 0.5,
      });
    }
  }

  sparks(pos, normal, { count = 8, speed = 6, life = 0.5, size = 0.05 } = {}) {
    for (let i = 0; i < count; i++) {
      const v = new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize();
      if (normal) v.addScaledVector(normal, 1.3).normalize();
      v.multiplyScalar(speed * rand(0.4, 1.1));
      this.emit({
        pos, vel: v, life: life * rand(0.5, 1.2),
        size0: size * rand(0.8, 1.4), size1: size * 0.4,
        color0: [16, 9, 3.5, 1], color1: [6, 1.5, 0.3, 0],
        frame: 1, gravity: 9.8, drag: 0.6, additive: true, collide: true, spin: 0,
      });
    }
  }

  debris(pos, { count = 10, speed = 9, size = 0.12, color = [0.12, 0.11, 0.1] } = {}) {
    for (let i = 0; i < count; i++) {
      const v = new THREE.Vector3(rand(-1, 1), rand(0.3, 1.4), rand(-1, 1)).normalize().multiplyScalar(speed * rand(0.4, 1.1));
      this.emit({
        pos, vel: v, life: rand(1.2, 2.2),
        size0: size * rand(0.6, 1.4),
        color0: [...color, 1], color1: [...color, 0.9],
        frame: 3, gravity: 14, drag: 0.15, spin: rand(-12, 12), collide: true,
      });
    }
  }

  /** A spent cartridge case (or shotgun shell) tumbling out of the ejection port. */
  casing(pos, vel, shell = false) {
    const c = shell ? [0.5, 0.08, 0.06] : [0.75, 0.55, 0.2];
    this.emit({
      pos, vel, life: 1.6,
      size0: shell ? 0.035 : 0.022,
      color0: [c[0], c[1], c[2], 1], color1: [c[0], c[1], c[2], 0.9],
      frame: 3, gravity: 12, drag: 0.2, spin: rand(-18, 18), collide: true,
    });
  }

  bulletImpact(point, normal, material) {
    const base = point.clone().addScaledVector(normal, 0.05);
    if (material === 'metal') {
      this.sparks(base, normal, { count: 6, speed: 5 });
      return;
    }
    const tint = material === 'wood' ? [0.42, 0.33, 0.22] : material === 'sand' ? [0.55, 0.5, 0.4]
      : material === 'concrete' ? [0.55, 0.55, 0.53] : [0.35, 0.3, 0.26];
    for (let i = 0; i < 3; i++) {
      const v = normal.clone().multiplyScalar(rand(0.8, 2.2)).add(new THREE.Vector3(rand(-0.5, 0.5), rand(0, 0.6), rand(-0.5, 0.5)));
      this.emit({
        pos: base, vel: v, life: rand(0.6, 1.2),
        size0: rand(0.12, 0.2), size1: rand(0.5, 0.8),
        color0: [...tint, 0.7], color1: [...tint, 0],
        frame: 0, drag: 3, gravity: 0.6, wind: 0.5,
      });
    }
    this.debris(base, { count: 3, speed: 3, size: 0.04, color: tint.map((c) => c * 0.6) });
  }

  blood(point, dir) {
    for (let i = 0; i < 4; i++) {
      const v = dir.clone().multiplyScalar(rand(0.6, 2)).add(new THREE.Vector3(rand(-0.6, 0.6), rand(-0.3, 0.6), rand(-0.6, 0.6)));
      this.emit({
        pos: point, vel: v, life: rand(0.25, 0.5),
        size0: rand(0.08, 0.14), size1: rand(0.3, 0.5),
        color0: [0.32, 0.02, 0.02, 0.85], color1: [0.22, 0.01, 0.01, 0],
        frame: 0, drag: 4, gravity: 3,
      });
    }
  }

  /** A short, very bright additive flash (explosions). */
  flash(pos, size, color = [30, 18, 8]) {
    this.emit({
      pos, life: 0.16, size0: size, size1: size * 1.6,
      color0: [...color, 1], color1: [color[0] * 0.3, color[1] * 0.2, color[2] * 0.1, 0],
      frame: 1, additive: true, spin: 0,
    });
  }

  setPrewarm(on) {
    this.add.geo.instanceCount = on ? 1 : 0;
    this.alpha.geo.instanceCount = on ? 1 : 0;
  }

  reset() {
    this.add.list.length = 0;
    this.alpha.list.length = 0;
  }

  // -------------------------------------------------------------- update

  _simulate(layer, dt) {
    const list = layer.list;
    const wind = this.wind;
    let w = 0;
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      p.age += dt;
      if (p.age >= p.life) continue;
      const k = Math.exp(-p.drag * dt);
      p.vx = (p.vx + wind.x * p.wind * dt * 0.6) * k;
      p.vz = (p.vz + wind.z * p.wind * dt * 0.6) * k;
      p.vy = p.vy * k + (p.rise - p.gravity) * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.collide && p.y < 0.02) {
        p.y = 0.02;
        p.vy *= -0.3;
        p.vx *= 0.5;
        p.vz *= 0.5;
        p.spin *= 0.5;
      }
      p.rot += p.spin * dt;
      list[w++] = p;
    }
    list.length = w;
  }

  _write(layer, camPos) {
    const list = layer.list;
    if (!layer.additive) {
      // Back to front for correct alpha blending.
      for (const p of list) {
        const dx = p.x - camPos.x, dy = p.y - camPos.y, dz = p.z - camPos.z;
        p.d = dx * dx + dy * dy + dz * dz;
      }
      list.sort((a, b) => b.d - a.d);
    }
    const { pos, col, size } = layer;
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      const t = p.age / p.life;
      const fade = p.fadeIn > 0 ? Math.min(1, t / p.fadeIn) : 1;
      pos[i * 3] = p.x; pos[i * 3 + 1] = p.y; pos[i * 3 + 2] = p.z;
      const c0 = p.c0, c1 = p.c1;
      col[i * 4] = c0[0] + (c1[0] - c0[0]) * t;
      col[i * 4 + 1] = c0[1] + (c1[1] - c0[1]) * t;
      col[i * 4 + 2] = c0[2] + (c1[2] - c0[2]) * t;
      col[i * 4 + 3] = (c0[3] + (c1[3] - c0[3]) * t) * fade;
      size[i * 3] = p.s0 + (p.s1 - p.s0) * Math.sqrt(t);
      size[i * 3 + 1] = p.rot;
      size[i * 3 + 2] = p.frame;
    }
    layer.geo.instanceCount = list.length;
    if (list.length) {
      layer.aPos.addUpdateRange(0, list.length * 3);
      layer.aCol.addUpdateRange(0, list.length * 4);
      layer.aSize.addUpdateRange(0, list.length * 3);
      layer.aPos.needsUpdate = layer.aCol.needsUpdate = layer.aSize.needsUpdate = true;
    }
  }

  update(dt) {
    const cam = this.game.camera.position;
    this._simulate(this.add, dt);
    this._simulate(this.alpha, dt);
    this._write(this.add, cam);
    this._write(this.alpha, cam);
  }
}
