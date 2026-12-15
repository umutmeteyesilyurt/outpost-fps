// Shared PBR materials. Every texture is drawn procedurally on a canvas at load time.

import * as THREE from 'three';
import { fbm, valueNoise, mulberry32, smoothstep, lerp } from '../core/noise.js';

let maxAniso = 4;

/** Canvas filled per pixel. fn(u, v, out, x, y) writes [r,g,b,a] into out. */
function pixelCanvas(size, fn) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  const d = img.data;
  const out = [0, 0, 0, 255];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      out[3] = 255;
      fn(x / size, y / size, out, x, y);
      const i = (y * size + x) * 4;
      d[i] = out[0]; d[i + 1] = out[1]; d[i + 2] = out[2]; d[i + 3] = out[3];
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

function drawCanvas(w, h, fn) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  fn(c.getContext('2d'), w, h);
  return c;
}

export function makeTexture(canvas, { repeat = 1, srgb = true, wrap = true } = {}) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = wrap ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  if (Array.isArray(repeat)) t.repeat.set(repeat[0], repeat[1]);
  else t.repeat.set(repeat, repeat);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = maxAniso;
  return t;
}

// ------------------------------------------------------------------ canvases

/** Ground colours (0-255 per channel). Maps pass their own; these are the outpost's frozen dirt. */
export const DEFAULT_GROUND = {
  base: [92, 82, 70], // mean colour
  blotch: [44, 40, 34], // large-scale variation
  grit: [30, 28, 24], // fine grain
  frost: 0.16, // how much of the frost colour is dusted over it
  frostColor: [216, 223, 232],
};

function groundCanvases(p) {
  const size = 512;
  const height = new Float32Array(size * size);
  const color = pixelCanvas(size, (u, v, o, x, y) => {
    const blotch = fbm(u * 8, v * 8, 5, 1, 8);
    const grit = fbm(u * 64, v * 64, 2, 2, 64);
    const speck = valueNoise(u * 256, v * 256, 3, 256);
    let r = p.base[0] + blotch * p.blotch[0] + (grit - 0.5) * p.grit[0];
    let g = p.base[1] + blotch * p.blotch[1] + (grit - 0.5) * p.grit[1];
    let b = p.base[2] + blotch * p.blotch[2] + (grit - 0.5) * p.grit[2];
    let h = blotch * 0.5 + grit * 0.5;
    if (speck > 0.84) { r += 34; g += 32; b += 30; h += 0.35; }
    else if (speck < 0.1) { r -= 22; g -= 20; b -= 18; h -= 0.2; }
    // Only a faint dusting here: strong features would show the texture tiling.
    const frost = smoothstep(0.5, 0.8, fbm(u * 16, v * 16, 3, 9, 16)) * p.frost;
    o[0] = lerp(r, p.frostColor[0], frost); o[1] = lerp(g, p.frostColor[1], frost); o[2] = lerp(b, p.frostColor[2], frost);
    height[y * size + x] = h;
  });
  const bump = pixelCanvas(size, (u, v, o, x, y) => {
    const h = 110 + height[y * size + x] * 120;
    o[0] = o[1] = o[2] = h;
  });
  return { color, bump };
}

function concreteCanvas() {
  return pixelCanvas(256, (u, v, o) => {
    const n = fbm(u * 6, v * 6, 5, 11, 6);
    const fine = valueNoise(u * 128, v * 128, 12, 128);
    const pit = valueNoise(u * 64, v * 64, 14, 64) > 0.9 ? -26 : 0;
    const val = 140 + (n - 0.5) * 60 + (fine - 0.5) * 22 + pit;
    o[0] = val; o[1] = val; o[2] = val * 0.96;
  });
}

function snowCanvas() {
  return pixelCanvas(256, (u, v, o) => {
    const n = fbm(u * 6, v * 6, 5, 21, 6);
    const val = 226 + n * 26;
    o[0] = val - 5; o[1] = val - 1; o[2] = val + 5;
  });
}

// --- desert

function sandCanvas() {
  return pixelCanvas(256, (u, v, o) => {
    // Wind ripples bent by noise, over soft blotches and fine grain.
    const warp = fbm(u * 3, v * 3, 3, 91, 3);
    const ripple = Math.sin((v * 22 + warp * 3.5) * Math.PI * 2) * 0.5 + 0.5;
    const blotch = fbm(u * 5, v * 5, 4, 92, 5);
    const grain = valueNoise(u * 128, v * 128, 93, 128);
    const k = 0.9 + (blotch - 0.5) * 0.22 + ripple * 0.07 + (grain - 0.5) * 0.08;
    o[0] = 214 * k; o[1] = 178 * k; o[2] = 124 * k;
  });
}

