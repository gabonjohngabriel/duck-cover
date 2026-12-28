import * as THREE from 'three';
import type { ZoneMeta } from '../game/zones';
import type { PhysicsWorld, Vec3 } from '../physics/world';

export type SceneNodeKind =
  | 'col_box'
  | 'col_slip'
  | 'hazard_tilt'
  | 'hazard_spawn'
  | 'prop_blast'
  | 'checkpoint'
  | 'zone_exit'
  | 'finish_exit'
  | 'sign'
  | 'mirror'
  | 'skyline'
  | 'visual';

export interface BuiltZone {
  root: THREE.Group;
  tiltMeshes: Map<string, THREE.Object3D>;
  hazardSpawns: Vec3[];
  propMeshes: Map<string, THREE.Object3D>;
  mirrorQuad: THREE.Mesh | null;
  glowSprites: THREE.Sprite[];
  dispose(): void;
}

const PREFIX_RULES: ReadonlyArray<{ prefix: string; kind: SceneNodeKind }> = [
  { prefix: 'COL_BOX_', kind: 'col_box' },
  { prefix: 'COL_SLIP_', kind: 'col_slip' },
  { prefix: 'HAZARD_TILT_', kind: 'hazard_tilt' },
  { prefix: 'HAZARD_SPAWN_', kind: 'hazard_spawn' },
  { prefix: 'PROP_BLAST_', kind: 'prop_blast' },
  { prefix: 'CHECKPOINT_', kind: 'checkpoint' },
  { prefix: 'SIGN_', kind: 'sign' },
];

const EXACT_OR_PREFIX_RULES: ReadonlyArray<{ token: string; kind: SceneNodeKind }> = [
  { token: 'ZONE_EXIT', kind: 'zone_exit' },
  { token: 'FINISH_EXIT', kind: 'finish_exit' },
  { token: 'MAT_MALL_MIRROR', kind: 'mirror' },
  { token: 'BG_SKYLINE', kind: 'skyline' },
];

/**
 * Classifies a Three.js / GLTF scene node name according to the Duck-Cover-Parkour
 * naming contract.
 */
export function classifySceneNode(name: string): { kind: SceneNodeKind; id: string } {
  for (const rule of PREFIX_RULES) {
    if (name.startsWith(rule.prefix)) {
      return { kind: rule.kind, id: name.slice(rule.prefix.length) || name };
    }
  }

  for (const rule of EXACT_OR_PREFIX_RULES) {
    if (name === rule.token) {
      return { kind: rule.kind, id: name };
    }
    if (name.startsWith(`${rule.token}_`)) {
      return { kind: rule.kind, id: name.slice(rule.token.length + 1) || name };
    }
  }

  return { kind: 'visual', id: name };
}

interface ResourceBag {
  geometries: THREE.BufferGeometry[];
  materials: THREE.Material[];
  textures: THREE.Texture[];
}

function trackGeo<T extends THREE.BufferGeometry>(bag: ResourceBag, geo: T): T {
  bag.geometries.push(geo);
  return geo;
}

function trackMat<T extends THREE.Material>(bag: ResourceBag, mat: T): T {
  bag.materials.push(mat);
  return mat;
}

function trackTex<T extends THREE.Texture>(bag: ResourceBag, tex: T): T {
  bag.textures.push(tex);
  return tex;
}

function createSignMaterial(
  bag: ResourceBag,
  label: string,
  bgHex: string,
  fgHex: string,
  emissiveColor: number,
  emissiveIntensity: number,
): THREE.MeshStandardMaterial {
  if (typeof document === 'undefined') {
    return trackMat(
      bag,
      new THREE.MeshStandardMaterial({
        color: emissiveColor,
        emissive: emissiveColor,
        emissiveIntensity,
        roughness: 0.35,
        metalness: 0.05,
      }),
    );
  }

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = bgHex;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.strokeStyle = fgHex;
    ctx.lineWidth = 6;
    ctx.strokeRect(6, 6, canvas.width - 12, canvas.height - 12);

    ctx.fillStyle = fgHex;
    ctx.font = 'bold 34px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, canvas.width / 2, canvas.height / 2 + 2);
  }

  const tex = trackTex(bag, new THREE.CanvasTexture(canvas));
  tex.colorSpace = THREE.SRGBColorSpace;

  return trackMat(
    bag,
    new THREE.MeshStandardMaterial({
      map: tex,
      emissive: emissiveColor,
      emissiveMap: tex,
      emissiveIntensity,
      roughness: 0.3,
      metalness: 0.05,
    }),
  );
}

