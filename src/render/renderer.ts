import * as THREE from 'three';
import type { QualityMonitor, QualityProfile, QualityTier } from '../core/quality';
import type { ZoneMeta } from '../game/zones';
import type { PlayerState } from '../physics/controller';
import type { DebrisItem } from '../physics/debris';
import type { PhysicsWorld, Vec3 } from '../physics/world';
import { createAtmosphere } from './atmosphere';
import { createMallMirror, type MallMirrorHandle } from './mall-mirror';
import type { PostFxPipeline } from './postfx';
import { buildGreyboxZone, type BuiltZone } from './zone-builder';

export interface GameRenderer {
  mountZone(meta: ZoneMeta, world: PhysicsWorld): BuiltZone;
  syncPlayer(
    player: PlayerState,
    opts: { shieldActive: boolean; dashActive: boolean; bonked: boolean; timeSec: number },
  ): void;
  syncDebris(items: readonly DebrisItem[]): void;
  triggerShockwaveVisual(origin: Vec3): void;
  setCameraTrauma(trauma: number): void;
  applyQuality(profile: QualityProfile): void;
  resize(width: number, height: number): void;
  render(dt: number): void;
  getStats(): { drawCalls: number; triangles: number; tier: QualityTier };
  dispose(): void;
}

const PORTRAIT_FOV = 62;
const LANDSCAPE_FOV = 50;
const SHADOW_MAP_SIZE = 1024;
const SHADOW_FRUSTUM_HALF = 18;
const MAX_DEBRIS_INSTANCES = 48;

interface RunnerRig {
  root: THREE.Group;
  body: THREE.Group;
  leftArm: THREE.Mesh;
  rightArm: THREE.Mesh;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  shieldGroup: THREE.Group;
  dashTrail: THREE.Mesh;
  blobShadow: THREE.Mesh;
  torsoMat: THREE.MeshStandardMaterial;
  dispose(): void;
}

