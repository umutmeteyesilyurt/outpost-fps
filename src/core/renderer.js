// WebGL renderer + post-processing chain:
//   world pass -> weapon pass (own depth) -> bloom -> tone mapping / sRGB output

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';

const MAX_PIXEL_RATIO = 1.5;

/** Current size of the game viewport in CSS pixels (never zero). */
export function viewportSize() {
  return {
    width: Math.max(1, window.innerWidth),
    height: Math.max(1, window.innerHeight),
  };
}

export function createRenderer(canvas) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false, // MSAA happens on the composer's render target instead
    powerPreference: 'high-performance',
    stencil: false,
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.5;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.info.autoReset = false; // reset once per frame so the stats cover every pass
  return renderer;
}

export class RenderPipeline {
  constructor(renderer, scene, camera, weaponScene, weaponCamera) {
    this.renderer = renderer;
    this.scale = 1; // dynamic resolution scale (see setScale)

    const size = renderer.getSize(new THREE.Vector2());
    const target = new THREE.WebGLRenderTarget(size.x, size.y, {
      type: THREE.HalfFloatType,
      samples: 4,
    });
    this.composer = new EffectComposer(renderer, target);

    this.worldPass = new RenderPass(scene, camera);
    this.composer.addPass(this.worldPass);

    // The first-person weapon is drawn on top with a cleared depth buffer so it
    // never clips into walls.
    this.weaponPass = new RenderPass(weaponScene, weaponCamera);
    this.weaponPass.clear = false;
    this.weaponPass.clearDepth = true;
    this.composer.addPass(this.weaponPass);

    // The threshold is in linear HDR units (before exposure). The sky itself reaches
    // ~2-6, so only the sun's halo and emissive effects (lamps, flashes, fire) bloom.
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.32, 0.55, 8.0);
    this.composer.addPass(this.bloom);

    this.composer.addPass(new OutputPass());

    // Cheap post-process anti-aliasing, used by the low presets instead of MSAA.
    this.fxaa = new ShaderPass(FXAAShader);
    this.fxaa.enabled = false;
    this.composer.addPass(this.fxaa);

    this.setSize(size.x, size.y);
  }

  setSize(width, height) {
    this.width = width;
    this.height = height;
    this.renderer.setSize(width, height, false);
    const pr = this.renderer.getPixelRatio() * this.scale;
    this.composer.setPixelRatio(pr);
    this.composer.setSize(width, height);
    this.fxaa.material.uniforms.resolution.value.set(1 / (width * pr), 1 / (height * pr));
  }

  /** MSAA sample count of the HDR buffers; 0 switches to FXAA. */
  setSamples(n) {
    for (const t of [this.composer.renderTarget1, this.composer.renderTarget2]) {
      if (t.samples !== n) {
        t.samples = n;
        t.dispose(); // re-created with the new sample count on next use
      }
    }
    this.fxaa.enabled = n === 0;
  }

  /** Lower values render fewer pixels; used by the adaptive quality controller. */
  setScale(scale) {
    if (Math.abs(scale - this.scale) < 0.01) return;
    this.scale = scale;
    this.setSize(this.width, this.height);
  }

  render(dt) {
    this.renderer.info.reset();
    this.composer.render(dt);
  }
}
