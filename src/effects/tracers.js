// Bullet visuals: tracers, impact decals, impact sparks and pooled flash lights.
// Everything is pooled so firing never allocates meshes or changes light counts
// (changing the number of lights would force shader recompiles).

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const MAX_TRACERS = 48;
const MAX_DECALS = 120;
const MAX_SPARKS = 12;
const TRACER_SPEED = 260;
const TRACER_LENGTH = 7;

const _z = new THREE.Vector3(0, 0, 1);
const _v = new THREE.Vector3();
const _dummy = new THREE.Object3D();
const _q = new THREE.Quaternion();

function tracerTexture() {
  const c = document.createElement('canvas');
  c.width = 16; c.height = 64;
  const g = c.getContext('2d');
  const img = g.createImageData(16, 64);
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 16; x++) {
      const across = 1 - Math.abs((x + 0.5) / 16 - 0.5) * 2; // 0 edge .. 1 centre
      const along = y / 63; // canvas top = tail, bottom = head
      const a = Math.pow(across, 1.5) * Math.pow(along, 1.6);
      const i = (y * 16 + x) * 4;
      img.data[i] = 255; img.data[i + 1] = 255; img.data[i + 2] = 255; img.data[i + 3] = a * 255;
    }
  }
  g.putImageData(img, 0, 0);
  return new THREE.CanvasTexture(c);
}

function holeTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(8,8,8,0.95)');
  grad.addColorStop(0.22, 'rgba(14,13,12,0.9)');
  grad.addColorStop(0.36, 'rgba(60,56,50,0.55)');
  grad.addColorStop(0.7, 'rgba(40,38,34,0.2)');
  grad.addColorStop(1, 'rgba(30,30,30,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  g.strokeStyle = 'rgba(10,10,10,0.5)';
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + Math.sin(i * 12.9) * 0.4;
    const r = 12 + (Math.sin(i * 78.2) * 0.5 + 0.5) * 12;
    g.lineWidth = 1 + (i % 2);
    g.beginPath();
    g.moveTo(32 + Math.cos(a) * 6, 32 + Math.sin(a) * 6);
    g.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function sparkTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.2, 'rgba(255,230,170,0.7)');
  grad.addColorStop(1, 'rgba(255,160,60,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export class Tracers {
  constructor(game) {
    this.game = game;
    const scene = game.scene;

    // ---- tracers: two crossed quads stretched behind the bullet head
    const a = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0, -0.5);
    const b = a.clone().rotateZ(Math.PI / 2);
    const tracerGeo = mergeGeometries([a, b]);
    const tex = tracerTexture();
    const makeMat = (color) => new THREE.MeshBasicMaterial({
      map: tex, color, transparent: true, blending: THREE.AdditiveBlending,
      depthWrite: false, side: THREE.DoubleSide, fog: false,
    });
    this.matPlayer = makeMat(new THREE.Color(11, 7.5, 3.2));
    this.matEnemy = makeMat(new THREE.Color(12, 4, 2.2));
    this.tracers = [];
    for (let i = 0; i < MAX_TRACERS; i++) {
      const mesh = new THREE.Mesh(tracerGeo, this.matPlayer);
      mesh.visible = false;
      mesh.frustumCulled = false;
      scene.add(mesh);
      this.tracers.push({ mesh, from: new THREE.Vector3(), dir: new THREE.Vector3(), dist: 0, travelled: 0, active: false });
    }
    this.nextTracer = 0;

    // ---- bullet-hole decals: one instanced mesh used as a ring buffer
    this.decals = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshStandardMaterial({
        map: holeTexture(), transparent: true, depthWrite: false, roughness: 1,
        polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
      }),
      MAX_DECALS,
    );
    this.decals.count = 0;
    this.decals.frustumCulled = false;
    this.decals.receiveShadow = true;
    this.decals.renderOrder = -2;
    scene.add(this.decals);
    this.nextDecal = 0;

    // ---- impact sparks
    const sparkMat = new THREE.SpriteMaterial({
      map: sparkTexture(), color: new THREE.Color(12, 7.5, 3.4), transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    });
    this.sparks = [];
    for (let i = 0; i < MAX_SPARKS; i++) {
      const sprite = new THREE.Sprite(sparkMat);
      sprite.visible = false;
      scene.add(sprite);
      this.sparks.push({ sprite, life: 0 });
    }
    this.nextSpark = 0;

    // ---- short-lived point light (muzzle flashes), shared by all shooters
    this.lights = [];
    for (let i = 0; i < 1; i++) {
      const light = new THREE.PointLight(0xffb060, 0, 16, 2);
      scene.add(light);
      this.lights.push(light);
    }
    this.nextLight = 0;
  }

  /** Show / hide every pooled object so shaders can be compiled before the first shot. */
  setPrewarm(on) {
    for (const t of this.tracers) t.mesh.visible = on;
    for (const s of this.sparks) s.sprite.visible = on;
    this.tracers[0].mesh.material = this.matPlayer;
    this.tracers[1].mesh.material = this.matEnemy;
    this.decals.count = on ? 1 : 0;
  }

  reset() {
    this.decals.count = 0;
    this.nextDecal = 0;
    for (const t of this.tracers) { t.active = false; t.mesh.visible = false; }
    for (const s of this.sparks) { s.life = 0; s.sprite.visible = false; }
  }

  tracer(from, to, enemy = false) {
    const t = this.tracers[this.nextTracer];
    this.nextTracer = (this.nextTracer + 1) % MAX_TRACERS;
    t.from.copy(from);
    t.dir.copy(to).sub(from);
    t.dist = t.dir.length();
    t.active = false;
    t.mesh.visible = false;
    if (t.dist < 1.5) return;
    t.dir.divideScalar(t.dist);
    t.travelled = enemy ? 0 : 1.2;
    t.enemy = enemy;
    t.active = true;
    if (enemy) {
      // Stop incoming tracers short of the camera; a glowing quad passing
      // through the near plane would flood the whole screen.
      const cam = this.game.camera.position;
      const along = _v.subVectors(cam, t.from).dot(t.dir);
      if (along > 0 && along < t.dist + 1) {
        const closest = _v.copy(t.from).addScaledVector(t.dir, along).distanceTo(cam);
        if (closest < 2.5) t.dist = Math.min(t.dist, Math.max(0, along - 3));
      }
      if (t.dist < 1.5) { t.active = false; return; }
    }
    t.mesh.material = enemy ? this.matEnemy : this.matPlayer;
    t.mesh.quaternion.setFromUnitVectors(_z, t.dir);
    t.mesh.visible = false; // shown on the next update once it has a length
  }

  /** Decal + spark where a bullet hit the world. */
  impact(hit) {
    if (!(hit.collider && hit.collider.noDecal)) {
      const size = 0.1 + Math.random() * 0.06;
      _dummy.position.copy(hit.point).addScaledVector(hit.normal, 0.008);
      _dummy.quaternion.setFromUnitVectors(_z, hit.normal);
      _q.setFromAxisAngle(_z, Math.random() * Math.PI * 2);
      _dummy.quaternion.multiply(_q);
      _dummy.scale.set(size, size, size);
      _dummy.updateMatrix();
      this.decals.setMatrixAt(this.nextDecal, _dummy.matrix);
      this.decals.instanceMatrix.needsUpdate = true;
      this.nextDecal = (this.nextDecal + 1) % MAX_DECALS;
      this.decals.count = Math.min(MAX_DECALS, this.decals.count + 1);
    }
    this.spark(hit.point, hit.normal, hit.material === 'metal' ? 0.5 : 0.28);
    if (this.game.particles) this.game.particles.bulletImpact(hit.point, hit.normal, hit.material);
  }

  spark(point, normal, size = 0.3) {
    const s = this.sparks[this.nextSpark];
    this.nextSpark = (this.nextSpark + 1) % MAX_SPARKS;
    s.sprite.position.copy(point);
    if (normal) s.sprite.position.addScaledVector(normal, 0.04);
    s.sprite.scale.setScalar(size * (0.8 + Math.random() * 0.5));
    s.sprite.visible = true;
    s.life = 0.07;
  }

  flashLight(position, intensity = 40, color = 0xffb060) {
    const light = this.lights[this.nextLight];
    this.nextLight = (this.nextLight + 1) % this.lights.length;
    light.position.copy(position);
    light.color.set(color);
    light.intensity = intensity;
  }

  update(dt) {
    for (const t of this.tracers) {
      if (!t.active) continue;
      t.travelled += TRACER_SPEED * dt;
      const head = Math.min(t.travelled, t.dist);
      const tail = Math.max(0, t.travelled - TRACER_LENGTH);
      if (tail >= t.dist) {
        t.active = false;
        t.mesh.visible = false;
        continue;
      }
      t.mesh.position.copy(t.from).addScaledVector(t.dir, head);
      t.mesh.scale.set(0.045, 0.045, Math.max(0.01, head - tail));
      t.mesh.visible = true;
    }
    for (const s of this.sparks) {
      if (s.life <= 0) continue;
      s.life -= dt;
      if (s.life <= 0) s.sprite.visible = false;
    }
    const fade = Math.exp(-38 * dt);
    for (const light of this.lights) light.intensity = light.intensity < 0.05 ? 0 : light.intensity * fade;
  }
}
