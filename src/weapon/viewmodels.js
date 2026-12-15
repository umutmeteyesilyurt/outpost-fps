// Procedural first-person models for the six weapons. Every model points down -Z
// with its origin at the receiver. Static parts are merged into one mesh per
// material; parts that animate (magazine, slide, pump, bolt, rocket) stay separate.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const AXIS_Z = new THREE.Vector3(0, 0, 1);

/** Collects primitive shapes per material and merges each bucket into one mesh. */
class Parts {
  constructor() {
    this.buckets = new Map();
  }

  _add(mat, geo) {
    if (!this.buckets.has(mat)) this.buckets.set(mat, []);
    this.buckets.get(mat).push(geo);
    return this;
  }

  box(mat, sx, sy, sz, x, y, z, rx = 0, rz = 0) {
    const g = new THREE.BoxGeometry(sx, sy, sz);
    if (rx) g.rotateX(rx);
    if (rz) g.rotateZ(rz);
    return this._add(mat, g.translate(x, y, z));
  }

  /** Cylinder along Z. `r` is the radius at the muzzle end, `rRear` at the other end. */
  cyl(mat, r, len, x, y, z, seg = 12, rRear = r) {
    return this._add(mat, new THREE.CylinderGeometry(rRear, r, len, seg).rotateX(Math.PI / 2).translate(x, y, z));
  }

  limb(mat, from, to, thick) {
    const d = to.clone().sub(from);
    const g = new THREE.BoxGeometry(thick, thick, d.length());
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(AXIS_Z, d.clone().normalize()));
    return this._add(mat, g.translate((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2));
  }

  build(parent = new THREE.Group()) {
    for (const [mat, geos] of this.buckets) parent.add(new THREE.Mesh(mergeGeometries(geos), mat));
    return parent;
  }
}

function materials() {
  const std = (o) => new THREE.MeshStandardMaterial(o);
  return {
    metal: std({ color: 0x17191c, roughness: 0.55, metalness: 0.6 }),
    polymer: std({ color: 0x23262a, roughness: 0.72, metalness: 0.1 }),
    tan: std({ color: 0x4b4636, roughness: 0.8, metalness: 0.05 }),
    wood: std({ color: 0x4a3120, roughness: 0.7 }),
    woodRed: std({ color: 0x6a3519, roughness: 0.55, metalness: 0.02 }), // varnished AK furniture
    olive: std({ color: 0x3e4730, roughness: 0.65, metalness: 0.25 }),
    brass: std({ color: 0xb08a3a, roughness: 0.4, metalness: 0.9 }),
    glove: std({ color: 0x262824, roughness: 0.92 }),
    sleeve: std({ color: 0x353b2a, roughness: 0.96 }),
  };
}

function muzzleAt(group, x, y, z) {
  const m = new THREE.Object3D();
  m.position.set(x, y, z);
  group.add(m);
  return m;
}

// ---------------------------------------------------------------------- rifle