function createBlobShadowTexture(): THREE.Texture | null {
  if (typeof document === 'undefined') {
    return null;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return null;
  }
  const grad = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
  grad.addColorStop(0, 'rgba(0,0,0,0.58)');
  grad.addColorStop(0.6, 'rgba(0,0,0,0.28)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createRunnerRig(): RunnerRig {
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const texs: THREE.Texture[] = [];

  const root = new THREE.Group();
  root.name = 'PlayerRunner';
  const body = new THREE.Group();
  root.add(body);

  const torsoMat = new THREE.MeshStandardMaterial({
    color: 0x2563eb,
    roughness: 0.55,
    metalness: 0.05,
  });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xf1c27d, roughness: 0.65 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.75 });
  const lanyardMat = new THREE.MeshStandardMaterial({
    color: 0xfacc15,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.5,
    roughness: 0.4,
  });
  const shieldMat = new THREE.MeshStandardMaterial({
    color: 0xe11d48,
    emissive: 0xf43f5e,
    emissiveIntensity: 0.45,
    roughness: 0.35,
  });
  const dashMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x38bdf8,
    emissiveIntensity: 1.5,
    transparent: true,
    opacity: 0.65,
    depthWrite: false,
  });
  mats.push(torsoMat, skinMat, pantsMat, lanyardMat, shieldMat, dashMat);

  // Torso
  const torsoGeo = new THREE.BoxGeometry(0.56, 0.68, 0.32);
  geos.push(torsoGeo);
  const torso = new THREE.Mesh(torsoGeo, torsoMat);
  torso.position.set(0, 1.02, 0);
  torso.castShadow = true;
  body.add(torso);

  // Office lanyard badge on chest
  const lanyardGeo = new THREE.BoxGeometry(0.16, 0.24, 0.35);
  geos.push(lanyardGeo);
  const lanyard = new THREE.Mesh(lanyardGeo, lanyardMat);
  lanyard.position.set(0, 1.06, 0);
  body.add(lanyard);

  // Head
  const headGeo = new THREE.BoxGeometry(0.4, 0.4, 0.4);
  geos.push(headGeo);
  const head = new THREE.Mesh(headGeo, skinMat);
  head.position.set(0, 1.58, 0);
  head.castShadow = true;
  body.add(head);

  // Arms & legs
  const limbGeo = new THREE.BoxGeometry(0.18, 0.54, 0.18);
  geos.push(limbGeo);

  const leftArm = new THREE.Mesh(limbGeo, skinMat);
  leftArm.position.set(-0.38, 1.02, 0);
  leftArm.castShadow = true;
  const rightArm = new THREE.Mesh(limbGeo, skinMat);
  rightArm.position.set(0.38, 1.02, 0);
  rightArm.castShadow = true;

  const leftLeg = new THREE.Mesh(limbGeo, pantsMat);
  leftLeg.position.set(-0.16, 0.36, 0);
  leftLeg.castShadow = true;
  const rightLeg = new THREE.Mesh(limbGeo, pantsMat);
  rightLeg.position.set(0.16, 0.36, 0);
  rightLeg.castShadow = true;
  body.add(leftArm, rightArm, leftLeg, rightLeg);

  // Overhead monobloc shield mesh (shown when shieldActive)
  const shieldGroup = new THREE.Group();
  shieldGroup.position.set(0, 2.02, 0);
  shieldGroup.visible = false;
  const seatGeo = new THREE.BoxGeometry(0.95, 0.12, 0.95);
  const backGeo = new THREE.BoxGeometry(0.95, 0.45, 0.12);
  geos.push(seatGeo, backGeo);
  const seat = new THREE.Mesh(seatGeo, shieldMat);
  const back = new THREE.Mesh(backGeo, shieldMat);
  back.position.set(0, 0.22, -0.42);
  seat.castShadow = true;
  shieldGroup.add(seat, back);
  body.add(shieldGroup);

  // Dash speed trail
  const dashGeo = new THREE.ConeGeometry(0.45, 1.9, 8);
  geos.push(dashGeo);
  const dashTrail = new THREE.Mesh(dashGeo, dashMat);
  dashTrail.rotation.x = Math.PI * 0.5;
  dashTrail.position.set(0, 0.95, 1.25);
  dashTrail.visible = false;
  body.add(dashTrail);

  // Low-tier soft blob shadow under runner
  const blobGeo = new THREE.CircleGeometry(0.62, 16);
  geos.push(blobGeo);
  const blobTex = createBlobShadowTexture();
  const blobMatParams: THREE.MeshBasicMaterialParameters = {
    color: 0x000000,
    transparent: true,
    opacity: blobTex ? 0.9 : 0.38,
    depthWrite: false,
  };
  if (blobTex) {
    texs.push(blobTex);
    blobMatParams.map = blobTex;
  }
  const blobMat = new THREE.MeshBasicMaterial(blobMatParams);
  mats.push(blobMat);
  const blobShadow = new THREE.Mesh(blobGeo, blobMat);
  blobShadow.rotation.x = -Math.PI * 0.5;
  blobShadow.position.set(0, 0.04, 0);
  root.add(blobShadow);

  return {
    root,
    body,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    shieldGroup,
    dashTrail,
    blobShadow,
    torsoMat,
    dispose() {
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
      for (const t of texs) t.dispose();
    },
  };
}

/**
 * Creates the main Three.js game renderer with AgX tone mapping, adaptive FOV,
 * quality-tiered shadows / bloom / mall mirror, atmosphere, and resource cleanup.
 */
