import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

export interface PostFxPipeline {
  resize(width: number, height: number, pixelRatio: number): void;
  render(): void;
  dispose(): void;
}

const BLOOM_STRENGTH = 0.45;
const BLOOM_RADIUS = 0.35;
const BLOOM_THRESHOLD = 1.1;

/**
 * Lazy-loaded High-tier post-processing stack: RenderPass + half-resolution
 * selective UnrealBloomPass (`threshold > 1.0` so only HDR emissive signs,
 * strobes, and shockwaves bloom) + OutputPass (AgX tone mapping + sRGB output).
 */
export function createPostFxPipeline(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  width: number,
  height: number,
  pixelRatio: number,
): PostFxPipeline {
  const composer = new EffectComposer(renderer);
  composer.setPixelRatio(pixelRatio);
  composer.setSize(Math.max(1, width), Math.max(1, height));

  const renderPass = new RenderPass(scene, camera);
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(Math.max(1, Math.floor(width * 0.5)), Math.max(1, Math.floor(height * 0.5))),
    BLOOM_STRENGTH,
    BLOOM_RADIUS,
    BLOOM_THRESHOLD,
  );
  const outputPass = new OutputPass();

  composer.addPass(renderPass);
  composer.addPass(bloomPass);
  composer.addPass(outputPass);

  let disposed = false;

  return {
    resize(nextWidth: number, nextHeight: number, nextPixelRatio: number) {
      if (disposed) {
        return;
      }
      const w = Math.max(1, nextWidth);
      const h = Math.max(1, nextHeight);
      composer.setPixelRatio(nextPixelRatio);
      composer.setSize(w, h);
      bloomPass.resolution.set(Math.max(1, Math.floor(w * 0.5)), Math.max(1, Math.floor(h * 0.5)));
    },

    render() {
      if (disposed) {
        return;
      }
      composer.render();
    },

    dispose() {
      if (disposed) {
        return;
      }
      disposed = true;
      renderPass.dispose();
      bloomPass.dispose();
      outputPass.dispose();
      composer.dispose();
    },
  };
}