function rifle(m) {
  const p = new Parts();
  p.box(m.metal, 0.05, 0.07, 0.26, 0, 0, 0); // receiver
  p.box(m.metal, 0.052, 0.02, 0.1, 0, -0.04, -0.05); // magazine well
  p.box(m.tan, 0.054, 0.058, 0.27, 0, 0.004, -0.262); // handguard
  for (let i = 0; i < 5; i++) p.box(m.metal, 0.056, 0.012, 0.022, 0, 0.006, -0.16 - i * 0.05); // vents
  p.cyl(m.metal, 0.0105, 0.2, 0, 0.01, -0.49); // barrel
  p.cyl(m.metal, 0.016, 0.065, 0, 0.01, -0.615, 10); // muzzle brake
  p.cyl(m.metal, 0.014, 0.03, 0, 0.01, -0.41, 8); // gas block
  p.box(m.metal, 0.022, 0.014, 0.46, 0, 0.042, -0.14); // top rail
  p.box(m.metal, 0.01, 0.022, 0.012, 0, 0.058, -0.36); // front sight (folded low)
  p.box(m.polymer, 0.036, 0.05, 0.2, 0, -0.004, 0.225); // buffer tube
  p.box(m.tan, 0.046, 0.085, 0.13, 0, -0.022, 0.27); // stock body
  p.box(m.polymer, 0.048, 0.125, 0.03, 0, -0.03, 0.345); // butt pad
  p.box(m.tan, 0.036, 0.1, 0.046, 0, -0.078, 0.085, 0.32); // pistol grip
  p.box(m.metal, 0.01, 0.006, 0.07, 0, -0.058, 0.03); // trigger guard
  p.box(m.metal, 0.006, 0.02, 0.008, 0, -0.045, 0.045, 0.3); // trigger
  p.box(m.metal, 0.012, 0.012, 0.05, 0.03, 0.012, 0.06); // charging handle

  // Reflex sight: base and frame (lens and dot are added below).
  p.box(m.metal, 0.034, 0.018, 0.064, 0, 0.056, -0.03);
  p.box(m.metal, 0.0045, 0.046, 0.034, -0.0215, 0.0855, -0.03);
  p.box(m.metal, 0.0045, 0.046, 0.034, 0.0215, 0.0855, -0.03);
  p.box(m.metal, 0.0475, 0.0045, 0.034, 0, 0.1085, -0.03);

  // Hands and forearms
  p.box(m.glove, 0.072, 0.05, 0.1, 0, -0.045, -0.27);
  p.limb(m.sleeve, V(-0.01, -0.06, -0.25), V(-0.21, -0.23, 0.08), 0.078);
  p.box(m.glove, 0.058, 0.095, 0.062, 0.002, -0.08, 0.088, 0.32);
  p.limb(m.sleeve, V(0.012, -0.105, 0.105), V(0.15, -0.25, 0.42), 0.08);
  const group = p.build();

  const sightY = 0.0845; // height of the red-dot axis above the origin
  const lens = new THREE.Mesh(
    new THREE.PlaneGeometry(0.039, 0.042),
    new THREE.MeshBasicMaterial({ color: 0x7fb0d0, transparent: true, opacity: 0.09, depthWrite: false }),
  );
  lens.position.set(0, 0.0855, -0.03);
  const dot = new THREE.Mesh(
    new THREE.CircleGeometry(0.0014, 12),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(11, 0.5, 0.35), depthWrite: false }),
  );
  dot.position.set(0, sightY, -0.0295);
  dot.renderOrder = 2;
  group.add(lens, dot);

  const mag = new Parts().box(m.metal, 0.03, 0.17, 0.058, 0, 0, 0, -0.16).build();
  mag.position.set(0, -0.118, -0.062);
  group.add(mag);

  return {
    group, mag, magBaseY: -0.118, magDrop: 0.2,
    muzzle: muzzleAt(group, 0, 0.01, -0.66),
    hip: V(0.17, -0.2, -0.46), ads: V(0, -sightY, -0.28),
    eject: V(0.05, 0.02, 0.02),
  };
}

// --------------------------------------------------------------------- pistol

function pistol(m) {
  const p = new Parts();
  p.box(m.polymer, 0.027, 0.018, 0.15, 0, 0, -0.04); // frame / dust cover
  p.box(m.polymer, 0.03, 0.105, 0.048, 0, -0.058, 0.05, 0.22); // grip
  p.box(m.polymer, 0.008, 0.005, 0.055, 0, -0.03, -0.005); // trigger guard
  p.box(m.polymer, 0.008, 0.024, 0.005, 0, -0.02, -0.032);
  p.box(m.metal, 0.005, 0.016, 0.006, 0, -0.016, 0, 0.3); // trigger
  p.cyl(m.metal, 0.0065, 0.03, 0, 0.022, -0.118, 10); // barrel (shows when the slide is back)

  p.box(m.glove, 0.056, 0.09, 0.064, 0.004, -0.058, 0.052, 0.22); // right hand
  p.box(m.glove, 0.05, 0.06, 0.07, -0.022, -0.066, 0.03, 0.1); // left hand, cupping
  p.limb(m.sleeve, V(0.012, -0.085, 0.085), V(0.13, -0.2, 0.42), 0.078);
  p.limb(m.sleeve, V(-0.03, -0.09, 0.06), V(-0.22, -0.2, 0.36), 0.076);
  const group = p.build();

  const s = new Parts();
  s.box(m.metal, 0.029, 0.03, 0.2, 0, 0.024, -0.03);
  s.box(m.metal, 0.004, 0.007, 0.006, 0, 0.0425, -0.118); // front sight
  s.box(m.metal, 0.005, 0.007, 0.006, -0.008, 0.0425, 0.06); // rear sight
  s.box(m.metal, 0.005, 0.007, 0.006, 0.008, 0.0425, 0.06);
  for (let i = 0; i < 5; i++) s.box(m.polymer, 0.0305, 0.02, 0.003, 0, 0.026, 0.03 + i * 0.008); // serrations
  const slide = s.build();
  group.add(slide);

  const mag = new Parts().box(m.metal, 0.022, 0.1, 0.034, 0, 0, 0, 0.22).build();
  mag.position.set(0, -0.062, 0.051);
  group.add(mag);

  return {
    group, mag, magBaseY: -0.062, magDrop: 0.16, slide,
    muzzle: muzzleAt(group, 0, 0.022, -0.14),
    hip: V(0.105, -0.15, -0.4), ads: V(0, -0.046, -0.33),
    eject: V(0.03, 0.03, 0.02),
  };
}