function adobeCanvases() {
  const size = 512;
  const height = new Float32Array(size * size);
  const color = pixelCanvas(size, (u, v, o, x, y) => {
    const blotch = fbm(u * 4, v * 4, 5, 111, 4);
    const fine = fbm(u * 40, v * 40, 2, 112, 40);
    const straw = valueNoise(u * 200, v * 200, 113, 200);
    // Hairline cracks where a noise field crosses its midpoint.
    const crackField = fbm(u * 7, v * 7, 4, 114, 7);
    const crack = (1 - smoothstep(0.0, 0.006, Math.abs(crackField - 0.5))) * smoothstep(0.45, 0.6, fine);
    // Patches where the plaster has flaked off and the brick shows through.
    const flake = smoothstep(0.71, 0.74, fbm(u * 5, v * 5, 4, 115, 5)) * 0.85;
    let k = 0.86 + (blotch - 0.5) * 0.3 + (fine - 0.5) * 0.12;
    let h = 0.5 + (blotch - 0.5) * 0.4 + (fine - 0.5) * 0.4;
    if (straw > 0.9) { k += 0.08; h += 0.1; }
    k -= crack * 0.16; h -= crack * 0.35;
    let r = 212 * k, g = 172 * k, b = 122 * k;
    if (flake > 0) {
      const brick = ((y % 32) < 2 || ((x + ((y / 32) | 0) * 24) % 48) < 2) ? 0.7 : 1;
      r = lerp(r, 176 * brick, flake); g = lerp(g, 136 * brick, flake); b = lerp(b, 94 * brick, flake);
      h -= flake * (brick < 1 ? 0.5 : 0.25);
    }
    o[0] = r; o[1] = g; o[2] = b;
    height[y * size + x] = h;
  });
  const bump = pixelCanvas(size, (u, v, o, x, y) => {
    const h = 120 + height[y * size + x] * 100;
    o[0] = o[1] = o[2] = h;
  });
  return { color, bump };
}

function awningCanvas() {
  return pixelCanvas(256, (u, v, o, x, y) => {
    const stripe = Math.floor(u * 8) % 2 ? 0.78 : 1;
    const weave = ((x & 1) ^ (y & 1)) ? 4 : -4;
    const dirt = (fbm(u * 4, v * 4, 4, 121, 4) - 0.5) * 36;
    const val = 236 * stripe + weave + dirt;
    o[0] = val; o[1] = val * 0.97; o[2] = val * 0.92;
  });
}

function sandPatchCanvas() {
  return pixelCanvas(256, (u, v, o) => {
    const r = Math.hypot(u - 0.5, v - 0.5) * 2;
    const n = fbm(u * 4, v * 4, 4, 131);
    const a = smoothstep(0.3, 0.62, (1 - r) * 0.95 + (n - 0.5) * 0.8);
    const ripple = Math.sin((v * 9 + n * 2) * Math.PI * 2) * 0.04;
    const k = 1 + (n - 0.5) * 0.12 + ripple;
    o[0] = 224 * k; o[1] = 190 * k; o[2] = 138 * k; o[3] = a * 215;
  });
}

