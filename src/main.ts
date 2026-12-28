import { SoundEngine } from './audio/sound';
import { ZoneAssetQueue, type ZoneId } from './core/assets';
import { EventBus, type GameEventMap } from './core/events';
import { createFixedLoop } from './core/loop';
import { detectInitialTier, QualityMonitor, type QualityTier } from './core/quality';
import {
  createDefaultLoadout,
  isDashActive,
  isShieldActive,
  stepAbilities,
  triggerAbility,
  type AbilityLoadout,
} from './game/abilities';
import { EarthquakeDirector } from './game/earthquake';
import { computeDrillGrade } from './game/grade';
import { RunStateMachine, type RunPhase } from './game/state';
import { ZONES } from './game/zones';
import {
  createPlayerState,
  DEFAULT_PLAYER_CONFIG,
  stepPlayer,
  type PlayerConfig,
} from './physics/controller';
import { DebrisPool, type DebrisItem } from './physics/debris';
import { PhysicsWorld, type Vec3 } from './physics/world';
import { createGameRenderer } from './render/renderer';
import type { BuiltZone } from './render/zone-builder';
import { GameHud } from './ui/hud';
import { attachInputListeners, TouchRouter } from './ui/touch';

interface DcpDebugState {
  phase: RunPhase;
  zone: ZoneId;
  tier: QualityTier;
  drawCalls: number;
  triangles: number;
  bonks: number;
  elapsedSec: number;
}

interface DcpDebugHandle {
  getState(): DcpDebugState;
}

declare global {
  interface Window {
    __DCP_DEBUG__?: DcpDebugHandle;
  }
}

const DASH_BOOST_MPS = 16;
const SHOCKWAVE_RADIUS_M = 5;
const SHOCKWAVE_DEBRIS_STRENGTH = 16;
const SHOCKWAVE_PROP_STRENGTH = 14;
const SHOCKWAVE_HOP_VY = 6.2;
const RESPAWN_CLEAR_RADIUS_M = 6;
const ZONE_SWAP_MIN_MS = 600;
const DEBRIS_POOL_CAPACITY = 48;
const PROP_GRAVITY = 26;

const DASH_PLAYER_CONFIG: PlayerConfig = {
  ...DEFAULT_PLAYER_CONFIG,
  cruiseSpeed: DEFAULT_PLAYER_CONFIG.cruiseSpeed + DASH_BOOST_MPS,
  gravity: 0,
  fallGravity: 0,
};

function probeWebGL2(): { supported: boolean; gpuRenderer?: string } {
  if (typeof WebGL2RenderingContext === 'undefined') {
    return { supported: false };
  }
  const probeCanvas = document.createElement('canvas');
  let gl: WebGL2RenderingContext | null = null;
  try {
    gl = probeCanvas.getContext('webgl2');
  } catch {
    return { supported: false };
  }
  if (!gl) {
    return { supported: false };
  }

  let gpuRenderer: string | undefined;
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (ext) {
      const raw = gl.getParameter(ext.UNMASKED_RENDERER_WEBGL);
      if (typeof raw === 'string' && raw.length > 0) {
        gpuRenderer = raw;
      }
    }
  } catch {
    // Renderer string is optional.
  }

  try {
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {
    // Ignore cleanup errors on probe context.
  }

  return { supported: true, gpuRenderer };
}

function showWebGLFallback(container: HTMLElement, title: string, message: string): void {
  if (container.querySelector('.dcp-webgl-fallback')) {
    return;
  }
  const overlay = document.createElement('div');
  overlay.className = 'dcp-webgl-fallback';
  overlay.setAttribute('role', 'alert');

  const card = document.createElement('div');
  card.className = 'dcp-webgl-fallback-card';

  const heading = document.createElement('h2');
  heading.textContent = title;

  const body = document.createElement('p');
  body.textContent = message;

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'dcp-webgl-fallback-btn';
  btn.textContent = 'Reload Game';
  btn.addEventListener('click', () => {
    window.location.reload();
  });

  card.append(heading, body, btn);
  overlay.appendChild(card);
  container.appendChild(overlay);
}

