// Everything around the playable square, per theme:
//   snow   - frozen dirt pad, snow field, snowy mountains, a belt of conifers
//   desert - sand pad, sand sea with dunes, layered mesas, palms and rocks

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { fbm, mulberry32, smoothstep, lerp } from '../core/noise.js';
import { palmGeometry } from './palm.js';

const MOUNTAIN_R0 = 300;
const MOUNTAIN_R1 = 1700;

function mountainHeight(x, z, r, sunDir) {
  const t = (r - MOUNTAIN_R0) / (MOUNTAIN_R1 - MOUNTAIN_R0);
  const env = smoothstep(0.0, 0.3, t) * (1 - 0.35 * smoothstep(0.75, 1, t));
  const foot = smoothstep(0, 0.12, t);
  const ridge = 1 - Math.abs(2 * fbm(x * 0.0016, z * 0.0016, 5, 101) - 1);
  const mask = 0.4 + 0.8 * fbm(x * 0.0007, z * 0.0007, 2, 102);
  // Keep the range low where the sun sits so the sun disc is not behind a peak.
  const toward = (x * sunDir.x + z * sunDir.z) / (r * Math.hypot(sunDir.x, sunDir.z));
  const sunGap = 1 - 0.8 * smoothstep(0.55, 0.95, toward);
  return -3 + foot * 16 * fbm(x * 0.01, z * 0.01, 3, 103) + env * mask * sunGap * (50 + 470 * ridge * ridge);
}

function snowMountainColor(x, h, z, ny, out) {
  const noise = fbm(x * 0.006, z * 0.006, 3, 104);
  const detail = fbm(x * 0.02, z * 0.02, 3, 105);
  const snowLine = 190 + 150 * noise;
  const highSnow = smoothstep(snowLine - 30, snowLine + 70, h + (detail - 0.5) * 120) *
    smoothstep(0.55, 0.82, ny + 0.25 * detail);
  const lowSnow = (1 - smoothstep(4, 30, h)) * 0.92;
  const snow = Math.max(highSnow, lowSnow, smoothstep(0.55, 0.8, detail) * 0.35);
  const rockMix = smoothstep(50, 200, h);
  const shade = 0.6 + 0.8 * detail;
  const r = lerp(0.07, 0.2, rockMix) * shade;
  const g = lerp(0.1, 0.19, rockMix) * shade;
  const b = lerp(0.08, 0.22, rockMix) * shade;
  out[0] = lerp(r, 0.86, snow);
  out[1] = lerp(g, 0.9, snow);
  out[2] = lerp(b, 0.97, snow);
}