export function createGameRenderer(
  canvas: HTMLCanvasElement,
  quality: QualityMonitor,
  onContextLost?: () => void,
): GameRenderer {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();

  let viewportW = Math.max(1, canvas.clientWidth || window.innerWidth || 1280);
  let viewportH = Math.max(1, canvas.clientHeight || window.innerHeight || 720);

  const camera = new THREE.PerspectiveCamera(
    viewportH > viewportW ? PORTRAIT_FOV : LANDSCAPE_FOV,
    viewportW / viewportH,
    0.1,
    260,
  );

  // Lighting
  const hemiLight = new THREE.HemisphereLight(0xbcd4f0, 0x1e293b, 0.9);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(0xfff1d6, 2.2);
  keyLight.position.set(10, 22, 12);
  keyLight.shadow.mapSize.set(SHADOW_MAP_SIZE, SHADOW_MAP_SIZE);
  keyLight.shadow.camera.near = 1;
  keyLight.shadow.camera.far = 65;
  keyLight.shadow.camera.left = -SHADOW_FRUSTUM_HALF;
  keyLight.shadow.camera.right = SHADOW_FRUSTUM_HALF;
  keyLight.shadow.camera.top = SHADOW_FRUSTUM_HALF;
  keyLight.shadow.camera.bottom = -SHADOW_FRUSTUM_HALF;
  keyLight.shadow.bias = -0.0005;
  scene.add(keyLight);
  scene.add(keyLight.target);

  // Atmosphere (FogExp2 + dust motes + parallax skyline + procedural PMREM)
  const atmosphere = createAtmosphere(scene, renderer);

  // Runner avatar
  const runner = createRunnerRig();
  scene.add(runner.root);

  // Pooled debris InstancedMesh (zero per-frame allocations)
  const debrisGeo = new THREE.BoxGeometry(0.55, 0.32, 0.55);
  const debrisMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.6,
    metalness: 0.1,
  });
  const debrisMesh = new THREE.InstancedMesh(debrisGeo, debrisMat, MAX_DEBRIS_INSTANCES);
  debrisMesh.name = 'DebrisPoolMesh';
  debrisMesh.castShadow = true;
  debrisMesh.frustumCulled = false;
  scene.add(debrisMesh);

  const debrisDummy = new THREE.Object3D();
  const debrisColor = new THREE.Color();
  const DEBRIS_COLORS: Record<DebrisItem['kind'], number> = {
    tile: 0xcbd5e1,
    chair: 0xe11d48,
    cone: 0xf97316,
    debris: 0x94a3b8,
  };
  // Initialize all slots hidden
  debrisDummy.scale.set(0, 0, 0);
  debrisDummy.updateMatrix();
  for (let i = 0; i < MAX_DEBRIS_INSTANCES; i += 1) {
    debrisMesh.setMatrixAt(i, debrisDummy.matrix);
    debrisMesh.setColorAt(i, debrisColor.setHex(0x94a3b8));
  }
  debrisMesh.instanceMatrix.needsUpdate = true;
  if (debrisMesh.instanceColor) {
    debrisMesh.instanceColor.needsUpdate = true;
  }

  // Shockwave expanding ring visual (HDR emissive > 1.1 for bloom)
  const shockGeo = new THREE.RingGeometry(0.65, 1.0, 28);
  const shockMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0x38bdf8).multiplyScalar(1.8),
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const shockMesh = new THREE.Mesh(shockGeo, shockMat);
  shockMesh.rotation.x = -Math.PI * 0.5;
  shockMesh.visible = false;
  scene.add(shockMesh);

  let shockAge = 0;
  const SHOCK_DURATION = 0.45;
  let shockActive = false;

  // Dynamic state
  let currentProfile: QualityProfile = quality.getProfile();
  let currentZone: BuiltZone | null = null;
  let mallMirror: MallMirrorHandle | null = null;
  let postfx: PostFxPipeline | null = null;
  let postfxLoading = false;
  let contextLost = false;
  let disposed = false;

  // Camera tracking & trauma
  const playerPos = new THREE.Vector3(0, 0, 0);
  const camTarget = new THREE.Vector3(0, 1.4, -6);
  const camPos = new THREE.Vector3(0, 4.4, 7.8);
  let lastGroundedY = 0;
  let cameraTrauma = 0;
  let elapsedSec = 0;

  function getEffectivePixelRatio(): number {
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    return Math.min(dpr, currentProfile.pixelRatioCap);
  }

  function updateGlowSpritesVisibility(): void {
    if (!currentZone) {
      return;
    }
    // Low tier uses additive glow sprites in place of EffectComposer bloom
    const showGlow = !currentProfile.useBloom;
    for (const sprite of currentZone.glowSprites) {
      sprite.visible = showGlow;
    }
  }

  function syncMallMirror(): void {
    if (mallMirror) {
      mallMirror.dispose();
      mallMirror = null;
    }
    if (currentZone?.mirrorQuad && currentProfile.useMallMirror && !disposed) {
      mallMirror = createMallMirror(currentZone.mirrorQuad, viewportW, viewportH);
    }
  }

  function syncPostFx(): void {
    if (currentProfile.useBloom) {
      if (!postfx && !postfxLoading && !disposed) {
        postfxLoading = true;
        void import('./postfx')
          .then(({ createPostFxPipeline }) => {
            postfxLoading = false;
            if (disposed || !currentProfile.useBloom) {
              return;
            }
            postfx = createPostFxPipeline(
              renderer,
              scene,
              camera,
              viewportW,
              viewportH,
              getEffectivePixelRatio(),
            );
          })
          .catch(() => {
            postfxLoading = false;
          });
      }
    } else if (postfx) {
      postfx.dispose();
      postfx = null;
    }
  }

  function applyQuality(profile: QualityProfile): void {
    currentProfile = { ...profile };
    const pr = getEffectivePixelRatio();
    renderer.setPixelRatio(pr);
    renderer.setSize(viewportW, viewportH, false);

    renderer.shadowMap.enabled = profile.useShadowMap;
    keyLight.castShadow = profile.useShadowMap;
    runner.blobShadow.visible = !profile.useShadowMap;

    syncMallMirror();
    syncPostFx();
    updateGlowSpritesVisibility();

    if (postfx) {
      postfx.resize(viewportW, viewportH, pr);
    }
  }

  function resize(width: number, height: number): void {
    viewportW = Math.max(1, width);
    viewportH = Math.max(1, height);

    camera.fov = viewportH > viewportW ? PORTRAIT_FOV : LANDSCAPE_FOV;
    camera.aspect = viewportW / viewportH;
    camera.updateProjectionMatrix();

    const pr = getEffectivePixelRatio();
    renderer.setPixelRatio(pr);
    renderer.setSize(viewportW, viewportH, false);

    if (postfx) {
      postfx.resize(viewportW, viewportH, pr);
    }
    if (mallMirror) {
      mallMirror.resize(viewportW, viewportH);
    }
  }

  function mountZone(meta: ZoneMeta, world: PhysicsWorld): BuiltZone {
    if (mallMirror) {
      mallMirror.dispose();
      mallMirror = null;
    }
    if (currentZone) {
      scene.remove(currentZone.root);
      currentZone.dispose();
      currentZone = null;
    }

    const built = buildGreyboxZone(meta, world);
    currentZone = built;
    scene.add(built.root);

    hemiLight.color.setHex(meta.ambientColor);
    keyLight.color.setHex(meta.keyLightColor);
    keyLight.intensity = meta.keyLightIntensity;

    atmosphere.applyZone(meta);
    syncMallMirror();
    updateGlowSpritesVisibility();

    playerPos.set(meta.spawn.x, meta.spawn.y, meta.spawn.z);
    lastGroundedY = meta.spawn.y;
    camPos.set(meta.spawn.x, meta.spawn.y + 4.4, meta.spawn.z + 7.8);
    camera.position.copy(camPos);

    return built;
  }

  function syncPlayer(
    player: PlayerState,
    opts: { shieldActive: boolean; dashActive: boolean; bonked: boolean; timeSec: number },
  ): void {
    playerPos.set(player.position.x, player.position.y, player.position.z);
    runner.root.position.copy(playerPos);
    runner.body.rotation.y = player.facingYaw;

    // Run cycle animation
    const speedFactor = Math.min(1.4, Math.hypot(player.velocity.x, player.velocity.z) / 8.5);
    const swing = player.grounded ? Math.sin(opts.timeSec * 12) * 0.65 * speedFactor : 0.45;
    runner.leftLeg.rotation.x = swing;
    runner.rightLeg.rotation.x = -swing;

    if (opts.shieldActive) {
      // Raise both arms overhead holding the monobloc chair
      runner.leftArm.rotation.x = -Math.PI * 0.92;
      runner.rightArm.rotation.x = -Math.PI * 0.92;
    } else {
      runner.leftArm.rotation.x = -swing * 0.85;
      runner.rightArm.rotation.x = swing * 0.85;
    }

    runner.shieldGroup.visible = opts.shieldActive;
    runner.dashTrail.visible = opts.dashActive;

    // Bonk feedback flash / tilt
    runner.body.rotation.z = opts.bonked ? Math.sin(opts.timeSec * 36) * 0.35 : 0;
    runner.torsoMat.emissive.setHex(opts.bonked ? 0xef4444 : 0x000000);
    runner.torsoMat.emissiveIntensity = opts.bonked ? 1.2 : 0;

    // Keep Low-tier blob shadow anchored to the player's last-grounded surface Y
    if (player.grounded) {
      lastGroundedY = player.position.y;
    }
    const heightAboveGround = Math.max(0, player.position.y - lastGroundedY);
    runner.blobShadow.position.y = Math.max(lastGroundedY - player.position.y + 0.04, -4.0);
    const heightScale = Math.max(0.4, 1 - heightAboveGround * 0.14);
    runner.blobShadow.scale.set(heightScale, heightScale, 1);
  }

  function syncDebris(items: readonly DebrisItem[]): void {
    const cap = Math.min(items.length, currentProfile.maxActiveDebris, MAX_DEBRIS_INSTANCES);
    for (let i = 0; i < MAX_DEBRIS_INSTANCES; i += 1) {
      const item = i < cap ? items[i] : undefined;
      if (item && item.active) {
        debrisDummy.position.set(item.pos.x, item.pos.y, item.pos.z);
        debrisDummy.rotation.set(item.rot.x, item.rot.y, item.rot.z);
        const s = Math.max(0.35, item.radius * 2.2);
        debrisDummy.scale.set(s, s, s);
        debrisDummy.updateMatrix();
        debrisMesh.setMatrixAt(i, debrisDummy.matrix);
        debrisColor.setHex(DEBRIS_COLORS[item.kind]);
        debrisMesh.setColorAt(i, debrisColor);
      } else {
        debrisDummy.scale.set(0, 0, 0);
        debrisDummy.updateMatrix();
        debrisMesh.setMatrixAt(i, debrisDummy.matrix);
      }
    }
    debrisMesh.instanceMatrix.needsUpdate = true;
    if (debrisMesh.instanceColor) {
      debrisMesh.instanceColor.needsUpdate = true;
    }
  }

  function triggerShockwaveVisual(origin: Vec3): void {
    shockMesh.position.set(origin.x, origin.y + 0.35, origin.z);
    shockMesh.scale.set(0.5, 0.5, 1);
    shockMat.opacity = 0.95;
    shockMesh.visible = true;
    shockAge = 0;
    shockActive = true;
  }

  function setCameraTrauma(trauma: number): void {
    if (!Number.isFinite(trauma)) {
      return;
    }
    cameraTrauma = Math.max(0, Math.min(1, trauma));
  }

  function render(dt: number): void {
    if (disposed || contextLost) {
      return;
    }

    const clampedDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 1 / 60;
    elapsedSec += clampedDt;

    // Follow player with tight 1024px dynamic shadow frustum on High tier
    if (currentProfile.useShadowMap) {
      keyLight.position.set(playerPos.x + 10, playerPos.y + 22, playerPos.z + 12);
      keyLight.target.position.set(playerPos.x, playerPos.y, playerPos.z - 4);
      keyLight.target.updateMatrixWorld();
    }

    // Smooth third-person chase camera + trauma shake
    const lerpAlpha = 1 - Math.exp(-8 * clampedDt);
    const desiredCamX = playerPos.x * 0.72;
    const desiredCamY = playerPos.y + 4.3;
    const desiredCamZ = playerPos.z + 7.8;

    camPos.x += (desiredCamX - camPos.x) * lerpAlpha;
    camPos.y += (desiredCamY - camPos.y) * lerpAlpha;
    camPos.z += (desiredCamZ - camPos.z) * lerpAlpha;

    const shake = cameraTrauma * cameraTrauma;
    const shakeX = shake * Math.sin(elapsedSec * 47.3) * 0.42;
    const shakeY = shake * Math.cos(elapsedSec * 53.1) * 0.36;
    const shakeRoll = shake * Math.sin(elapsedSec * 39.7) * 0.045;
    cameraTrauma = Math.max(0, cameraTrauma - clampedDt * 1.4);

    camera.position.set(camPos.x + shakeX, camPos.y + shakeY, camPos.z);
    camTarget.set(playerPos.x * 0.55, playerPos.y + 1.4, playerPos.z - 6.5);
    camera.lookAt(camTarget);
    camera.rotation.z += shakeRoll;

    // Animate expanding shockwave ring
    if (shockActive) {
      shockAge += clampedDt;
      const t = Math.min(1, shockAge / SHOCK_DURATION);
      const radius = 0.5 + t * 8.5;
      shockMesh.scale.set(radius, radius, 1);
      shockMat.opacity = (1 - t) * 0.9;
      if (t >= 1) {
        shockActive = false;
        shockMesh.visible = false;
      }
    }

    atmosphere.update(clampedDt, playerPos.z);

    if (postfx && currentProfile.useBloom) {
      postfx.render();
    } else {
      renderer.render(scene, camera);
    }
  }

  function getStats(): { drawCalls: number; triangles: number; tier: QualityTier } {
    if (postfx && currentProfile.useBloom) {
      const sceneStats = postfx.getSceneStats();
      if (sceneStats.drawCalls > 0 || sceneStats.triangles > 0) {
        return {
          drawCalls: sceneStats.drawCalls,
          triangles: sceneStats.triangles,
          tier: currentProfile.tier,
        };
      }
    }
    return {
      drawCalls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      tier: currentProfile.tier,
    };
  }

  const handleContextLost = (event: Event): void => {
    event.preventDefault();
    contextLost = true;
    onContextLost?.();
  };
  canvas.addEventListener('webglcontextlost', handleContextLost, false);

  // Apply initial quality & viewport size
  applyQuality(currentProfile);
  resize(viewportW, viewportH);

  function dispose(): void {
    if (disposed) {
      return;
    }
    disposed = true;
    canvas.removeEventListener('webglcontextlost', handleContextLost, false);

    if (mallMirror) {
      mallMirror.dispose();
      mallMirror = null;
    }
    if (postfx) {
      postfx.dispose();
      postfx = null;
    }
    if (currentZone) {
      scene.remove(currentZone.root);
      currentZone.dispose();
      currentZone = null;
    }

    atmosphere.dispose();
    runner.dispose();
    debrisGeo.dispose();
    debrisMat.dispose();
    shockGeo.dispose();
    shockMat.dispose();
    renderer.dispose();
  }

  return {
    mountZone,
    syncPlayer,
    syncDebris,
    triggerShockwaveVisual,
    setCameraTrauma,
    applyQuality,
    resize,
    render,
    getStats,
    dispose,
  };
}