function createGlowSpriteTexture(bag: ResourceBag, colorHex: string): THREE.Texture | null {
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
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, colorHex);
  grad.addColorStop(0.45, colorHex);
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);

  const tex = trackTex(bag, new THREE.CanvasTexture(canvas));
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function addGlowSprite(
  bag: ResourceBag,
  root: THREE.Group,
  glowSprites: THREE.Sprite[],
  pos: Vec3,
  color: number,
  colorHex: string,
  scale: number,
): THREE.Sprite {
  const tex = createGlowSpriteTexture(bag, colorHex);
  const matParams: THREE.SpriteMaterialParameters = {
    color,
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  };
  if (tex) {
    matParams.map = tex;
  }
  const mat = trackMat(bag, new THREE.SpriteMaterial(matParams));
  const sprite = new THREE.Sprite(mat);
  sprite.position.set(pos.x, pos.y, pos.z);
  sprite.scale.set(scale, scale, 1);
  root.add(sprite);
  glowSprites.push(sprite);
  return sprite;
}

function addFloorSegment(
  bag: ResourceBag,
  root: THREE.Group,
  world: PhysicsWorld,
  id: string,
  x: number,
  y: number,
  zStart: number,
  zEnd: number,
  width: number,
  thickness: number,
  mat: THREE.Material,
  kind: 'solid' | 'slip' = 'solid',
): THREE.Mesh {
  const length = Math.abs(zStart - zEnd);
  const centerZ = (zStart + zEnd) * 0.5;
  const centerY = y - thickness * 0.5;

  const geo = trackGeo(bag, new THREE.BoxGeometry(width, thickness, length));
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = kind === 'slip' ? `COL_SLIP_${id}` : `COL_BOX_${id}`;
  mesh.position.set(x, centerY, centerZ);
  mesh.receiveShadow = true;
  root.add(mesh);

  world.colliders.push({
    id,
    center: { x, y: centerY, z: centerZ },
    half: { x: width * 0.5, y: thickness * 0.5, z: length * 0.5 },
    kind,
  });

  return mesh;
}

