import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';

export interface MallMirrorHandle {
  resize(width: number, height: number): void;
  dispose(): void;
}

/**
 * Attaches a High-tier-only half-resolution planar `Reflector` to Zone 2's
 * `MAT_MALL_MIRROR` quad. Cleanly restores the fallback quad and disposes GPU
 * render targets when switching to Low tier or leaving Zone 2.
 */
export function createMallMirror(
  mirrorQuad: THREE.Mesh,
  viewportWidth: number,
  viewportHeight: number,
): MallMirrorHandle {
  const halfW = Math.max(64, Math.floor(viewportWidth * 0.5));
  const halfH = Math.max(64, Math.floor(viewportHeight * 0.5));

  const geo = mirrorQuad.geometry.clone();
  const reflector = new Reflector(geo, {
    clipBias: 0.003,
    textureWidth: halfW,
    textureHeight: halfH,
    color: 0xb8c4d4,
  });

  reflector.name = 'MallMirror_Reflector';
  reflector.position.copy(mirrorQuad.position);
  reflector.rotation.copy(mirrorQuad.rotation);
  reflector.scale.copy(mirrorQuad.scale);

  const parent = mirrorQuad.parent;
  if (parent) {
    parent.add(reflector);
  }
  mirrorQuad.visible = false;

  let disposed = false;

  return {
    resize(width: number, height: number) {
      if (disposed) {
        return;
      }
      const nextW = Math.max(64, Math.floor(width * 0.5));
      const nextH = Math.max(64, Math.floor(height * 0.5));
      reflector.getRenderTarget().setSize(nextW, nextH);
    },

    dispose() {
      if (disposed) {
        return;
      }
      disposed = true;
      if (reflector.parent) {
        reflector.parent.remove(reflector);
      }
      reflector.dispose();
      geo.dispose();
      mirrorQuad.visible = true;
    },
  };
}