/** A ring of terrain from MOUNTAIN_R0 to MOUNTAIN_R1; height and colour come from the theme. */
function createMountains(material, sunDir, heightFn = mountainHeight, colorFn = snowMountainColor) {
  const rings = 46, segs = 240;
  const positions = new Float32Array((rings + 1) * segs * 3);
  const colors = new Float32Array((rings + 1) * segs * 3);
  const indices = [];

  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    const r = MOUNTAIN_R0 + (MOUNTAIN_R1 - MOUNTAIN_R0) * Math.pow(t, 1.2);
    for (let j = 0; j < segs; j++) {
      const a = (j / segs) * Math.PI * 2;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      const k = (i * segs + j) * 3;
      positions[k] = x;
      positions[k + 1] = heightFn(x, z, r, sunDir);
      positions[k + 2] = z;
    }
  }
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < segs; j++) {
      const a = i * segs + j, b = i * segs + ((j + 1) % segs);
      const c = (i + 1) * segs + j, d = (i + 1) * segs + ((j + 1) % segs);
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  // Make sure the faces point up (winding depends on the polar parametrisation).
  const nrm = geo.attributes.normal;
  let up = 0;
  for (let i = 0; i < nrm.count; i += 97) up += nrm.getY(i);
  if (up < 0) {
    for (let i = 0; i < indices.length; i += 3) { const t = indices[i]; indices[i] = indices[i + 1]; indices[i + 1] = t; }
    geo.setIndex(indices);
    geo.computeVertexNormals();
  }

  const n = geo.attributes.normal;
  const col = [0, 0, 0];
  for (let i = 0; i < n.count; i++) {
    const x = positions[i * 3], h = positions[i * 3 + 1], z = positions[i * 3 + 2];
    colorFn(x, h, z, n.getY(i), col);
    colors[i * 3] = col[0];
    colors[i * 3 + 1] = col[1];
    colors[i * 3 + 2] = col[2];
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;
  return mesh;
}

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

function treeGeometry() {
  const parts = [];
  const trunk = new THREE.CylinderGeometry(0.12, 0.2, 1.8, 5);
  trunk.translate(0, 0.9, 0);
  parts.push(paint(trunk, () => [0.16, 0.11, 0.07]));
  for (const [r, h, y] of [[1.8, 3.1, 2.7], [1.35, 2.7, 4.4], [0.9, 2.3, 6.0]]) {
    const cone = new THREE.ConeGeometry(r, h, 7);
    cone.translate(0, y, 0);
    parts.push(paint(cone, (px, py) => {
      const t = (py - (y - h / 2)) / h;
      const s = smoothstep(0.2, 0.95, t) * 0.8;
      return [lerp(0.05, 0.84, s), lerp(0.11, 0.89, s), lerp(0.07, 0.95, s)];
    }));
  }
  return mergeGeometries(parts);
}

function createTrees(material) {
  const rng = mulberry32(2024);
  const dummy = new THREE.Object3D();
  const matrices = [];
  let guard = 0;
  while (matrices.length < 340 && guard++ < 6000) {
    const a = rng() * Math.PI * 2;
    const r = 66 + Math.pow(rng(), 0.8) * 250;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (Math.abs(x) < 62 && Math.abs(z) < 62) continue;
    if (fbm(x * 0.018, z * 0.018, 2, 300) < 0.44) continue;
    const s = 0.8 + rng() * 0.9;
    dummy.position.set(x, -0.1, z);
    dummy.rotation.set(0, rng() * Math.PI * 2, 0);
    dummy.scale.set(s, s * (0.9 + rng() * 0.4), s);
    dummy.updateMatrix();
    matrices.push(dummy.matrix.clone());
  }
  const mesh = new THREE.InstancedMesh(treeGeometry(), material, matrices.length);
  matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
  mesh.instanceMatrix.needsUpdate = true;
  return mesh;
}

// ------------------------------------------------------------------ desert

/** Low dunes close in, flat-topped layered mesas further out. */
function desertHeight(x, z, r, sunDir) {
  const t = (r - MOUNTAIN_R0) / (MOUNTAIN_R1 - MOUNTAIN_R0);
  const foot = smoothstep(0, 0.1, t);
  // Dunes: long crests across the wind (from the west), broken up by noise.
  const crest = Math.sin(x * 0.011 + z * 0.004 + fbm(x * 0.004, z * 0.004, 3, 201) * 7);
  const dunes = foot * (4 + 26 * fbm(x * 0.005, z * 0.005, 3, 202)) * (0.55 + 0.45 * crest);

  // Mesas: a noise field cut off sharply into plateaus, stepped into rock layers.
  const env = smoothstep(0.2, 0.45, t) * (1 - 0.3 * smoothstep(0.8, 1, t));
  const m = fbm(x * 0.0011, z * 0.0011, 4, 203);
  const plateau = smoothstep(0.52, 0.55, m);
  const tiers = 1 + Math.floor(smoothstep(0.56, 0.75, m) * 3);
  const mesa = plateau * tiers * 42;
  // Keep the horizon low under the sun so the disc is not hidden.
  const toward = (x * sunDir.x + z * sunDir.z) / (r * Math.hypot(sunDir.x, sunDir.z));
  const sunGap = 1 - 0.7 * smoothstep(0.6, 0.95, toward);
  return -3 + dunes + env * sunGap * mesa;
}

function desertColor(x, h, z, ny, out) {
  const detail = fbm(x * 0.02, z * 0.02, 3, 205);
  const shade = 0.82 + 0.36 * detail;
  // Sand everywhere flat, banded red rock on the cliffs.
  const cliff = 1 - smoothstep(0.55, 0.8, ny);
  const band = Math.sin(h * 0.22 + detail * 2) * 0.5 + 0.5;
  const rock = [lerp(0.33, 0.47, band), lerp(0.17, 0.27, band), lerp(0.1, 0.16, band)];
  const sand = [0.62, 0.45, 0.27];
  // Plateau tops: weathered, a bit darker than the sand below.
  const top = smoothstep(40, 80, h) * (1 - cliff) * 0.5;
  for (let i = 0; i < 3; i++) {
    const base = lerp(sand[i], rock[i] * 1.15, top);
    out[i] = lerp(base, rock[i], cliff) * shade;
  }
}

function createPalms(material) {
  const rng = mulberry32(4242);
  const dummy = new THREE.Object3D();
  const matrices = [];
  let guard = 0;
  while (matrices.length < 115 && guard++ < 8000) {
    const a = rng() * Math.PI * 2;
    const r = 64 + Math.pow(rng(), 1.4) * 230;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (Math.abs(x) < 62 && Math.abs(z) < 62) continue;
    // Palms grow in groves (oases), not evenly.
    if (fbm(x * 0.012, z * 0.012, 2, 301) < 0.56) continue;
    const s = 0.8 + rng() * 0.6;
    dummy.position.set(x, -0.1, z);
    dummy.rotation.set(0, rng() * Math.PI * 2, 0);
    dummy.scale.set(s, s * (0.85 + rng() * 0.4), s);
    dummy.updateMatrix();
    matrices.push(dummy.matrix.clone());
  }
  const mesh = new THREE.InstancedMesh(palmGeometry(), material, matrices.length);
  matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
  mesh.instanceMatrix.needsUpdate = true;
  mesh.castShadow = true;
  return mesh;
}

function createRocks(material) {
  const rng = mulberry32(5150);
  const geo = new THREE.IcosahedronGeometry(1, 0);
  paint(geo, (x, y) => {
    const k = 0.75 + 0.25 * y;
    return [0.36 * k, 0.24 * k, 0.15 * k];
  });
  const dummy = new THREE.Object3D();
  const count = 140;
  const mesh = new THREE.InstancedMesh(geo, material, count);
  for (let i = 0; i < count; i++) {
    const a = rng() * Math.PI * 2;
    const r = 60 + Math.pow(rng(), 1.6) * 200;
    const s = 0.4 + Math.pow(rng(), 2) * 2.6;
    dummy.position.set(Math.cos(a) * r, s * 0.15, Math.sin(a) * r);
    dummy.rotation.set(rng() * 0.6, rng() * Math.PI * 2, rng() * 0.6);
    dummy.scale.set(s * (1 + rng()), s * (0.5 + rng() * 0.5), s * (1 + rng()));
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function createDesertTerrain(scene, mats, sunDir) {
  // Packed sand inside the village; the alpha map fades its edge into the dunes.
  const padGeo = new THREE.PlaneGeometry(130, 130, 72, 72);
  padGeo.rotateX(-Math.PI / 2);
  paint(padGeo, (x, y, z) => {
    const c = 0.82 + 0.34 * fbm(x * 0.035, z * 0.035, 3, 7);
    // Loose sand piles up in lighter drifts.
    const drift = smoothstep(0.55, 0.75, fbm(x * 0.06, z * 0.06, 4, 8)) * 0.18;
    return [c * (1 + drift), c * (1 + drift * 0.95), c * (1 + drift * 0.8)];
  });
  const pad = new THREE.Mesh(padGeo, mats.ground);
  pad.receiveShadow = true;
  pad.renderOrder = -10;
  scene.add(pad);

  const sandGeo = new THREE.CircleGeometry(440, 72);
  sandGeo.rotateX(-Math.PI / 2);
  const sand = new THREE.Mesh(sandGeo, mats.sand);
  sand.position.y = -0.04;
  sand.receiveShadow = true;
  scene.add(sand);

  scene.add(createMountains(mats.mountain, sunDir, desertHeight, desertColor));
  scene.add(createPalms(mats.palm));
  scene.add(createRocks(mats.rock));
}

// -------------------------------------------------------------------- entry

/** theme: which surroundings to build around the playable square ('snow' or 'desert'). */
export function createTerrain(scene, mats, sunDir, theme = 'snow') {
  if (theme === 'desert') createDesertTerrain(scene, mats, sunDir);
  else if (theme === 'snow') createSnowTerrain(scene, mats, sunDir);
  else throw new Error(`Unknown terrain theme: ${theme}`);
}

function createSnowTerrain(scene, mats, sunDir) {
  // Dirt pad the base sits on; its alpha map fades the edge into the snow.
  // Per-vertex tint (large, non-repeating variation + frost) hides the texture tiling.
  const padGeo = new THREE.PlaneGeometry(130, 130, 72, 72);
  padGeo.rotateX(-Math.PI / 2);
  paint(padGeo, (x, y, z) => {
    const c = 0.72 + 0.5 * fbm(x * 0.035, z * 0.035, 3, 5);
    const frost = smoothstep(0.5, 0.72, fbm(x * 0.07, z * 0.07, 4, 6)) * 0.75;
    return [c * (1 + frost * 0.9), c * (1 + frost * 1.0), c * 0.97 * (1 + frost * 1.2)];
  });
  const pad = new THREE.Mesh(padGeo, mats.ground);
  pad.receiveShadow = true;
  pad.renderOrder = -10;
  scene.add(pad);

  const snowGeo = new THREE.CircleGeometry(440, 72);
  snowGeo.rotateX(-Math.PI / 2);
  const snow = new THREE.Mesh(snowGeo, mats.snow);
  snow.position.y = -0.04;
  snow.receiveShadow = true;
  scene.add(snow);

  scene.add(createMountains(mats.mountain, sunDir));
  scene.add(createTrees(mats.tree));
}