function addObstacleBox(
  bag: ResourceBag,
  root: THREE.Group,
  world: PhysicsWorld,
  id: string,
  x: number,
  yBottom: number,
  z: number,
  w: number,
  h: number,
  d: number,
  mat: THREE.Material,
): THREE.Mesh {
  const centerY = yBottom + h * 0.5;
  const geo = trackGeo(bag, new THREE.BoxGeometry(w, h, d));
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = `COL_BOX_${id}`;
  mesh.position.set(x, centerY, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  root.add(mesh);

  world.colliders.push({
    id,
    center: { x, y: centerY, z },
    half: { x: w * 0.5, y: h * 0.5, z: d * 0.5 },
    kind: 'solid',
  });

  return mesh;
}

function addTiltSlab(
  bag: ResourceBag,
  root: THREE.Group,
  world: PhysicsWorld,
  tiltMeshes: Map<string, THREE.Object3D>,
  id: string,
  x: number,
  y: number,
  zCenter: number,
  width: number,
  length: number,
  thickness: number,
  mat: THREE.Material,
): THREE.Mesh {
  const centerY = y - thickness * 0.5;
  const geo = trackGeo(bag, new THREE.BoxGeometry(width, thickness, length));
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = `HAZARD_TILT_${id}`;
  mesh.position.set(x, centerY, zCenter);
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  root.add(mesh);

  tiltMeshes.set(id, mesh);
  world.colliders.push({
    id,
    center: { x, y: centerY, z: zCenter },
    half: { x: width * 0.5, y: thickness * 0.5, z: length * 0.5 },
    kind: 'tilt',
    tiltZ: 0,
  });

  return mesh;
}

function addBlastProp(
  root: THREE.Group,
  world: PhysicsWorld,
  propMeshes: Map<string, THREE.Object3D>,
  id: string,
  pos: Vec3,
  radius: number,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
): THREE.Mesh {
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = `PROP_BLAST_${id}`;
  mesh.position.set(pos.x, pos.y + radius, pos.z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  root.add(mesh);

  propMeshes.set(id, mesh);
  world.blastProps.push({
    id,
    position: { x: pos.x, y: pos.y + radius, z: pos.z },
    velocity: { x: 0, y: 0, z: 0 },
    rotVel: { x: 0, y: 0, z: 0 },
    radius,
    active: true,
    blasted: false,
  });

  return mesh;
}

function addSignBoard(
  bag: ResourceBag,
  root: THREE.Group,
  glowSprites: THREE.Sprite[],
  name: string,
  label: string,
  pos: Vec3,
  width: number,
  height: number,
  bgHex: string,
  fgHex: string,
  emissiveColor: number,
  emissiveIntensity: number,
  glowHex: string,
): THREE.Mesh {
  const geo = trackGeo(bag, new THREE.BoxGeometry(width, height, 0.14));
  const mat = createSignMaterial(bag, label, bgHex, fgHex, emissiveColor, emissiveIntensity);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = `SIGN_${name}`;
  mesh.position.set(pos.x, pos.y, pos.z);
  root.add(mesh);

  if (emissiveIntensity > 1.0) {
    addGlowSprite(bag, root, glowSprites, pos, emissiveColor, glowHex, Math.max(width, height) * 1.4);
  }

  return mesh;
}

function addExitGate(
  bag: ResourceBag,
  root: THREE.Group,
  world: PhysicsWorld,
  glowSprites: THREE.Sprite[],
  zPos: number,
  ySurface: number,
  isFinish: boolean,
  zoneId: 1 | 2 | 3,
): void {
  const gateGroup = new THREE.Group();
  gateGroup.name = isFinish ? 'FINISH_EXIT' : 'ZONE_EXIT';
  gateGroup.position.set(0, ySurface, zPos);

  const pillarGeo = trackGeo(bag, new THREE.BoxGeometry(0.6, 4.4, 0.6));
  const pillarMat = trackMat(
    bag,
    new THREE.MeshStandardMaterial({
      color: isFinish ? 0xf59e0b : 0x10b981,
      emissive: isFinish ? 0xf59e0b : 0x10b981,
      emissiveIntensity: 1.5,
      roughness: 0.3,
    }),
  );

  const leftPillar = new THREE.Mesh(pillarGeo, pillarMat);
  leftPillar.position.set(-3.2, 2.2, 0);
  const rightPillar = new THREE.Mesh(pillarGeo, pillarMat);
  rightPillar.position.set(3.2, 2.2, 0);

  const headerGeo = trackGeo(bag, new THREE.BoxGeometry(7.0, 0.65, 0.65));
  const header = new THREE.Mesh(headerGeo, pillarMat);
  header.position.set(0, 4.5, 0);

  gateGroup.add(leftPillar, rightPillar, header);
  root.add(gateGroup);

  addSignBoard(
    bag,
    root,
    glowSprites,
    isFinish ? 'finish_exit' : 'zone_exit',
    'EXIT',
    { x: 0, y: ySurface + 5.3, z: zPos },
    3.2,
    1.1,
    isFinish ? '#78350f' : '#064e3b',
    '#ecfdf5',
    isFinish ? 0xfbbf24 : 0x34d399,
    1.6,
    isFinish ? 'rgba(251,191,36,0.9)' : 'rgba(52,211,153,0.9)',
  );

  world.triggers.push({
    id: isFinish ? 'finish_exit' : `zone_exit_${zoneId}`,
    center: { x: 0, y: ySurface + 2.2, z: zPos },
    half: { x: 3.8, y: 2.6, z: 2.2 },
    kind: isFinish ? 'finish_exit' : 'zone_exit',
    zone: zoneId,
  });
}

function addCheckpoint(
  bag: ResourceBag,
  root: THREE.Group,
  world: PhysicsWorld,
  id: string,
  zPos: number,
  ySurface: number,
  zoneId: 1 | 2 | 3,
): void {
  const mat = trackMat(
    bag,
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 1.25,
      roughness: 0.3,
    }),
  );
  const stripGeo = trackGeo(bag, new THREE.BoxGeometry(8.5, 0.08, 0.55));
  const strip = new THREE.Mesh(stripGeo, mat);
  strip.name = `CHECKPOINT_${id}`;
  strip.position.set(0, ySurface + 0.04, zPos);
  root.add(strip);

  world.triggers.push({
    id: `cp_${id}`,
    center: { x: 0, y: ySurface + 1.8, z: zPos },
    half: { x: 5.5, y: 2.2, z: 1.8 },
    kind: 'checkpoint',
    zone: zoneId,
  });
}

function populateHazardSpawns(hazardSpawns: Vec3[], lengthM: number, heightY: number): void {
  const dummy = [-2.6, 0, 2.6];
  let idx = 0;
  for (let z = -18; z > -lengthM + 16; z -= 14) {
    const laneX = dummy[idx % dummy.length] ?? 0;
    hazardSpawns.push({ x: laneX, y: heightY, z });
    idx += 1;
  }
}