// -------------------------------------------------------------------- shotgun

function shotgun(m) {
  const p = new Parts();
  p.box(m.metal, 0.044, 0.064, 0.25, 0, 0, 0); // receiver
  p.cyl(m.metal, 0.0125, 0.54, 0, 0.016, -0.395); // barrel
  p.cyl(m.metal, 0.0125, 0.42, 0, -0.014, -0.335); // magazine tube
  p.cyl(m.metal, 0.0145, 0.018, 0, -0.014, -0.553, 10); // tube cap
  p.box(m.metal, 0.012, 0.05, 0.014, 0, 0.001, -0.5); // barrel clamp
  p.box(m.brass, 0.005, 0.007, 0.005, 0, 0.032, -0.655); // bead sight
  p.box(m.metal, 0.014, 0.006, 0.2, 0, 0.034, 0); // top rib
  p.box(m.polymer, 0.03, 0.006, 0.09, 0, -0.034, -0.05); // loading port
  p.box(m.wood, 0.04, 0.062, 0.2, 0, -0.022, 0.215, -0.14); // stock
  p.box(m.polymer, 0.042, 0.105, 0.022, 0, -0.04, 0.318, -0.14); // butt pad
  p.box(m.wood, 0.036, 0.075, 0.05, 0, -0.058, 0.115, 0.55); // grip
  p.box(m.metal, 0.009, 0.005, 0.07, 0, -0.05, 0.05); // trigger guard
  p.box(m.metal, 0.005, 0.018, 0.007, 0, -0.04, 0.062, 0.3); // trigger

  p.box(m.glove, 0.056, 0.085, 0.062, 0.003, -0.06, 0.118, 0.5); // right hand
  p.limb(m.sleeve, V(0.012, -0.09, 0.14), V(0.15, -0.24, 0.44), 0.08);
  const group = p.build();

  // The fore-end slides back to cycle the action and carries the left hand.
  const f = new Parts();
  f.box(m.wood, 0.048, 0.044, 0.17, 0, -0.016, 0);
  for (let i = 0; i < 6; i++) f.box(m.polymer, 0.05, 0.036, 0.006, 0, -0.016, -0.06 + i * 0.024);
  f.box(m.glove, 0.07, 0.05, 0.1, -0.002, -0.036, 0);
  f.limb(m.sleeve, V(-0.012, -0.05, 0.02), V(-0.21, -0.22, 0.36), 0.078);
  const pump = f.build();
  pump.position.set(0, 0, -0.3);
  group.add(pump);

  return {
    group, pump, pumpBaseZ: -0.3,
    muzzle: muzzleAt(group, 0, 0.016, -0.67),
    hip: V(0.165, -0.19, -0.42), ads: V(0, -0.04, -0.3),
    eject: V(0.045, 0.01, 0),
  };
}

// --------------------------------------------------------------------- sniper