function crateCanvas(base, lines, rngSeed = 7) {
  return drawCanvas(256, 256, (g) => {
    const rng = mulberry32(rngSeed);
    g.fillStyle = base;
    g.fillRect(0, 0, 256, 256);
    const planks = 5, ph = 256 / planks;
    for (let i = 0; i < planks; i++) {
      g.fillStyle = `rgba(0,0,0,${rng() * 0.16})`;
      g.fillRect(0, i * ph, 256, ph);
      for (let k = 0; k < 16; k++) {
        g.strokeStyle = `rgba(${rng() > 0.5 ? '0,0,0' : '255,240,200'},${0.04 + rng() * 0.09})`;
        g.lineWidth = 1;
        const y = i * ph + rng() * ph;
        g.beginPath();
        g.moveTo(0, y);
        g.bezierCurveTo(80, y + rng() * 4 - 2, 170, y + rng() * 4 - 2, 256, y + rng() * 3 - 1.5);
        g.stroke();
      }
      g.fillStyle = 'rgba(0,0,0,0.6)';
      g.fillRect(0, i * ph - 1, 256, 3);
    }
    // frame boards
    g.fillStyle = 'rgba(0,0,0,0.2)';
    g.fillRect(0, 0, 256, 22); g.fillRect(0, 234, 256, 22);
    g.fillRect(0, 0, 22, 256); g.fillRect(234, 0, 22, 256);
    g.strokeStyle = 'rgba(0,0,0,0.5)';
    g.lineWidth = 2;
    g.strokeRect(22, 22, 212, 212);
    g.fillStyle = 'rgba(20,20,20,0.8)';
    for (const [x, y] of [[11, 11], [245, 11], [11, 245], [245, 245], [128, 11], [128, 245]]) {
      g.beginPath(); g.arc(x, y, 3, 0, Math.PI * 2); g.fill();
    }
    if (lines) {
      g.fillStyle = 'rgba(226,214,150,0.82)';
      g.textAlign = 'center';
      g.font = 'bold 36px Arial, Helvetica, sans-serif';
      g.fillText(lines[0], 128, 122);
      g.font = 'bold 20px Arial, Helvetica, sans-serif';
      g.fillText(lines[1], 128, 152);
      g.fillText(lines[2], 128, 178);
    }
    for (let k = 0; k < 40; k++) {
      g.strokeStyle = `rgba(230,220,190,${rng() * 0.12})`;
      const x = rng() * 256, y = rng() * 256;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + rng() * 24 - 12, y + rng() * 10 - 5); g.stroke();
    }
  });
}

function containerCanvas() {
  return pixelCanvas(256, (u, v, o) => {
    const n = fbm(u * 5, v * 5, 4, 31, 5);
    const fine = valueNoise(u * 90, v * 90, 32, 90);
    let r = 222 + (fine - 0.5) * 20, g = r, b = r;
    const rust = smoothstep(0.58, 0.74, n) * 0.75 + smoothstep(0.82, 1.0, v) * 0.35;
    r = lerp(r, 150, rust); g = lerp(g, 92, rust); b = lerp(b, 60, rust);
    const grime = smoothstep(0.9, 0.0, v) * 0 + (1 - smoothstep(0.0, 0.12, v)) * 0.15;
    o[0] = r * (1 - grime); o[1] = g * (1 - grime); o[2] = b * (1 - grime);
  });
}

function ribCanvas() {
  return pixelCanvas(64, (u, v, o) => {
    const s = Math.max(-1, Math.min(1, Math.sin(u * Math.PI * 2) * 1.7));
    o[0] = o[1] = o[2] = 128 + 120 * s;
  });
}

function burlapCanvas() {
  return pixelCanvas(256, (u, v, o, x, y) => {
    const weave = ((x & 3) < 2) !== ((y & 3) < 2) ? 9 : -9;
    const blotch = (fbm(u * 5, v * 5, 4, 41, 5) - 0.5) * 50;
    o[0] = 172 + weave + blotch; o[1] = 152 + weave + blotch; o[2] = 112 + weave + blotch * 0.8;
  });
}

function fabricCanvas() {
  return pixelCanvas(256, (u, v, o, x, y) => {
    const weave = ((x & 1) ^ (y & 1)) ? 4 : -4;
    const blotch = (fbm(u * 4, v * 4, 4, 51, 4) - 0.5) * 44;
    const fold = Math.sin(u * Math.PI * 16) * 5;
    o[0] = 84 + weave + blotch + fold; o[1] = 92 + weave + blotch + fold; o[2] = 62 + weave + blotch * 0.7 + fold;
  });
}

function timberCanvas() {
  return pixelCanvas(256, (u, v, o) => {
    const grain = fbm(u * 3, v * 48, 3, 61);
    const blotch = fbm(u * 4, v * 4, 3, 62);
    const k = 0.72 + grain * 0.4 + (blotch - 0.5) * 0.25;
    o[0] = 118 * k; o[1] = 90 * k; o[2] = 62 * k;
  });
}

