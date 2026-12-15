// Sky, sun (the only shadow-casting light), ambient light, fog and the
// image-based-lighting environment generated from the sky itself.
//
// The procedural sky (atmosphere + clouds) is expensive per pixel, so it is
// rendered once into an HDR cube map at load time and used as a static background.

import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';

const SHADOW_EXTENT = 50; // half-size of the shadowed area around the player (m)

/** Defaults: the clear, cold afternoon of the mountain outpost. Maps override any of these. */
export const DEFAULT_SKY = {
  elevation: 24, // sun, degrees above the horizon
  azimuth: 235, // sun, degrees clockwise from north (-Z)
  turbidity: 3,
  rayleigh: 1.5,
  mieCoefficient: 0.003,
  mieDirectionalG: 0.82,
  cloudCoverage: 0.3,
  cloudDensity: 0.5,
  cloudElevation: 0.5,
  sunColor: 0xffdcb2,
  sunIntensity: 5.2,
  hemiSky: 0xa9c6ee,
  hemiGround: 0x5a4d40,
  hemiIntensity: 0.55,
  environmentIntensity: 0.5,
  fogColor: 0x9fb4cc,
  fogDensity: 0.00085,
  exposure: 0.5,
};

export function createSky(scene, renderer, settings = {}) {
  const cfg = { ...DEFAULT_SKY, ...settings };
  renderer.toneMappingExposure = cfg.exposure;
  const el = THREE.MathUtils.degToRad(cfg.elevation);
  const az = THREE.MathUtils.degToRad(cfg.azimuth);
  const sunDir = new THREE.Vector3(
    Math.sin(az) * Math.cos(el),
    Math.sin(el),
    -Math.cos(az) * Math.cos(el),
  ).normalize();

  const sky = new Sky();
  sky.scale.setScalar(2500);
  // The physical sun disc is tens of thousands of times brighter than the sky;
  // clamp it so bloom gives a glow instead of washing out the whole screen.
  sky.material.fragmentShader = sky.material.fragmentShader.replace(
    'gl_FragColor = vec4( texColor, 1.0 );',
    'gl_FragColor = vec4( min( texColor, vec3( 24.0 ) ), 1.0 );',
  );
  const u = sky.material.uniforms;
  u.turbidity.value = cfg.turbidity;
  u.rayleigh.value = cfg.rayleigh;
  u.mieCoefficient.value = cfg.mieCoefficient;
  u.mieDirectionalG.value = cfg.mieDirectionalG;
  u.sunPosition.value.copy(sunDir);
  u.cloudCoverage.value = cfg.cloudCoverage;
  u.cloudDensity.value = cfg.cloudDensity;
  u.cloudElevation.value = cfg.cloudElevation;

  const bakeScene = new THREE.Scene();
  bakeScene.add(sky);

  // Environment map for PBR reflections / ambient, rendered without the sun disc
  // (the disc is so bright it would cause sparkling artefacts).
  const pmrem = new THREE.PMREMGenerator(renderer);
  u.showSunDisc.value = 0;
  const envTarget = pmrem.fromScene(bakeScene, 0, 0.1, 5000);
  pmrem.dispose();
  scene.environment = envTarget.texture;
  scene.environmentIntensity = cfg.environmentIntensity;

  // Static HDR background, with the sun disc so bloom can pick it up.
  u.showSunDisc.value = 1;
  const cubeTarget = new THREE.WebGLCubeRenderTarget(1024, { type: THREE.HalfFloatType });
  const cubeCamera = new THREE.CubeCamera(1, 5000, cubeTarget);
  cubeCamera.update(renderer, bakeScene);
  scene.background = cubeTarget.texture;
  sky.geometry.dispose();
  sky.material.dispose();

  const sun = new THREE.DirectionalLight(cfg.sunColor, cfg.sunIntensity);
  sun.castShadow = true;
  const cam = sun.shadow.camera;
  cam.left = -SHADOW_EXTENT; cam.right = SHADOW_EXTENT;
  cam.top = SHADOW_EXTENT; cam.bottom = -SHADOW_EXTENT;
  cam.near = 1; cam.far = 300;
  cam.updateProjectionMatrix();
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.05;
  scene.add(sun, sun.target);

  const hemi = new THREE.HemisphereLight(cfg.hemiSky, cfg.hemiGround, cfg.hemiIntensity);
  scene.add(hemi);

  scene.fog = new THREE.FogExp2(cfg.fogColor, cfg.fogDensity);

  // Keep the shadow frustum centred near the player, snapped to shadow-map texels
  // so shadow edges do not shimmer while moving.
  const lightQuat = new THREE.Quaternion().setFromRotationMatrix(
    new THREE.Matrix4().lookAt(sunDir, new THREE.Vector3(), new THREE.Vector3(0, 1, 0)),
  );
  const invLightQuat = lightQuat.clone().invert();
  let texel = 1;
  const v = new THREE.Vector3();

  function setShadowMapSize(size) {
    texel = (2 * SHADOW_EXTENT) / size;
    if (sun.shadow.mapSize.x === size) return;
    sun.shadow.mapSize.set(size, size);
    if (sun.shadow.map) {
      sun.shadow.map.dispose();
      sun.shadow.map = null;
    }
  }
  setShadowMapSize(2048);

  function updateShadow(center) {
    v.copy(center).applyQuaternion(invLightQuat);
    v.x = Math.round(v.x / texel) * texel;
    v.y = Math.round(v.y / texel) * texel;
    v.applyQuaternion(lightQuat);
    sun.target.position.copy(v);
    sun.position.copy(v).addScaledVector(sunDir, 140);
  }
  updateShadow(new THREE.Vector3());

  return {
    sun, hemi, sunDir, sunIntensity: cfg.sunIntensity, environment: envTarget.texture, updateShadow, setShadowMapSize,
  };
}