function sniper(m) {
  const p = new Parts();
  p.box(m.metal, 0.038, 0.044, 0.24, 0, 0.004, 0); // action
  p.cyl(m.metal, 0.0095, 0.6, 0, 0.008, -0.42, 12, 0.0135); // tapered barrel
  p.cyl(m.metal, 0.017, 0.06, 0, 0.008, -0.745, 10); // muzzle brake
  p.box(m.metal, 0.036, 0.008, 0.012, 0, 0.008, -0.735);
  p.box(m.tan, 0.046, 0.04, 0.32, 0, -0.026, -0.2); // fore-end
  p.box(m.tan, 0.046, 0.055, 0.22, 0, -0.03, 0.03); // body
  p.box(m.tan, 0.04, 0.085, 0.2, 0, -0.03, 0.25); // buttstock
  p.box(m.polymer, 0.036, 0.022, 0.13, 0, 0.024, 0.24); // cheek riser
  p.box(m.polymer, 0.042, 0.12, 0.022, 0, -0.034, 0.36); // butt pad
  p.box(m.tan, 0.034, 0.095, 0.046, 0, -0.088, 0.09, 0.3); // grip
  p.box(m.metal, 0.009, 0.005, 0.06, 0, -0.062, 0.035); // trigger guard
  p.box(m.metal, 0.005, 0.018, 0.007, 0, -0.05, 0.045, 0.3); // trigger

  // Telescopic sight
  const sightY = 0.068;
  p.box(m.metal, 0.02, 0.022, 0.03, 0, 0.038, -0.07);
  p.box(m.metal, 0.02, 0.022, 0.03, 0, 0.038, 0.05);
  p.cyl(m.metal, 0.0155, 0.26, 0, sightY, -0.01, 14); // main tube
  p.cyl(m.metal, 0.026, 0.085, 0, sightY, -0.18, 14, 0.0165); // objective bell
  p.cyl(m.metal, 0.0165, 0.07, 0, sightY, 0.15, 14, 0.021); // eyepiece
  p.box(m.metal, 0.022, 0.02, 0.022, 0, 0.09, -0.01); // elevation turret
  p.box(m.metal, 0.02, 0.022, 0.022, 0.024, sightY, -0.01); // windage turret

  // Bipod, folded forward under the fore-end
  p.cyl(m.metal, 0.005, 0.2, -0.016, -0.052, -0.3, 6);
  p.cyl(m.metal, 0.005, 0.2, 0.016, -0.052, -0.3, 6);

  p.box(m.glove, 0.072, 0.046, 0.1, 0, -0.058, -0.2);
  p.limb(m.sleeve, V(-0.012, -0.07, -0.18), V(-0.21, -0.24, 0.12), 0.078);
  p.box(m.glove, 0.056, 0.09, 0.062, 0.002, -0.09, 0.094, 0.3);
  p.limb(m.sleeve, V(0.012, -0.115, 0.11), V(0.15, -0.26, 0.43), 0.08);
  const group = p.build();

  const glass = new THREE.MeshBasicMaterial({ color: 0x0b1420 });
  const eyeLens = new THREE.Mesh(new THREE.CircleGeometry(0.0195, 16), glass);
  eyeLens.position.set(0, sightY, 0.1852);
  const frontLens = new THREE.Mesh(new THREE.CircleGeometry(0.0245, 16), glass);
  frontLens.position.set(0, sightY, -0.2227);
  frontLens.rotation.y = Math.PI;
  group.add(eyeLens, frontLens);

  // Bolt: lifts, slides back, forward and locks down again.
  const b = new Parts();
  b.cyl(m.metal, 0.008, 0.07, 0, 0, 0, 8);
  b.box(m.metal, 0.034, 0.008, 0.008, 0.02, -0.005, 0.02, 0, -0.45);
  b.box(m.polymer, 0.016, 0.016, 0.016, 0.037, -0.014, 0.02);
  const bolt = b.build();
  bolt.position.set(0.012, 0.012, 0.09);
  group.add(bolt);

  const mag = new Parts().box(m.metal, 0.03, 0.055, 0.075, 0, 0, 0).build();
  mag.position.set(0, -0.08, -0.03);
  group.add(mag);

  return {
    group, mag, magBaseY: -0.08, magDrop: 0.16, bolt, boltBaseZ: 0.09,
    muzzle: muzzleAt(group, 0, 0.008, -0.78),
    hip: V(0.17, -0.2, -0.44), ads: V(0, -sightY, -0.2),
    eject: V(0.045, 0.02, 0.06),
  };
}