function detectIsMobile(): boolean {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  if (/Android|iPhone|iPad|iPod|Mobi/i.test(ua)) {
    return true;
  }
  return (navigator.maxTouchPoints ?? 0) > 1 && window.innerWidth < 1024;
}

function pickDebrisKind(zone: ZoneId): DebrisItem['kind'] {
  const roll = Math.random();
  if (zone === 1) {
    return roll < 0.65 ? 'tile' : 'chair';
  }
  if (zone === 2) {
    return roll < 0.55 ? 'chair' : 'tile';
  }
  return roll < 0.5 ? 'cone' : 'debris';
}

function bootstrap(): void {
  const appEl = document.getElementById('app') ?? document.body;
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
  const hudRoot = document.getElementById('hud-root') ?? appEl;

  if (!canvas) {
    showWebGLFallback(
      appEl,
      'Canvas Unavailable',
      'Could not initialize the game viewport. Please reload to try again.',
    );
    return;
  }

  const probe = probeWebGL2();
  if (!probe.supported) {
    showWebGLFallback(
      appEl,
      'WebGL2 Required',
      'Your browser or device does not currently expose WebGL2 graphics. Enable hardware acceleration or reload to try again.',
    );
    return;
  }

  const bus = new EventBus<GameEventMap>();
  const sound = new SoundEngine();
  const world = new PhysicsWorld(-12);
  const debris = new DebrisPool(DEBRIS_POOL_CAPACITY);
  const earthquake = new EarthquakeDirector();
  const runState = new RunStateMachine();
  const touchRouter = new TouchRouter();

  const deviceMemory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  const initialTier = detectInitialTier({
    isMobile: detectIsMobile(),
    deviceMemory,
    gpuRenderer: probe.gpuRenderer,
  });

  let rendererDisposed = false;
  let contextLost = false;
  let zoneSwapToken = 0;
  let activeSwapTimer: ReturnType<typeof setTimeout> | null = null;

  function clearActiveSwapTimer(): void {
    if (activeSwapTimer !== null) {
      clearTimeout(activeSwapTimer);
      activeSwapTimer = null;
    }
  }

  const qualityMonitor = new QualityMonitor(initialTier, (tier) => {
    renderer.applyQuality(qualityMonitor.getProfile());
    hud.setQualityTier(tier);
    bus.emit('quality:changed', { tier });
  });

  const renderer = createGameRenderer(canvas, qualityMonitor, () => {
    contextLost = true;
    clearActiveSwapTimer();
    zoneSwapToken += 1;
    loop.setPaused(true);
    loop.reset();
    showWebGLFallback(
      appEl,
      'Graphics Context Lost',
      'WebGL graphics were interrupted by the system. Reload to jump back into the earthquake drill.',
    );
  });

  const assetQueue = new ZoneAssetQueue(async (zone) => {
    const res = await fetch(ZONES[zone].modelPath, { method: 'HEAD' });
    const contentType = res.headers.get('content-type') ?? '';
    if (!res.ok || contentType.includes('text/html')) {
      throw new Error(`Using greybox fallback for zone ${zone}`);
    }
  });

  let currentBuiltZone: BuiltZone | null = null;
  let loadout: AbilityLoadout = createDefaultLoadout();
  let player = createPlayerState(ZONES[1].spawn);
  let currentCheckpoint: Vec3 = { ...ZONES[1].spawn };
  let lastCheckpointId: string | null = null;
  let playTimeSec = 0;
  let visualTimeSec = 0;

  function resetPlayerToPoint(point: Vec3): void {
    player.position.x = point.x;
    player.position.y = point.y;
    player.position.z = point.z;
    player.velocity.x = 0;
    player.velocity.y = 0;
    player.velocity.z = 0;
    player.grounded = false;
    player.slippery = false;
    player.coyoteTimer = 0;
    player.jumpBufferTimer = 0;
    player.dashActive = false;
    player.fellIntoVoid = false;
    player.facingYaw = 0;
  }

  function mountZoneAndResetPlayer(zone: ZoneId): void {
    const meta = ZONES[zone];
    currentBuiltZone = renderer.mountZone(meta, world);
    currentCheckpoint = { ...meta.spawn };
    lastCheckpointId = null;
    resetPlayerToPoint(currentCheckpoint);
    debris.clearWithinRadius({ x: 0, y: 0, z: 0 }, 10000);
    renderer.syncDebris(debris.items);
    renderer.syncPlayer(player, {
      shieldActive: false,
      dashActive: false,
      bonked: false,
      timeSec: visualTimeSec,
    });
  }

  function respawnAtCheckpoint(): void {
    const snap = runState.getSnapshot();
    loadout.dash.activeRemaining = 0;
    loadout.shockwave.activeRemaining = 0;
    if (loadout.shield.activeRemaining > 0) {
      loadout.shield.activeRemaining = 0;
      loadout.shield.cooldownRemaining = 0;
    }
    debris.clearWithinRadius(currentCheckpoint, RESPAWN_CLEAR_RADIUS_M);
    resetPlayerToPoint(currentCheckpoint);
    renderer.syncDebris(debris.items);
    bus.emit('player:respawn', { zone: snap.zone });
  }

  function triggerPlayerBonk(cause: 'hazard' | 'void'): void {
    if (!runState.triggerBonk(cause, isShieldActive(loadout))) {
      return;
    }
    const snap = runState.getSnapshot();
    sound.playBonk();
    earthquake.addTrauma(0.55);
    hud.setPhase('bonk');
    hud.showCaption('BONK! INGAT!', 'bonk');
    bus.emit('player:bonk', { cause, bonks: snap.bonks });
  }

  function blastWorldProps(origin: Vec3): number {
    const rSq = SHOCKWAVE_RADIUS_M * SHOCKWAVE_RADIUS_M;
    let newlyBlasted = 0;

    for (const prop of world.blastProps) {
      if (!prop.active) {
        continue;
      }
      const dx = prop.position.x - origin.x;
      const dy = prop.position.y - origin.y;
      const dz = prop.position.z - origin.z;
      const distSq = dx * dx + dy * dy + dz * dz;
      if (distSq > rSq) {
        continue;
      }

      const dist = Math.sqrt(distSq);
      const falloff = 0.4 + 0.6 * (1 - dist / SHOCKWAVE_RADIUS_M);
      const impulse = SHOCKWAVE_PROP_STRENGTH * falloff;
      const horiz = Math.hypot(dx, dz);
      const nx = horiz > 1e-4 ? dx / horiz : 0;
      const nz = horiz > 1e-4 ? dz / horiz : -1;

      prop.velocity.x += nx * impulse;
      prop.velocity.z += nz * impulse;
      prop.velocity.y = Math.max(prop.velocity.y, 0) + Math.max(4.5, impulse * 0.65);
      prop.rotVel.x += nz * impulse * 0.9;
      prop.rotVel.y += (Math.random() - 0.5) * 8;
      prop.rotVel.z -= nx * impulse * 0.9;

      if (!prop.blasted) {
        prop.blasted = true;
        newlyBlasted += 1;
      }
    }

    return newlyBlasted;
  }

  function stepBlastProps(dt: number): void {
    if (!currentBuiltZone) {
      return;
    }
    for (const prop of world.blastProps) {
      if (!prop.active || !prop.blasted) {
        continue;
      }
      prop.velocity.y -= PROP_GRAVITY * dt;
      prop.position.x += prop.velocity.x * dt;
      prop.position.y += prop.velocity.y * dt;
      prop.position.z += prop.velocity.z * dt;

      const mesh = currentBuiltZone.propMeshes.get(prop.id);
      if (mesh) {
        mesh.position.set(prop.position.x, prop.position.y, prop.position.z);
        mesh.rotation.x += prop.rotVel.x * dt;
        mesh.rotation.y += prop.rotVel.y * dt;
        mesh.rotation.z += prop.rotVel.z * dt;
      }

      if (prop.position.y < world.voidY - 12) {
        prop.active = false;
        if (mesh) {
          mesh.visible = false;
        }
      }
    }
  }

  function spawnFallingHazard(zone: ZoneId): void {
    const activeCap = qualityMonitor.getProfile().maxActiveDebris;
    if (debris.activeCount() >= activeCap) {
      return;
    }

    let spawnPos: Vec3 | null = null;
    if (currentBuiltZone && currentBuiltZone.hazardSpawns.length > 0) {
      const candidates = currentBuiltZone.hazardSpawns.filter(
        (p) => p.z <= player.position.z - 6 && p.z >= player.position.z - 22,
      );
      if (candidates.length > 0) {
        const picked = candidates[Math.floor(Math.random() * candidates.length)]!;
        spawnPos = {
          x: picked.x + (Math.random() - 0.5) * 2.2,
          y: picked.y,
          z: picked.z,
        };
      }
    }

    if (!spawnPos) {
      spawnPos = {
        x: Math.max(-4.5, Math.min(4.5, player.position.x + (Math.random() - 0.5) * 4.2)),
        y: player.position.y + 7.2,
        z: player.position.z - (10 + Math.random() * 8),
      };
    }

    debris.spawn({
      kind: pickDebrisKind(zone),
      pos: spawnPos,
      vel: {
        x: (Math.random() - 0.5) * 1.4,
        y: -1.5,
        z: (Math.random() - 0.5) * 1.4,
      },
      rot: {
        x: Math.random() * Math.PI,
        y: Math.random() * Math.PI,
        z: Math.random() * Math.PI,
      },
      rotVel: {
        x: (Math.random() - 0.5) * 5,
        y: (Math.random() - 0.5) * 5,
        z: (Math.random() - 0.5) * 5,
      },
      radius: 0.36,
      life: 5.5,
      isHazard: true,
    });
  }

  function checkDebrisCollisions(): void {
    const shielded = isShieldActive(loadout);
    const bodyY = player.position.y + (shielded ? 1.45 : 0.92);
    const hitRadius = shielded ? 0.95 : 0.58;

    for (const item of debris.items) {
      if (!item.active || !item.isHazard) {
        continue;
      }
      const dx = item.pos.x - player.position.x;
      const dy = item.pos.y - bodyY;
      const dz = item.pos.z - player.position.z;
      const minDist = item.radius + hitRadius;

      if (dx * dx + dy * dy + dz * dz > minDist * minDist) {
        continue;
      }

      if (shielded) {
        item.isHazard = false;
        const side = dx >= 0 ? 1 : -1;
        item.vel.x = side * 6.5;
        item.vel.y = 8.5;
        item.vel.z = -5.5;
        item.rotVel.x += 7;
        item.rotVel.z -= side * 7;
        runState.recordDeflected();
        sound.playDeflect();
        hud.showCaption('BONK! COVERED!', 'hype');
      } else {
        item.isHazard = false;
        item.active = false;
        triggerPlayerBonk('hazard');
        return;
      }
    }
  }

  function startZoneSwap(fromZone: ZoneId, nextZone: ZoneId): void {
    clearActiveSwapTimer();
    zoneSwapToken += 1;
    const token = zoneSwapToken;

    runState.enterZoneSwap(nextZone);
    touchRouter.reset();
    sound.playAlarm();
    bus.emit('zone:swap-start', { from: fromZone, to: nextZone });
    hud.setPhase('zone_swap', {
      swapHeadline: ZONES[nextZone].swapHeadline,
      swapLoading: true,
    });

    const minDelay = new Promise<void>((resolve) => {
      activeSwapTimer = setTimeout(() => {
        activeSwapTimer = null;
        resolve();
      }, ZONE_SWAP_MIN_MS);
    });

    void Promise.all([assetQueue.ensureReady(nextZone), minDelay]).then(() => {
      if (rendererDisposed || contextLost || token !== zoneSwapToken) {
        return;
      }
      hud.setPhase('zone_swap', {
        swapHeadline: ZONES[nextZone].swapHeadline,
        swapLoading: false,
      });

      mountZoneAndResetPlayer(nextZone);
      earthquake.reset();
      runState.completeZoneSwap(nextZone);
      hud.setPhase('playing');
      bus.emit('zone:swap-ready', { zone: nextZone });
      bus.emit('zone:enter', { zone: nextZone, title: ZONES[nextZone].title });

      if (nextZone === 2) {
        hud.showCaption('FOOD COURT! INGAT SA BASANG SAHIG!', 'info');
        void assetQueue.prefetch(3);
      } else if (nextZone === 3) {
        hud.showCaption('ROOFTOP SKYBRIDGE! TAKBO!', 'hype');
      }
    });
  }

  function finishRun(quitEarly: boolean): void {
    clearActiveSwapTimer();
    zoneSwapToken += 1;
    touchRouter.reset();

    if (quitEarly) {
      const prev = runState.getSnapshot();
      runState.quit();
      bus.emit('run:quit', { elapsedSec: prev.elapsedSec, zone: prev.zone });
    } else {
      runState.finish();
      sound.playFinish();
      hud.showCaption('NAKALIGTAS!', 'hype');
    }

    const finalSnap = runState.getSnapshot();
    const grade = computeDrillGrade(finalSnap);
    hud.setPhase('finish', { grade });
    bus.emit('run:finish', {
      elapsedSec: finalSnap.elapsedSec,
      bonks: finalSnap.bonks,
      quitEarly: finalSnap.quitEarly,
    });
  }

  function startNewRun(): void {
    sound.unlock();
    clearActiveSwapTimer();
    zoneSwapToken += 1;
    touchRouter.reset();

    loadout = createDefaultLoadout();
    earthquake.reset();
    playTimeSec = 0;

    mountZoneAndResetPlayer(1);
    runState.start();
    hud.setPhase('playing');
    hud.showCaption('DUCK! COVER! TAKBO!', 'hype');
    sound.playAlarm();
    bus.emit('zone:enter', { zone: 1, title: ZONES[1].title });

    void assetQueue.prefetch(2);
  }

  const hud = new GameHud(hudRoot, {
    onPlay: () => {
      startNewRun();
    },
    onRespawn: () => {
      if (runState.getSnapshot().phase === 'playing') {
        respawnAtCheckpoint();
      }
    },
    onQuit: () => {
      const phase = runState.getSnapshot().phase;
      if (phase === 'playing' || phase === 'bonk' || phase === 'zone_swap') {
        finishRun(true);
      }
    },
    onToggleMute: () => {
      sound.unlock();
      const nextMuted = !sound.isMuted();
      sound.setMuted(nextMuted);
      hud.setMuted(nextMuted);
    },
    onToggleQuality: () => {
      const nextTier: QualityTier =
        qualityMonitor.getProfile().tier === 'high' ? 'low' : 'high';
      qualityMonitor.forceTier(nextTier);
    },
    onPlayAgain: () => {
      startNewRun();
    },
  });

  hud.setQualityTier(initialTier);
  hud.setMuted(false);
  hud.setPhase('title');

  const detachInputs = attachInputListeners(
    canvas,
    hud.getActionButtons(),
    touchRouter,
    () => {
      sound.unlock();
    },
  );

  // Boot Zone 1 greybox immediately (zero blocked spinner) and quietly prefetch Zone 2.
  mountZoneAndResetPlayer(1);
  void assetQueue.prefetch(2);

  function stepSimulation(dt: number): void {
    visualTimeSec += dt;
    const input = touchRouter.consumeSnapshot();
    const snap = runState.getSnapshot();

    if (snap.phase === 'title' || snap.phase === 'finish' || snap.phase === 'zone_swap') {
      return;
    }

    if (snap.phase === 'bonk') {
      const { respawnReady } = runState.tick(dt);
      debris.step(dt, currentCheckpoint.y);
      stepBlastProps(dt);
      if (respawnReady) {
        respawnAtCheckpoint();
        hud.setPhase('playing');
      }
      return;
    }

    // Active 'playing' phase
    if (input.respawnPressed) {
      respawnAtCheckpoint();
      return;
    }

    runState.tick(dt);
    playTimeSec += dt;

    // 1. Abilities
    for (const abilityId of input.abilityQueue) {
      if (!triggerAbility(loadout, abilityId)) {
        continue;
      }
      runState.recordAbilityUsed();
      bus.emit('ability:triggered', { id: abilityId });

      if (abilityId === 'dash') {
        sound.playDash();
        hud.showCaption('LATE NA!!', 'hype');
        player.velocity.z = Math.min(
          player.velocity.z,
          -(DEFAULT_PLAYER_CONFIG.cruiseSpeed + DASH_BOOST_MPS),
        );
        player.velocity.y = Math.max(0, player.velocity.y);
      } else if (abilityId === 'shield') {
        sound.playShield();
        hud.showCaption('DUCK & COVER!', 'info');
      } else if (abilityId === 'shockwave') {
        sound.playShockwave();
        hud.showCaption('BAYAD PO!!', 'hype');
        renderer.triggerShockwaveVisual(player.position);
        earthquake.addTrauma(0.35);
        player.velocity.y = Math.max(player.velocity.y, SHOCKWAVE_HOP_VY);
        player.grounded = false;
        debris.applyShockwave(player.position, SHOCKWAVE_RADIUS_M, SHOCKWAVE_DEBRIS_STRENGTH);
        const blasted = blastWorldProps(player.position);
        if (blasted > 0) {
          runState.recordPropsBlasted(blasted);
        }
      }
    }

    const becameReady = stepAbilities(loadout, dt);
    for (const readyId of becameReady) {
      bus.emit('ability:ready', { id: readyId });
    }
    player.dashActive = isDashActive(loadout);

    // 2. Earthquake Director: tilt colliders/meshes, camera trauma, falling debris
    const quake = earthquake.sample(playTimeSec, snap.zone);
    for (const collider of world.colliders) {
      if (collider.kind === 'tilt') {
        collider.tiltZ = quake.tiltAngleRad;
        const mesh = currentBuiltZone?.tiltMeshes.get(collider.id);
        if (mesh) {
          mesh.rotation.z = quake.tiltAngleRad;
        }
      }
    }
    renderer.setCameraTrauma(Math.max(quake.trauma, quake.intensity * 0.25));
    if (quake.shouldSpawnHazard) {
      spawnFallingHazard(snap.zone);
    }

    // 3. Player controller step
    const wasGrounded = player.grounded;
    const wasCoyote = !player.grounded && player.coyoteTimer > 0;
    const activeCfg = player.dashActive ? DASH_PLAYER_CONFIG : DEFAULT_PLAYER_CONFIG;
    const stepRes = stepPlayer(
      player,
      world,
      {
        steerX: input.steerX,
        throttleY: input.throttleY,
        jumpPressed: input.jumpPressed,
        jumpHeld: input.jumpHeld,
      },
      dt,
      activeCfg,
    );

    if (stepRes.jumped) {
      sound.playJump();
      bus.emit('player:jump', { coyote: wasCoyote && !wasGrounded });
    }

    if (stepRes.bonkReason === 'void') {
      triggerPlayerBonk('void');
      return;
    }

    // 4. Debris & blasted props physics + hazard collision check
    debris.step(dt, Math.min(currentCheckpoint.y, 0));
    stepBlastProps(dt);
    checkDebrisCollisions();

    if (runState.getSnapshot().phase !== 'playing') {
      return;
    }

    // 5. Trigger volumes (checkpoint, zone_exit, finish_exit)
    const trigger = world.overlapsTrigger(
      player.position,
      DEFAULT_PLAYER_CONFIG.radius,
      DEFAULT_PLAYER_CONFIG.height,
    );
    if (trigger) {
      if (trigger.kind === 'checkpoint') {
        if (trigger.id !== lastCheckpointId) {
          lastCheckpointId = trigger.id;
          currentCheckpoint = {
            x: trigger.center.x,
            y: Math.max(0, trigger.center.y - 1.8) + 0.05,
            z: trigger.center.z,
          };
          hud.showCaption('CHECKPOINT! TAKBO!', 'info');
        }
      } else if (trigger.kind === 'zone_exit') {
        if (snap.zone === 1) {
          startZoneSwap(1, 2);
        } else if (snap.zone === 2) {
          startZoneSwap(2, 3);
        }
      } else if (trigger.kind === 'finish_exit') {
        finishRun(false);
      }
    }
  }

  function renderFrame(_alpha: number, frameDt: number): void {
    const snap = runState.getSnapshot();

    renderer.syncPlayer(player, {
      shieldActive: isShieldActive(loadout),
      dashActive: isDashActive(loadout),
      bonked: snap.phase === 'bonk',
      timeSec: visualTimeSec,
    });
    renderer.syncDebris(debris.items);
    renderer.render(frameDt > 0 ? frameDt : 1 / 60);

    hud.updateTelemetry(snap, ZONES[snap.zone].hudTag, loadout);
    hud.updateStick(touchRouter.getStickState());
  }

  const loop = createFixedLoop({
    step: stepSimulation,
    render: renderFrame,
  });

  // Viewport resize handling
  const handleResize = (): void => {
    renderer.resize(window.innerWidth, window.innerHeight);
  };
  window.addEventListener('resize', handleResize);
  handleResize();

  // Pause & reset delta on visibilitychange so returning never teleports the player
  const handleVisibilityChange = (): void => {
    if (document.visibilityState === 'hidden') {
      loop.setPaused(true);
      loop.reset();
      touchRouter.reset();
    } else if (!contextLost) {
      lastRafMs = performance.now();
      loop.reset();
      loop.setPaused(false);
    }
  };
  document.addEventListener('visibilitychange', handleVisibilityChange);

  // Read-only debug handle for Playwright E2E verification
  window.__DCP_DEBUG__ = {
    getState(): DcpDebugState {
      const snap = runState.getSnapshot();
      const stats = renderer.getStats();
      return {
        phase: snap.phase,
        zone: snap.zone,
        tier: stats.tier,
        drawCalls: stats.drawCalls,
        triangles: stats.triangles,
        bonks: snap.bonks,
        elapsedSec: snap.elapsedSec,
      };
    },
  };

  let rafId = 0;
  let lastRafMs = performance.now();

  const onAnimationFrame = (nowMs: number): void => {
    if (rendererDisposed) {
      return;
    }
    rafId = window.requestAnimationFrame(onAnimationFrame);

    const rawMs = Math.max(0, nowMs - lastRafMs);
    lastRafMs = nowMs;

    if (!loop.isPaused() && !contextLost && rawMs > 0) {
      const phase = runState.getSnapshot().phase;
      if (phase === 'playing' || phase === 'bonk') {
        qualityMonitor.recordFrameMs(rawMs);
      }
    }

    loop.advance(rawMs / 1000);
  };

  rafId = window.requestAnimationFrame(onAnimationFrame);

  // Clean teardown on page unload
  window.addEventListener('beforeunload', () => {
    rendererDisposed = true;
    window.cancelAnimationFrame(rafId);
    clearActiveSwapTimer();
    window.removeEventListener('resize', handleResize);
    document.removeEventListener('visibilitychange', handleVisibilityChange);
    detachInputs();
    hud.dispose();
    sound.dispose();
    renderer.dispose();
    bus.clear();
  });
}

bootstrap();