function buildZone1Bpo(
  bag: ResourceBag,
  root: THREE.Group,
  world: PhysicsWorld,
  tiltMeshes: Map<string, THREE.Object3D>,
  propMeshes: Map<string, THREE.Object3D>,
  hazardSpawns: Vec3[],
  glowSprites: THREE.Sprite[],
  meta: ZoneMeta,
): void {
  const floorMat = trackMat(
    bag,
    new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.85, metalness: 0.05 }),
  );
  const tiltMat = trackMat(
    bag,
    new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.7, metalness: 0.1 }),
  );
  const deskMat = trackMat(
    bag,
    new THREE.MeshStandardMaterial({ color: 0xd6b88e, roughness: 0.65, metalness: 0.05 }),
  );
  const cubicleMat = trackMat(
    bag,
    new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.8, metalness: 0.05 }),
  );
  const glassMat = trackMat(
    bag,
    new THREE.MeshStandardMaterial({
      color: 0x93c5fd,
      roughness: 0.15,
      metalness: 0.2,
      transparent: true,
      opacity: 0.25,
    }),
  );
  const chairMat = trackMat(
    bag,
    new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.5, metalness: 0.2 }),
  );
  const coolerMat = trackMat(
    bag,
    new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.2, metalness: 0.1 }),
  );
  const lightStripMat = trackMat(
    bag,
    new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      emissive: 0xe0f2fe,
      emissiveIntensity: 1.45,
      roughness: 0.2,
    }),
  );

  // Main floor segments with jumpable quake cracks and tilting slabs
  addFloorSegment(bag, root, world, 'z1_floor_0', 0, 0, 6, -42, 12, 1.0, floorMat);
  addTiltSlab(bag, root, world, tiltMeshes, 'z1_slab_1', 0, 0, -50, 9.5, 11, 0.8, tiltMat);
  addFloorSegment(bag, root, world, 'z1_floor_1', 0, 0, -59, -98, 12, 1.0, floorMat);
  addFloorSegment(bag, root, world, 'z1_floor_2', 0, 0.4, -102.5, -132, 12, 1.0, floorMat);
  addTiltSlab(bag, root, world, tiltMeshes, 'z1_slab_2', 0, 0.4, -141, 9.5, 12, 0.8, tiltMat);
  addFloorSegment(bag, root, world, 'z1_floor_3', 0, 0.4, -150.5, -meta.lengthM - 4, 12, 1.0, floorMat);

  // Jumpable office desks along the corridor
  const deskPositions: Array<{ x: number; y: number; z: number; w: number }> = [
    { x: -2.2, y: 0, z: -18, w: 3.0 },
    { x: 2.4, y: 0, z: -32, w: 3.0 },
    { x: 0, y: 0, z: -70, w: 3.6 },
    { x: -2.5, y: 0, z: -86, w: 3.0 },
    { x: 2.2, y: 0.4, z: -116, w: 3.2 },
    { x: -1.8, y: 0.4, z: -160, w: 3.4 },
  ];
  deskPositions.forEach((d, i) => {
    addObstacleBox(bag, root, world, `z1_desk_${i}`, d.x, d.y, d.z, d.w, 0.85, 1.4, deskMat);
  });

  // Instanced side cubicles & water coolers (low draw calls)
  const cubicleGeo = trackGeo(bag, new THREE.BoxGeometry(2.2, 1.5, 2.4));
  const cubicleCount = 24;
  const cubicles = new THREE.InstancedMesh(cubicleGeo, cubicleMat, cubicleCount);
  cubicles.name = 'BPO_Cubicles';
  const dummy = new THREE.Object3D();
  for (let i = 0; i < cubicleCount; i += 1) {
    const side = i % 2 === 0 ? -4.8 : 4.8;
    const z = -10 - Math.floor(i / 2) * 14;
    dummy.position.set(side, 0.75, z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    cubicles.setMatrixAt(i, dummy.matrix);
  }
  cubicles.instanceMatrix.needsUpdate = true;
  root.add(cubicles);

  // Instanced water coolers
  const coolerGeo = trackGeo(bag, new THREE.CylinderGeometry(0.28, 0.3, 1.35, 8));
  const coolers = new THREE.InstancedMesh(coolerGeo, coolerMat, 6);
  coolers.name = 'BPO_WaterCoolers';
  for (let i = 0; i < 6; i += 1) {
    const side = i % 2 === 0 ? -4.2 : 4.2;
    dummy.position.set(side, 0.68, -22 - i * 26);
    dummy.updateMatrix();
    coolers.setMatrixAt(i, dummy.matrix);
  }
  coolers.instanceMatrix.needsUpdate = true;
  root.add(coolers);

  // Instanced fluorescent ceiling strips
  const stripGeo = trackGeo(bag, new THREE.BoxGeometry(5.5, 0.14, 0.45));
  const strips = new THREE.InstancedMesh(stripGeo, lightStripMat, 14);
  strips.name = 'BPO_FluorescentStrips';
  for (let i = 0; i < 14; i += 1) {
    dummy.position.set(0, 5.4, -8 - i * 12);
    dummy.updateMatrix();
    strips.setMatrixAt(i, dummy.matrix);
  }
  strips.instanceMatrix.needsUpdate = true;
  root.add(strips);

  // Glass window walls on left and right edges (lets Manila skyline shine through)
  const glassGeo = trackGeo(bag, new THREE.PlaneGeometry(meta.lengthM + 10, 5.8));
  const leftGlass = new THREE.Mesh(glassGeo, glassMat);
  leftGlass.name = 'BPO_WindowLeft';
  leftGlass.position.set(-6.1, 2.9, -meta.lengthM * 0.5);
  leftGlass.rotation.y = Math.PI * 0.5;
  const rightGlass = new THREE.Mesh(glassGeo, glassMat);
  rightGlass.name = 'BPO_WindowRight';
  rightGlass.position.set(6.1, 2.9, -meta.lengthM * 0.5);
  rightGlass.rotation.y = -Math.PI * 0.5;
  root.add(leftGlass, rightGlass);

  // Blastable office rolling chairs
  const chairGeo = trackGeo(bag, new THREE.BoxGeometry(0.65, 0.9, 0.65));
  const chairCoords: Vec3[] = [
    { x: 1.5, y: 0, z: -24 },
    { x: -1.6, y: 0, z: -64 },
    { x: 1.8, y: 0, z: -90 },
    { x: -1.4, y: 0.4, z: -124 },
    { x: 1.5, y: 0.4, z: -156 },
  ];
  chairCoords.forEach((p, i) => {
    addBlastProp(root, world, propMeshes, `z1_chair_${i}`, p, 0.45, chairGeo, chairMat);
  });

  // Generic PH office signage
  addSignBoard(
    bag,
    root,
    glowSprites,
    'fire_drill',
    'FIRE DRILL!',
    { x: 0, y: 4.5, z: -20 },
    3.6,
    1.0,
    '#7f1d1d',
    '#fef2f2',
    0xef4444,
    1.6,
    'rgba(239,68,68,0.85)',
  );
  addSignBoard(
    bag,
    root,
    glowSprites,
    'office_exit_mid',
    'EXIT',
    { x: 0, y: 4.5, z: -96 },
    2.6,
    0.9,
    '#064e3b',
    '#ecfdf5',
    0x22c55e,
    1.6,
    'rgba(34,197,94,0.85)',
  );

  addCheckpoint(bag, root, world, 'z1_1', -62, 0, 1);
  addCheckpoint(bag, root, world, 'z1_2', -126, 0.4, 1);
  addExitGate(bag, root, world, glowSprites, -meta.lengthM + 6, 0.4, false, 1);
  populateHazardSpawns(hazardSpawns, meta.lengthM, 6.2);
}