// ---------------------------------------------------------------------- AK-47

function ak47(m) {
  const p = new Parts();
  p.box(m.metal, 0.046, 0.058, 0.28, 0, 0, 0); // receiver
  p.box(m.metal, 0.042, 0.016, 0.25, 0, 0.035, 0.012); // dust cover
  p.box(m.metal, 0.004, 0.012, 0.11, 0.025, -0.002, 0.005); // selector lever
  p.box(m.metal, 0.03, 0.012, 0.012, 0.034, 0.014, 0.075); // charging handle

  // Rear sight block and leaf
  p.box(m.metal, 0.03, 0.022, 0.04, 0, 0.034, -0.16);
  p.box(m.metal, 0.006, 0.01, 0.045, -0.008, 0.049, -0.15);
  p.box(m.metal, 0.006, 0.01, 0.045, 0.008, 0.049, -0.15);

  // Wooden handguard (lower) and gas-tube cover (upper)
  p.box(m.woodRed, 0.054, 0.05, 0.2, 0, -0.006, -0.28);
  for (let i = 0; i < 3; i++) p.box(m.wood, 0.056, 0.006, 0.12, 0, -0.016 + i * 0.012, -0.28); // finger grooves
  p.box(m.woodRed, 0.038, 0.026, 0.17, 0, 0.036, -0.27);
  p.cyl(m.metal, 0.0085, 0.08, 0, 0.036, -0.395, 8); // gas tube

  p.cyl(m.metal, 0.0105, 0.3, 0, 0.006, -0.5); // barrel
  p.box(m.metal, 0.024, 0.05, 0.03, 0, 0.02, -0.435); // gas block
  p.box(m.metal, 0.022, 0.022, 0.03, 0, 0.018, -0.6); // front sight base
  p.box(m.metal, 0.004, 0.034, 0.004, 0, 0.04, -0.6); // front sight post (tip on the sight line)
  p.box(m.metal, 0.003, 0.03, 0.01, -0.012, 0.04, -0.6); // protective ears
  p.box(m.metal, 0.003, 0.03, 0.01, 0.012, 0.04, -0.6);
  p.cyl(m.metal, 0.0135, 0.05, 0, 0.006, -0.675, 10); // slant brake

  // Wooden stock, dropping toward the shoulder, with a steel butt plate
  p.box(m.woodRed, 0.04, 0.062, 0.25, 0, -0.035, 0.26, 0.13);
  p.box(m.woodRed, 0.04, 0.03, 0.1, 0, -0.068, 0.32, 0.36); // the stock's lower line
  p.box(m.metal, 0.044, 0.11, 0.016, 0, -0.06, 0.39, 0.13);
  p.box(m.woodRed, 0.034, 0.095, 0.044, 0, -0.075, 0.085, 0.32); // pistol grip
  p.box(m.metal, 0.01, 0.006, 0.075, 0, -0.054, 0.025); // trigger guard
  p.box(m.metal, 0.006, 0.02, 0.008, 0, -0.042, 0.04, 0.3); // trigger

  // Hands and forearms
  p.box(m.glove, 0.072, 0.05, 0.1, 0, -0.045, -0.29);
  p.limb(m.sleeve, V(-0.01, -0.06, -0.27), V(-0.21, -0.23, 0.08), 0.078);
  p.box(m.glove, 0.058, 0.095, 0.062, 0.002, -0.08, 0.088, 0.32);
  p.limb(m.sleeve, V(0.012, -0.105, 0.105), V(0.15, -0.25, 0.42), 0.08);
  const group = p.build();

  // Curved 30-round magazine, built down from its top in segments that bend forward.
  const mp = new Parts();
  let y = 0, z = 0;
  const seg = 0.032;
  for (let i = 0; i < 6; i++) {
    const a = 0.12 + i * 0.085;
    const yc = y - (seg / 2) * Math.cos(a), zc = z - (seg / 2) * Math.sin(a);
    mp.box(m.metal, 0.028, seg + 0.004, 0.058, 0, yc, zc, a);
    if (i % 2 === 1) mp.box(m.polymer, 0.03, 0.006, 0.05, 0, yc, zc, a); // stamped rib
    y -= seg * Math.cos(a);
    z -= seg * Math.sin(a);
  }
  const mag = mp.build();
  mag.position.set(0, -0.028, -0.072);
  group.add(mag);

  const sightY = 0.057; // front post tip; the rear notch sits just below the eye line
  return {
    group, mag, magBaseY: -0.028, magDrop: 0.22,
    muzzle: muzzleAt(group, 0, 0.006, -0.705),
    hip: V(0.17, -0.2, -0.46), ads: V(0, -sightY, -0.3),
    eject: V(0.05, 0.02, 0.02),
  };
}