function barrelCanvas() {
  return drawCanvas(256, 256, (g) => {
    const rng = mulberry32(99);
    g.fillStyle = '#93201a';
    g.fillRect(0, 0, 256, 256);
    // hazard band
    g.fillStyle = '#d9b019';
    g.fillRect(0, 104, 256, 46);
    g.fillStyle = '#17150f';
    for (let x = -60; x < 300; x += 32) {
      g.beginPath();
      g.moveTo(x, 150); g.lineTo(x + 16, 150); g.lineTo(x + 46, 104); g.lineTo(x + 30, 104);
      g.closePath(); g.fill();
    }
    // pressed ridges
    for (const y of [78, 176]) {
      g.fillStyle = 'rgba(0,0,0,0.45)'; g.fillRect(0, y, 256, 4);
      g.fillStyle = 'rgba(255,200,190,0.25)'; g.fillRect(0, y - 3, 256, 2);
    }
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.fillRect(0, 0, 256, 8); g.fillRect(0, 248, 256, 8);
    for (let k = 0; k < 90; k++) {
      g.fillStyle = `rgba(${rng() > 0.6 ? '40,20,15' : '200,150,140'},${rng() * 0.22})`;
      g.fillRect(rng() * 256, rng() * 256, 1 + rng() * 10, 1 + rng() * 2);
    }
  });
}

function helipadCanvas() {
  return drawCanvas(512, 512, (g) => {
    const rng = mulberry32(5);
    g.clearRect(0, 0, 512, 512);
    g.strokeStyle = 'rgba(226,196,70,0.85)';
    g.lineWidth = 16;
    g.beginPath(); g.arc(256, 256, 226, 0, Math.PI * 2); g.stroke();
    g.fillStyle = 'rgba(232,232,226,0.85)';
    g.fillRect(166, 136, 40, 240); g.fillRect(306, 136, 40, 240); g.fillRect(166, 236, 180, 40);
    g.globalCompositeOperation = 'destination-out';
    for (let k = 0; k < 900; k++) {
      g.fillStyle = `rgba(0,0,0,${0.1 + rng() * 0.5})`;
      g.beginPath(); g.arc(rng() * 512, rng() * 512, 1 + rng() * 7, 0, Math.PI * 2); g.fill();
    }
  });
}

function snowPatchCanvas() {
  return pixelCanvas(256, (u, v, o) => {
    const r = Math.hypot(u - 0.5, v - 0.5) * 2;
    const n = fbm(u * 4, v * 4, 4, 71);
    const a = smoothstep(0.3, 0.62, (1 - r) * 0.95 + (n - 0.5) * 0.8);
    const val = 232 + n * 18;
    o[0] = val - 4; o[1] = val; o[2] = val + 5; o[3] = a * 240;
  });
}

function padAlphaCanvas() {
  return pixelCanvas(256, (u, v, o) => {
    const d = Math.max(Math.abs(u - 0.5), Math.abs(v - 0.5)) * 2;
    const a = 1 - smoothstep(0.86, 0.985, d + (fbm(u * 14, v * 14, 3, 81) - 0.5) * 0.14);
    o[0] = o[1] = o[2] = a * 255;
  });
}

// ----------------------------------------------------------------- materials

/**
 * theme: 'snow' or 'desert' — which set of terrain-specific materials to build.
 * ground: colour palette for the ground pad (see DEFAULT_GROUND).
 */
