import * as THREE from 'three';
import type { ZoneMeta } from '../game/zones';

export interface AtmosphereController {
  applyZone(meta: ZoneMeta): void;
  update(dt: number, playerZ: number): void;
  loadEnvOverride(url: string): Promise<void>;
  dispose(): void;
}

const DUST_COUNT = 220;
const DUST_SPAN_X = 22;
const DUST_SPAN_Y = 9;
const DUST_SPAN_Z = 56;

const SKYLINE_BUILDINGS = 44;

/**
 * Manages per-zone Manila haze (`FogExp2`), drifting dust motes (`Points`),
 * parallax Metro Manila skyline silhouettes (`BG_SKYLINE`), and a procedural
 * PMREM environment map for PBR reflections on both High and Low tiers.
 */
export function createAtmosphere(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
): AtmosphereController {
  const root = new THREE.Group();
  root.name = 'AtmosphereRoot';
  scene.add(root);

  // 1. Drifting dust motes
  const dustPositions = new Float32Array(DUST_COUNT * 3);
  const dustSpeeds = new Float32Array(DUST_COUNT);
  for (let i = 0; i < DUST_COUNT; i += 1) {
    const i3 = i * 3;
    dustPositions[i3] = (Math.random() - 0.5) * DUST_SPAN_X;
    dustPositions[i3 + 1] = 0.4 + Math.random() * DUST_SPAN_Y;
    dustPositions[i3 + 2] = -Math.random() * DUST_SPAN_Z;
    dustSpeeds[i] = 0.25 + Math.random() * 0.55;
  }

  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
  const dustMat = new THREE.PointsMaterial({
    color: 0xfde68a,
    size: 0.14,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const dustPoints = new THREE.Points(dustGeo, dustMat);
  dustPoints.name = 'DustMotes';
  dustPoints.frustumCulled = false;
  root.add(dustPoints);

  // 2. Parallax Metro Manila skyline silhouettes (BG_SKYLINE)
  const skylineGroup = new THREE.Group();
  skylineGroup.name = 'BG_SKYLINE';
  root.add(skylineGroup);

  const bldgGeo = new THREE.BoxGeometry(1, 1, 1);
  const bldgMat = new THREE.MeshBasicMaterial({
    color: 0x111827,
    fog: true,
  });
  const skylineMesh = new THREE.InstancedMesh(bldgGeo, bldgMat, SKYLINE_BUILDINGS);
  skylineMesh.name = 'BG_SKYLINE_Towers';
  skylineMesh.frustumCulled = false;

  const dummy = new THREE.Object3D();
  for (let i = 0; i < SKYLINE_BUILDINGS; i += 1) {
    const side = i % 2 === 0 ? -1 : 1;
    const distX = side * (24 + (i % 5) * 9);
    const width = 5 + (i % 4) * 2.5;
    const depth = 6 + ((i * 3) % 5) * 2.2;
    const height = 18 + ((i * 7) % 9) * 5.5;
    const z = 20 - Math.floor(i / 2) * 14;

    dummy.position.set(distX, height * 0.5 - 12, z);
    dummy.scale.set(width, height, depth);
    dummy.updateMatrix();
    skylineMesh.setMatrixAt(i, dummy.matrix);
  }
  skylineMesh.instanceMatrix.needsUpdate = true;
  skylineGroup.add(skylineMesh);

  // 3. Procedural PMREM environment texture (zero external asset dependency)
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  let envRT: THREE.WebGLRenderTarget | null = null;
  let disposed = false;

  function buildProceduralEnv(meta: ZoneMeta): void {
    if (disposed) {
      return;
    }
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color(meta.fogColor);

    const hemi = new THREE.HemisphereLight(meta.keyLightColor, meta.fogColor, 1.8);
    envScene.add(hemi);

    const panelGeo = new THREE.PlaneGeometry(14, 14);
    const panelMat = new THREE.MeshBasicMaterial({
      color: meta.keyLightColor,
      side: THREE.DoubleSide,
    });
    const topPanel = new THREE.Mesh(panelGeo, panelMat);
    topPanel.position.set(0, 8, -4);
    topPanel.rotation.x = Math.PI * 0.5;
    envScene.add(topPanel);

    const accentMat = new THREE.MeshBasicMaterial({
      color: meta.ambientColor,
      side: THREE.DoubleSide,
    });
    const sidePanel = new THREE.Mesh(panelGeo, accentMat);
    sidePanel.position.set(10, 2, 0);
    sidePanel.rotation.y = -Math.PI * 0.5;
    envScene.add(sidePanel);

    const nextRT = pmrem.fromScene(envScene, 0.04);
    if (envRT) {
      envRT.dispose();
    }
    envRT = nextRT;
    scene.environment = envRT.texture;

    panelGeo.dispose();
    panelMat.dispose();
    accentMat.dispose();
  }

  function applyZone(meta: ZoneMeta): void {
    if (disposed) {
      return;
    }
    scene.fog = new THREE.FogExp2(meta.fogColor, meta.fogDensity);
    scene.background = new THREE.Color(meta.fogColor);

    // Tint skyline slightly darker than fog for atmospheric depth
    const skyColor = new THREE.Color(meta.fogColor).multiplyScalar(0.55);
    bldgMat.color.copy(skyColor);
    dustMat.color.setHex(meta.keyLightColor);

    buildProceduralEnv(meta);
  }

  function update(dt: number, playerZ: number): void {
    if (disposed || dt <= 0) {
      return;
    }

    // Parallax skyline gently follows player along -Z
    skylineGroup.position.z = playerZ * 0.72;

    // Recycle dust motes around player Z
    const posAttr = dustGeo.getAttribute('position') as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    const minZ = playerZ - DUST_SPAN_Z + 8;
    const maxZ = playerZ + 8;

    for (let i = 0; i < DUST_COUNT; i += 1) {
      const i3 = i * 3;
      const speed = dustSpeeds[i] ?? 0.35;
      let y = (arr[i3 + 1] ?? 1) + speed * dt;
      if (y > DUST_SPAN_Y) {
        y = 0.4;
      }
      arr[i3 + 1] = y;

      let z = arr[i3 + 2] ?? playerZ;
      if (z > maxZ) {
        z = minZ + Math.random() * 8;
      } else if (z < minZ) {
        z = maxZ - Math.random() * 8;
      }
      arr[i3 + 2] = z;
    }
    posAttr.needsUpdate = true;
  }

  async function loadEnvOverride(url: string): Promise<void> {
    if (disposed) {
      return;
    }
    try {
      const { RGBELoader } = await import('three/examples/jsm/loaders/RGBELoader.js');
      const loader = new RGBELoader();
      const hdrTex = await loader.loadAsync(url);
      if (disposed) {
        hdrTex.dispose();
        return;
      }
      const nextRT = pmrem.fromEquirectangular(hdrTex);
      hdrTex.dispose();
      if (envRT) {
        envRT.dispose();
      }
      envRT = nextRT;
      scene.environment = envRT.texture;
    } catch {
      // Keep procedural PMREM fallback if HDR asset is unavailable
    }
  }

  function dispose(): void {
    if (disposed) {
      return;
    }
    disposed = true;
    scene.remove(root);
    scene.environment = null;
    dustGeo.dispose();
    dustMat.dispose();
    bldgGeo.dispose();
    bldgMat.dispose();
    if (envRT) {
      envRT.dispose();
      envRT = null;
    }
    pmrem.dispose();
  }

  return {
    applyZone,
    update,
    loadEnvOverride,
    dispose,
  };
}