// ------------------------------------------------------------------------ RPG

function rpg(m) {
  const p = new Parts();
  p.cyl(m.olive, 0.032, 0.86, 0, 0, 0.06); // launch tube
  p.cyl(m.wood, 0.039, 0.3, 0, 0, 0.0, 14); // wooden heat guard
  for (let i = 0; i < 3; i++) p.cyl(m.metal, 0.041, 0.012, 0, 0, -0.14 + i * 0.14, 14); // bands
  p.cyl(m.metal, 0.036, 0.035, 0, 0, -0.36, 14); // muzzle ring
  p.cyl(m.metal, 0.034, 0.16, 0, 0, 0.56, 14, 0.06); // flared venturi
  p.box(m.polymer, 0.034, 0.1, 0.045, 0, -0.08, 0.07, 0.3); // trigger grip
  p.box(m.metal, 0.01, 0.006, 0.07, 0, -0.045, 0.02); // trigger guard
  p.box(m.metal, 0.006, 0.02, 0.008, 0, -0.04, 0.03, 0.3);
  p.box(m.polymer, 0.03, 0.09, 0.04, 0, -0.075, -0.16, 0.15); // fore grip

  // Iron sights on top of the tube
  const sightY = 0.06;
  p.box(m.metal, 0.012, 0.03, 0.012, 0, 0.042, -0.3); // front sight
  p.box(m.metal, 0.003, 0.012, 0.004, 0, sightY - 0.006, -0.3);
  p.box(m.metal, 0.034, 0.016, 0.014, 0, 0.038, 0.05); // rear sight base
  p.box(m.metal, 0.008, 0.016, 0.006, -0.011, 0.052, 0.05);
  p.box(m.metal, 0.008, 0.016, 0.006, 0.011, 0.052, 0.05);

  p.box(m.glove, 0.058, 0.09, 0.062, 0.002, -0.08, 0.075, 0.3);
  p.limb(m.sleeve, V(0.012, -0.105, 0.09), V(0.15, -0.25, 0.42), 0.08);
  p.box(m.glove, 0.06, 0.085, 0.062, -0.004, -0.075, -0.16, 0.15);
  p.limb(m.sleeve, V(-0.01, -0.1, -0.15), V(-0.21, -0.26, 0.16), 0.078);
  const group = p.build();

  // The loaded rocket: warhead sticks out of the muzzle, slides in from the front on reload.
  const r = new Parts();
  r.cyl(m.olive, 0.045, 0.13, 0, 0, -0.08, 14); // warhead body
  r.cyl(m.olive, 0.007, 0.13, 0, 0, -0.21, 14, 0.045); // nose cone
  r.cyl(m.metal, 0.009, 0.02, 0, 0, -0.282, 8); // fuze tip
  r.cyl(m.polymer, 0.026, 0.05, 0, 0, 0.005, 12, 0.045); // tapering rear
  r.cyl(m.metal, 0.02, 0.1, 0, 0, 0.07, 10); // motor (inside the tube)
  const rocket = r.build();
  rocket.position.set(0, 0, -0.36);
  group.add(rocket);

  return {
    group, rocket, rocketBaseZ: -0.36,
    muzzle: muzzleAt(group, 0, 0, -0.39),
    hip: V(0.17, -0.15, -0.36), ads: V(0, -sightY, -0.24),
    eject: V(0, 0, 0),
  };
}

export function buildViewModels() {
  const m = materials();
  return {
    rifle: rifle(m), pistol: pistol(m), shotgun: shotgun(m), sniper: sniper(m),
    ak47: ak47(m), rpg: rpg(m),
  };
}
