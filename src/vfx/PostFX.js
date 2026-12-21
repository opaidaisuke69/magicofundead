import * as THREE from 'three';
import { EffectComposer, RenderPass, EffectPass, BloomEffect, ToneMappingEffect, ToneMappingMode } from 'postprocessing';
import { QUALITY, preset } from './Quality';

/**
 * HDR post-processing: scene -> half-float buffer -> (bloom + ACES tone mapping) in ONE
 * fullscreen effect pass.
 *
 * Selective bloom: the threshold sits at linear luminance 1.0. Lit surfaces stay below it;
 * only emissive / energy materials authored with HDR colours (> 1, see shaders/common.js hdr())
 * and stacked additive particles exceed it — so spells, orbs, hit flashes and eyes glow while
 * the arena does not. Tone mapping happens after bloom (renderer.toneMapping is disabled).
 */
export class PostFX {
  constructor(renderer, scene, camera) {
    this.renderer = renderer;
    renderer.toneMapping = THREE.NoToneMapping;
    const maxSamples = renderer.capabilities.maxSamples || 0;
    this.composer = new EffectComposer(renderer, {
      frameBufferType: THREE.HalfFloatType,
      multisampling: Math.min(QUALITY.msaa, maxSamples),
    });
    this.composer.addPass(new RenderPass(scene, camera));
    this.camera = camera;
    this.effectPass = null;
    this.setBloom(QUALITY.bloomResolution, preset().bloom !== false);
  }

  /** (Re)builds the effect pass: bloom + tone mapping, or tone mapping alone (Low-end). */
  setBloom(resolutionScale, on = true) {
    if (this.effectPass) {
      this.composer.removePass(this.effectPass);
      this.effectPass.dispose();
    }
    this.bloom = on ? new BloomEffect({
      luminanceThreshold: 1.0,
      luminanceSmoothing: 0.2,
      intensity: 1.15,
      radius: 0.7,
      mipmapBlur: true,
      resolutionScale,
    }) : null;
    this.tone = new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC });
    this.effectPass = this.bloom ? new EffectPass(this.camera, this.bloom, this.tone) : new EffectPass(this.camera, this.tone);
    this.composer.addPass(this.effectPass);
  }

  setSize(w, h) {
    this.composer.setSize(w, h, false);
  }

  render(dt) {
    this.composer.render(dt);
  }

  dispose() {
    this.composer.dispose();
  }
}