function buildZone2Mall(
  bag: ResourceBag,
  root: THREE.Group,
  world: PhysicsWorld,
  tiltMeshes: Map<string, THREE.Object3D>,
  propMeshes: Map<string, THREE.Object3D>,
  hazardSpawns: Vec3[],
  glowSprites: THREE.Sprite[],
  meta: ZoneMeta,
): THREE.Mesh {
  const tileMat = trackMat(
    bag,
    new THREE.MeshStandardMaterial({
      color: 0xe2dcd0,
      roughness: 0.16,
      metalness: 0.25,
    }),
  );
  const slipMat = trackMat(
    bag,
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      roughness: 0.08,
      metalness: 0.15,
      transparent: true,
      opacity: 0.72,
    }),
  );
  const tiltMat = trackMat(
    bag,
    new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.4, metalness: 0.15 }),
  );
  const kioskMat = trackMat(
    bag,
    new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.55, metalness: 0.05 }),
  );
  const columnMat = trackMat(
    bag,
    new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.4, metalness: 0.1 }),
  );
  const monoblocMat = trackMat(
    bag,
    new THREE.MeshStandardMaterial({ color: 0xe11d48, roughness: 0.45, metalness: 0.05 }),
  );

  // Main mall floors with quake cracks & tilt bridges
  addFloorSegment(bag, root, world, 'z2_floor_0', 0, 0, 6, -54, 14, 1.0, tileMat);
  addTiltSlab(bag, root, world, tiltMeshes, 'z2_slab_1', 0, 0, -63, 10, 12, 0.8, tiltMat);
  addFloorSegment(bag, root, world, 'z2_floor_1', 0, 0, -72.5, -126, 14, 1.0, tileMat);
  addTiltSlab(bag, root, world, tiltMeshes, 'z2_slab_2', 0, 0, -136, 10, 13, 0.8, tiltMat);
  addFloorSegment(bag, root, world, 'z2_floor_2', 0, 0, -146, -meta.lengthM - 4, 14, 1.0, tileMat);

  // Wet-floor slip patches (COL_SLIP)
  addFloorSegment(bag, root, world, 'z2_spill_1', -1.8, 0.03, -24, -36, 5.2, 0.06, slipMat, 'slip');
  addFloorSegment(bag, root, world, 'z2_spill_2', 1.6, 0.03, -86, -100, 5.6, 0.06, slipMat, 'slip');
  addFloorSegment(bag, root, world, 'z2_spill_3', 0, 0.03, -158, -172, 6.2, 0.06, slipMat, 'slip');

  // Glossy Mall Mirror quad (MAT_MALL_MIRROR) constrained to contiguous z2_floor_0 (z = 6..-54)
  const mirrorGeo = trackGeo(bag, new THREE.PlaneGeometry(12.5, 50));
  const mirrorMat = trackMat(
    bag,
    new THREE.MeshStandardMaterial({
      color: 0xdbeafe,
      roughness: 0.08,
      metalness: 0.75,
      transparent: true,
      opacity: 0.5,
    }),
  );
  const mirrorQuad = new THREE.Mesh(mirrorGeo, mirrorMat);
  mirrorQuad.name = 'MAT_MALL_MIRROR';
  mirrorQuad.rotation.x = -Math.PI * 0.5;
  mirrorQuad.position.set(0, 0.015, -28);
  root.add(mirrorQuad);

  // Food court kiosk obstacles
  addObstacleBox(bag, root, world, 'z2_kiosk_1', 2.8, 0, -44, 3.2, 1.1, 2.2, kioskMat);
  addObstacleBox(bag, root, world, 'z2_kiosk_2', -2.6, 0, -112, 3.2, 1.1, 2.2, kioskMat);
  addObstacleBox(bag, root, world, 'z2_kiosk_3', 2.2, 0, -178, 3.0, 1.0, 2.0, kioskMat);

  // Instanced mall columns along sides
  const colGeo = trackGeo(bag, new THREE.CylinderGeometry(0.55, 0.6, 7.5, 10));
  const columns = new THREE.InstancedMesh(colGeo, columnMat, 22);
  columns.name = 'Mall_Columns';
  const dummy = new THREE.Object3D();
  for (let i = 0; i < 22; i += 1) {
    const side = i % 2 === 0 ? -6.2 : 6.2;
    const z = -6 - Math.floor(i / 2) * 18;
    dummy.position.set(side, 3.75, z);
    dummy.updateMatrix();
    columns.setMatrixAt(i, dummy.matrix);
  }
  columns.instanceMatrix.needsUpdate = true;
  root.add(columns);

  // Blastable monobloc chair stacks
  const stackGeo = trackGeo(bag, new THREE.BoxGeometry(0.7, 1.15, 0.7));
  const stackCoords: Vec3[] = [
    { x: 1.8, y: 0, z: -20 },
    { x: -2.2, y: 0, z: -48 },
    { x: 2.0, y: 0, z: -80 },
    { x: -1.6, y: 0, z: -120 },
    { x: 1.8, y: 0, z: -154 },
    { x: -1.8, y: 0, z: -182 },
  ];
  stackCoords.forEach((p, i) => {
    addBlastProp(root, world, propMeshes, `z2_monobloc_${i}`, p, 0.5, stackGeo, monoblocMat);
  });

  // Generic PH mall signage
  addSignBoard(
    bag,
    root,
    glowSprites,
    'food_court',
    'FOOD COURT',
    { x: 0, y: 5.2, z: -18 },
    4.6,
    1.2,
    '#7c2d12',
    '#ffedd5',
    0xf97316,
    1.55,
    'rgba(249,115,22,0.85)',
  );
  addSignBoard(
    bag,
    root,
    glowSprites,
    'wet_floor',
    'WET FLOOR',
    { x: -2.6, y: 1.2, z: -23 },
    1.6,
    0.85,
    '#facc15',
    '#1e293b',
    0xfacc15,
    0.6,
    'rgba(250,204,21,0.5)',
  );
  addSignBoard(
    bag,
    root,
    glowSprites,
    'bayad_po',
    'BAYAD PO!',
    { x: 0, y: 5.0, z: -108 },
    4.0,
    1.1,
    '#1e3a8a',
    '#eff6ff',
    0x38bdf8,
    1.55,
    'rgba(56,189,248,0.85)',
  );

  addCheckpoint(bag, root, world, 'z2_1', -75, 0, 2);
  addCheckpoint(bag, root, world, 'z2_2', -148, 0, 2);
  addExitGate(bag, root, world, glowSprites, -meta.lengthM + 6, 0, false, 2);
  populateHazardSpawns(hazardSpawns, meta.lengthM, 7.4);

  return mirrorQuad;
}

