// A date palm as one vertex-coloured geometry (trunk + drooping fronds),
// shared by the palms around the desert village and the ones inside it.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, smoothstep, lerp } from '../core/noise.js';

export const PALM_HEIGHT = 6.2;

function paint(geo, fn) {
  const p = geo.attributes.position;
  const c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const col = fn(p.getX(i), p.getY(i), p.getZ(i));
    c[i * 3] = col[0]; c[i * 3 + 1] = col[1]; c[i * 3 + 2] = col[2];
  }
  geo.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return geo;
}

const lean = (y) => 0.018 * y * y; // the trunk curves gently to +X

export function palmGeometry() {
  const H = PALM_HEIGHT;
  const rng = mulberry32(77);
  const parts = [];

  const trunk = new THREE.CylinderGeometry(0.15, 0.24, H, 7, 12);
  trunk.translate(0, H / 2, 0);
  const tp = trunk.attributes.position;
  for (let i = 0; i < tp.count; i++) {
    const y = tp.getY(i);
    // Ring-shaped bulges where old fronds were cut.
    const ring = 1 + 0.08 * Math.max(0, Math.sin(y * 9));
    tp.setX(i, tp.getX(i) * ring + lean(y));
    tp.setZ(i, tp.getZ(i) * ring);
  }
  trunk.computeVertexNormals();
  parts.push(paint(trunk, (x, y) => {
    const band = Math.sin(y * 9) > 0.6 ? 0.8 : 1;
    return [0.2 * band, 0.14 * band, 0.08 * band];
  }));

  const topX = lean(H);
  const crown = new THREE.SphereGeometry(0.32, 7, 5);
  crown.translate(topX, H, 0);
  parts.push(paint(crown, () => [0.17, 0.13, 0.06]));

  // Fronds: tapered strips that rise and then droop, fanned around the crown.
  const count = 11;
  for (let i = 0; i < count; i++) {
    const len = 2.6 + rng() * 0.9;
    const frond = new THREE.PlaneGeometry(len, 0.9, 6, 2);
    frond.rotateX(-Math.PI / 2);
    frond.translate(len / 2, 0, 0);
    const fp = frond.attributes.position;
    const lift = 0.3 + rng() * 0.5, droop = 0.2 + rng() * 0.12;
    for (let k = 0; k < fp.count; k++) {
      const x = fp.getX(k), t = x / len;
      const z = fp.getZ(k) * (1 - t * 0.85) * (0.4 + 0.6 * Math.sin(Math.min(1, t * 3) * Math.PI / 2));
      // A V-shaped fold along the midrib.
      const fold = Math.abs(z) * 0.35;
      fp.setXYZ(k, x, lift * x - droop * x * x + fold, z);
    }
    frond.rotateY((i / count) * Math.PI * 2 + rng() * 0.3);
    frond.translate(topX, H + 0.05, 0);
    frond.computeVertexNormals();
    const tint = 0.85 + rng() * 0.3;
    parts.push(paint(frond, (x, y, z) => {
      const d = Math.hypot(x - topX, z) / len;
      const dry = smoothstep(0.75, 1, d) * 0.6;
      return [lerp(0.05, 0.2, dry) * tint, lerp(0.13, 0.15, dry) * tint, lerp(0.03, 0.05, dry) * tint];
    }));
  }
  return mergeGeometries(parts);
}