export function createMaterials(renderer, { theme = 'snow', ground: groundPalette = {} } = {}) {
  maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const std = (opts) => new THREE.MeshStandardMaterial(opts);

  const ground = groundCanvases({ ...DEFAULT_GROUND, ...groundPalette });
  const concreteC = concreteCanvas();
  const ribC = ribCanvas();
  const containerC = containerCanvas();
  const timberC = timberCanvas();
  const ammoC = crateCanvas('#4f5a38', ['5.56 MM', 'BALL M855', 'LOT 0417-B']);
  const woodC = crateCanvas('#8a6f4a', null, 23);

  const m = {};

  m.ground = std({
    map: makeTexture(ground.color, { repeat: 26 }),
    bumpMap: makeTexture(ground.bump, { repeat: 26, srgb: false }),
    bumpScale: 1.2,
    alphaMap: makeTexture(padAlphaCanvas(), { srgb: false, wrap: false }),
    roughness: 0.96,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
  });

  // Theme-specific materials are created in this spot so the shared ones keep
  // the same creation order (it decides draw order between equal-depth surfaces).
  if (theme === 'snow') {
    const snowC = snowCanvas();
    m.snow = std({
      map: makeTexture(snowC, { repeat: 70 }),
      bumpMap: makeTexture(snowC, { repeat: 70, srgb: false }),
      bumpScale: 1.5,
      roughness: 0.82,
    });
  }

  m.concrete = std({
    map: makeTexture(concreteC),
    bumpMap: makeTexture(concreteC, { srgb: false }),
    bumpScale: 0.8,
    roughness: 0.92,
  });

  m.concreteDark = std({
    map: makeTexture(concreteC, { repeat: [3, 1] }),
    bumpMap: makeTexture(concreteC, { repeat: [3, 1], srgb: false }),
    bumpScale: 0.8,
    color: 0xb9b6ad,
    roughness: 0.9,
  });

  m.crateAmmo = std({
    map: makeTexture(ammoC), bumpMap: makeTexture(ammoC, { srgb: false }), bumpScale: 0.6, roughness: 0.82,
  });
  m.crateWood = std({
    map: makeTexture(woodC), bumpMap: makeTexture(woodC, { srgb: false }), bumpScale: 0.7, roughness: 0.85,
  });

  const containerMap = makeTexture(containerC);
  const ribs = makeTexture(ribC, { repeat: [22, 1], srgb: false });
  m.container = (color) => std({
    map: containerMap, bumpMap: ribs, bumpScale: 2.2, color, roughness: 0.58, metalness: 0.55,
  });

  m.roofMetal = std({
    map: containerMap,
    bumpMap: makeTexture(ribC, { repeat: [14, 1], srgb: false }),
    bumpScale: 2,
    color: 0x7d8588,
    roughness: 0.5,
    metalness: 0.7,
    flatShading: true,
  });

  m.burlap = std({
    map: makeTexture(burlapCanvas(), { repeat: [2, 1] }),
    roughness: 1,
  });

  const fabricC = fabricCanvas();
  m.tent = std({
    map: makeTexture(fabricC, { repeat: 0.5 }),
    bumpMap: makeTexture(fabricC, { repeat: 0.5, srgb: false }),
    bumpScale: 0.6,
    roughness: 0.95,
  });

  m.timber = std({
    map: makeTexture(timberC), bumpMap: makeTexture(timberC, { srgb: false }), bumpScale: 0.5, roughness: 0.88,
  });

  m.barrel = std({ map: makeTexture(barrelCanvas()), roughness: 0.45, metalness: 0.6 });
  m.paintedMetal = std({ color: 0x3b4334, roughness: 0.55, metalness: 0.6 });
  m.darkMetal = std({ color: 0x1d2024, roughness: 0.42, metalness: 0.85 });
  m.gateMetal = std({ map: containerMap, bumpMap: makeTexture(ribC, { repeat: [10, 1], srgb: false }), bumpScale: 2, color: 0x3f4a3a, roughness: 0.6, metalness: 0.5 });

  // Emissive surfaces are pushed above 1.0 so the bloom pass picks them up.
  m.lampGlow = std({ color: 0x000000, emissive: 0xffd9a0, emissiveIntensity: 16 });
  m.windowGlow = std({ color: 0x000000, emissive: 0xffc27a, emissiveIntensity: 2.4 });
  m.redGlow = std({ color: 0x000000, emissive: 0xff2a1a, emissiveIntensity: 20 });

  m.helipad = std({
    map: makeTexture(helipadCanvas(), { wrap: false }),
    transparent: true, depthWrite: false, roughness: 0.9,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  if (theme === 'snow') {
    m.snowPatch = std({
      map: makeTexture(snowPatchCanvas(), { wrap: false }),
      transparent: true, depthWrite: false, roughness: 0.85,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    });
  }

  m.mountain = std({ vertexColors: true, roughness: 0.9 });
  m.tree = std({ vertexColors: true, roughness: 0.9 });

  if (theme === 'desert') {
    const sandC = sandCanvas();
    m.sand = std({
      map: makeTexture(sandC, { repeat: 90 }),
      bumpMap: makeTexture(sandC, { repeat: 90, srgb: false }),
      bumpScale: 1.4,
      roughness: 0.95,
    });
    // Walls are built with UVs in metres (see PropBuilder._adobeBox): one tile = 3 m.
    const adobe = adobeCanvases();
    m.adobe = std({
      map: makeTexture(adobe.color),
      bumpMap: makeTexture(adobe.bump, { srgb: false }),
      bumpScale: 1.6,
      roughness: 0.95,
      vertexColors: true,
    });
    const awningC = awningCanvas();
    m.awning = std({ map: makeTexture(awningC), roughness: 0.9, side: THREE.DoubleSide });
    m.sandPatch = std({
      map: makeTexture(sandPatchCanvas(), { wrap: false }),
      transparent: true, depthWrite: false, roughness: 0.95,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    });
    m.palm = std({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide });
    m.rock = std({ vertexColors: true, roughness: 0.92, flatShading: true });
  }

  return m;
}