function buildZone3Rooftop(
  bag: ResourceBag,
  root: THREE.Group,
  world: PhysicsWorld,
  tiltMeshes: Map<string, THREE.Object3D>,
  propMeshes: Map<string, THREE.Object3D>,
  hazardSpawns: Vec3[],
  glowSprites: THREE.Sprite[],
  meta: ZoneMeta,
): void {
  const concreteMat = trackMat(
    bag,
    new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.9, metalness: 0.05 }),
  );
  const bridgeMat = trackMat(
    bag,
    new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.75, metalness: 0.2 }),
  );
  const tankMat = trackMat(
    bag,
    new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.4, metalness: 0.25 }),
  );
  const tarpMat = trackMat(
    bag,
    new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.75, metalness: 0.02 }),
  );
  const coneMat = trackMat(
    bag,
    new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.4, metalness: 0.05 }),
  );
  const strobeMat = trackMat(
    bag,
    new THREE.MeshStandardMaterial({
      color: 0xfef2f2,
      emissive: 0xef4444,
      emissiveIntensity: 1.8,
      roughness: 0.2,
    }),
  );

  // Concrete rooftop ledges and skybridge spans with wider jumpable gaps
  addFloorSegment(bag, root, world, 'z3_roof_0', 0, 0, 6, -34, 11, 1.4, concreteMat);
  addTiltSlab(bag, root, world, tiltMeshes, 'z3_bridge_1', 0, 0.2, -43.5, 7.5, 12, 0.7, bridgeMat);
  addFloorSegment(bag, root, world, 'z3_roof_1', 0, 0.4, -53.5, -84, 11, 1.4, concreteMat);
  addTiltSlab(bag, root, world, tiltMeshes, 'z3_bridge_2', 0, 0.6, -94, 7.2, 12, 0.7, bridgeMat);
  addFloorSegment(bag, root, world, 'z3_roof_2', 0, 0.8, -104, -132, 11, 1.4, concreteMat);
  addTiltSlab(bag, root, world, tiltMeshes, 'z3_bridge_3', 0, 1.0, -142, 7.2, 12, 0.7, bridgeMat);
  addFloorSegment(bag, root, world, 'z3_helipad', 0, 1.0, -152, -meta.lengthM - 8, 14, 1.4, concreteMat);

  // Rooftop HVAC obstacles
  addObstacleBox(bag, root, world, 'z3_hvac_1', -2.0, 0, -22, 2.6, 1.0, 2.0, bridgeMat);
  addObstacleBox(bag, root, world, 'z3_hvac_2', 2.2, 0.4, -68, 2.8, 1.0, 2.0, bridgeMat);
  addObstacleBox(bag, root, world, 'z3_hvac_3', -1.8, 0.8, -118, 2.8, 1.0, 2.0, bridgeMat);

  // Water tank + sari-sari rooftop tarp props
  const tankGeo = trackGeo(bag, new THREE.CylinderGeometry(1.4, 1.4, 3.2, 12));
  const tank = new THREE.Mesh(tankGeo, tankMat);
  tank.name = 'Rooftop_WaterTank';
  tank.position.set(-4.8, 2.0, -64);
  tank.castShadow = true;
  root.add(tank);

  const tarpGeo = trackGeo(bag, new THREE.BoxGeometry(3.6, 0.12, 4.4));
  const tarp = new THREE.Mesh(tarpGeo, tarpMat);
  tarp.name = 'Rooftop_SariSariTarp';
  tarp.position.set(4.4, 3.2, -114);
  tarp.rotation.z = -0.15;
  root.add(tarp);

  // Warning strobes along skybridges (bloom > 1.1 + glow sprites)
  const strobeGeo = trackGeo(bag, new THREE.SphereGeometry(0.28, 8, 8));
  const strobeZs = [-35, -53, -85, -103, -133, -152];
  strobeZs.forEach((z, idx) => {
    const side = idx % 2 === 0 ? -4.2 : 4.2;
    const mesh = new THREE.Mesh(strobeGeo, strobeMat);
    mesh.name = `Rooftop_Strobe_${idx}`;
    mesh.position.set(side, 2.6, z);
    root.add(mesh);
    addGlowSprite(
      bag,
      root,
      glowSprites,
      { x: side, y: 2.6, z },
      0xef4444,
      'rgba(239,68,68,0.9)',
      2.1,
    );
  });

  // Helipad ring visual at finish
  const helipadGeo = trackGeo(bag, new THREE.RingGeometry(3.2, 3.8, 24));
  const helipadMat = trackMat(
    bag,
    new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      emissive: 0xf59e0b,
      emissiveIntensity: 1.4,
      side: THREE.DoubleSide,
    }),
  );
  const helipadRing = new THREE.Mesh(helipadGeo, helipadMat);
  helipadRing.name = 'Helipad_Ring';
  helipadRing.rotation.x = -Math.PI * 0.5;
  helipadRing.position.set(0, 1.04, -meta.lengthM + 6);
  root.add(helipadRing);

  // Blastable traffic cones
  const coneGeo = trackGeo(bag, new THREE.ConeGeometry(0.35, 0.85, 8));
  const coneCoords: Vec3[] = [
    { x: 1.5, y: 0, z: -16 },
    { x: -1.4, y: 0.4, z: -60 },
    { x: 1.6, y: 0.4, z: -78 },
    { x: -1.2, y: 0.8, z: -110 },
    { x: 1.4, y: 1.0, z: -160 },
  ];
  coneCoords.forEach((p, i) => {
    addBlastProp(root, world, propMeshes, `z3_cone_${i}`, p, 0.4, coneGeo, coneMat);
  });

  addCheckpoint(bag, root, world, 'z3_1', -56, 0.4, 3);
  addCheckpoint(bag, root, world, 'z3_2', -106, 0.8, 3);
  addExitGate(bag, root, world, glowSprites, -meta.lengthM + 6, 1.0, true, 3);
  populateHazardSpawns(hazardSpawns, meta.lengthM, 8.2);
}

/**
 * Builds a stylized chunky low-poly greybox zone and populates the PhysicsWorld
 * with colliders, triggers, and blastable props.
 */
export function buildGreyboxZone(meta: ZoneMeta, world: PhysicsWorld): BuiltZone {
  world.reset();

  const root = new THREE.Group();
  root.name = `Zone_${meta.id}_${meta.title}`;

  const bag: ResourceBag = {
    geometries: [],
    materials: [],
    textures: [],
  };

  const tiltMeshes = new Map<string, THREE.Object3D>();
  const propMeshes = new Map<string, THREE.Object3D>();
  const hazardSpawns: Vec3[] = [];
  const glowSprites: THREE.Sprite[] = [];
  let mirrorQuad: THREE.Mesh | null = null;

  if (meta.id === 1) {
    buildZone1Bpo(bag, root, world, tiltMeshes, propMeshes, hazardSpawns, glowSprites, meta);
  } else if (meta.id === 2) {
    mirrorQuad = buildZone2Mall(
      bag,
      root,
      world,
      tiltMeshes,
      propMeshes,
      hazardSpawns,
      glowSprites,
      meta,
    );
  } else {
    buildZone3Rooftop(bag, root, world, tiltMeshes, propMeshes, hazardSpawns, glowSprites, meta);
  }

  let disposed = false;

  return {
    root,
    tiltMeshes,
    hazardSpawns,
    propMeshes,
    mirrorQuad,
    glowSprites,
    dispose() {
      if (disposed) {
        return;
      }
      disposed = true;
      for (const geo of bag.geometries) {
        geo.dispose();
      }
      for (const mat of bag.materials) {
        mat.dispose();
      }
      for (const tex of bag.textures) {
        tex.dispose();
      }
      bag.geometries.length = 0;
      bag.materials.length = 0;
      bag.textures.length = 0;
      tiltMeshes.clear();
      propMeshes.clear();
      glowSprites.length = 0;
      root.clear();
    },
  };
}
