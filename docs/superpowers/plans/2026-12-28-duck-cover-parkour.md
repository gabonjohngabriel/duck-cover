# Duck, Cover, and Parkour! Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a solo, mobile-first, Three.js 3D comedic Metro Manila earthquake-escape parkour game across 3 staged zones (~60–90s) with 3 cooldown meme abilities, auto High/Low graphics tiers, a client-side `1080×1920` Official Drill Grade share card, and an automated Blender → GLB optimization/budget pipeline.

**Architecture:** Greybox-first modular TypeScript architecture built on Vite + Three.js with zero UI framework and zero physics WASM. Pure deterministic simulation (`src/physics/`, `src/game/`, `src/core/`) has zero DOM/Three.js imports so Vitest tests run directly; a typed event bus drives `src/render/`, `src/audio/`, and `src/ui/`. Levels load via a strict naming contract (`COL_BOX_*`, `HAZARD_TILT_*`, `PROP_BLAST_*`, `CHECKPOINT_*`, `ZONE_EXIT`, `FINISH_EXIT`, `MAT_MALL_MIRROR`, `BG_SKYLINE`) backed by procedural greybox zone builders until final Blender/Poly Haven/`Mesh2Motion`/`blosm` assets drop into `public/assets/`.

**Tech Stack:** Vite `6.x`, TypeScript `5.x` (strict), `three` (`AgXToneMapping`, `PMREMGenerator`, `RGBELoader`, `GLTFLoader`, `DRACOLoader`, `KTX2Loader`, `Reflector`, lazy `EffectComposer`/`UnrealBloomPass`), native Web Audio API, Vitest, Playwright, `@gltf-transform/cli`, Blender Python exporter (`scripts/export-glb.py`).

**Spec:** [2026-12-28-duck-cover-parkour-design.md](../specs/2026-12-28-duck-cover-parkour-design.md)

## Global Constraints

- Platform: Mobile browser first (portrait `9:16` adaptive with landscape support; FOV `62°` portrait / `50°` landscape); desktop WASD/hotkey bonus.
- Infrastructure budget: `\$0` ceiling (static build only, zero backend, zero accounts, zero external CDNs for decoders, zero ads/payments).
- Core JS + CSS budget: `<= 220 KB` gzipped.
- Asset payload budgets: Boot + Zone 1 `<= 2.5 MB`; Zones 2 & 3 lazy `<= 1.8 MB` each; total `<= 6.5 MB`; per-zone HDRI (`256×128`) `<= 100 KB`.
- Render budgets: High tier `<= 90,000` visible tris, `<= 110` draw calls, `1× 1024px` tight shadow frustum, half-res `Reflector` (Zone 2 only), half-res selective `UnrealBloom` (`threshold > 1.0`), pixel ratio `<= 1.75`, `48` pooled debris; Low tier `<= 45,000` tris, `<= 60` draw calls, baked AO + blob shadow, PMREM-only reflections, no `EffectComposer` (additive glow sprites), pixel ratio `<= 1.25`, `24` pooled debris.
- Physics units & constants: SI (`meters`, `seconds`, `m/s`, `radians`); fixed `60 Hz` step; `dt` clamped `<= 0.05s`; auto-sprint `8.5 m/s` (boost `+2.0 m/s`, brake `-3.0 m/s`); jump `11.5 m/s`; gravity `28 m/s²` (fall `34 m/s²`); coyote `110 ms`; jump buffer `120 ms`.
- Safety & tone: *"Duck, Cover, and Parkour!"* drill-satire only (zero gore/real-disaster grit, zero real people/trademarked logos, zero copyrighted trending audio).
- Verification note: `node v26.12.1` and `npm 12.0.2` are installed; `blender` is not currently in `PATH`, so runtime tasks MUST pass using greybox placeholders without requiring Blender CLI execution.

## Review Focus

1. **Multi-touch isolation (left thumbstick + right-thumb action buttons):** Holding the floating left thumbstick and simultaneously tapping `JUMP` or an ability button must never drop steering or miss the tap. → pinned in Task 6 (`tests/unit/touch.test.ts`).
2. **Background tab / phone call resume spike:** Returning after `> 5s` inactive must clamp elapsed `dt <= 0.05s` and pause cleanly so the player never teleports into the void. → pinned in Task 1 (`tests/unit/loop.test.ts`).
3. **Respawn under falling debris / mid-bonk:** `< 0.4s` checkpoint respawn must clear active hazards in the spawn safe zone, reset velocity, avoid double-incrementing bonks, and keep the run timer running. → pinned in Task 4 (`tests/unit/state.test.ts`).
4. **Slow-4G prefetch miss at `ZONE_EXIT`:** Crossing `ZONE_EXIT` before the next zone finishes downloading must hold inside the elevator-slam transition with timer/sim paused instead of throwing or spawning into empty space. → pinned in Task 2 (`tests/unit/assets.test.ts`) & Task 4 (`tests/unit/state.test.ts`).
5. **Restricted in-app WebView blocking Web Share API:** When `navigator.canShare` / `navigator.share({ files })` throws or is unsupported, the Drill Grade screen must surface working `Download PNG` and `Copy Caption` fallbacks with zero unhandled rejections. → pinned in Task 7 (`tests/unit/share-card.test.ts`).

---

### Task 1: Project Scaffold, Event Bus & Fixed-Timestep Loop

**Files:**
- Create: `package.json`, `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`, `.gitignore`, `index.html`, `src/styles.css`
- Create: `src/core/events.ts`, `src/core/loop.ts`
- Test: `tests/unit/events.test.ts`, `tests/unit/loop.test.ts`

**Interfaces:**
- Produces:
  - `export type GameEventMap` covering `'ability:triggered' | 'ability:ready' | 'player:jump' | 'player:bonk' | 'player:respawn' | 'zone:enter' | 'zone:swap-start' | 'zone:swap-ready' | 'run:finish' | 'run:quit' | 'caption:show' | 'quality:changed'`
  - `export class EventBus<T extends Record<string, unknown>>` with `on<K>(event: K, fn: (payload: T[K]) => void): () => void`, `emit<K>(event: K, payload: T[K]): void`, `clear(): void`
  - `export const FIXED_DT = 1 / 60`, `export const MAX_FRAME_DT = 0.05`
  - `export function createFixedLoop(opts: { fixedDt?: number; maxFrameDt?: number; step: (dt: number) => void; render: (alpha: number, frameDt: number) => void }): { advance(rawDtSec: number): number; setPaused(paused: boolean): void; reset(): void; isPaused(): boolean }`

- [ ] **Step 1: Initialize git & project config**
  Run `git init` in `d:\Programming\SoarByte\Apps\game`. Add `.gitignore` (ignoring `node_modules/`, `dist/`, `assets-src/exported/`, `playwright-report/`, `test-results/`, `*.local`), `package.json` (with scripts `dev`, `build`, `preview`, `typecheck`, `test`, `test:e2e`, `assets:optimize`, `assets:check`), strict `tsconfig.json` (`noEmit`, `strict`, `target: "ES2022"`), `vite.config.ts`, `vitest.config.ts` (node env for `tests/unit/`), minimal `index.html`, and base `src/styles.css` (`touch-action: none` on game canvas, `viewport-fit=cover`). Install `three`, `@types/three`, `typescript`, `vite`, `vitest`.

- [ ] **Step 2: Write failing tests for `EventBus` and `createFixedLoop`**
  In `tests/unit/events.test.ts`: assert subscribers receive typed payloads, returned unsubscribe removes only that listener, `clear()` empties all.
  In `tests/unit/loop.test.ts`: assert:
  - `advance(0.05)` calls `step` 3 times with `FIXED_DT` (`1/60`) and passes interpolation `alpha` in `[0, 1)`.
  - `advance(10.0)` clamps `rawDtSec` to `MAX_FRAME_DT` (`0.05`) so a background-tab resume never triggers >3 simulation steps (Review Focus #2).
  - `setPaused(true)` causes `advance(0.03)` to invoke `step` `0` times while still allowing `render`.

- [ ] **Step 3: Run tests to verify failure**
  Run: `npm test -- tests/unit/events.test.ts tests/unit/loop.test.ts`
  Expected: FAIL (`Cannot find module` for `src/core/events` and `src/core/loop`).

- [ ] **Step 4: Implement `src/core/events.ts` and `src/core/loop.ts`**
  Keep both zero-DOM and zero-Three.js.

- [ ] **Step 5: Run tests & typecheck**
  Run: `npm test -- tests/unit/events.test.ts tests/unit/loop.test.ts && npm run typecheck`
  Expected: PASS, exit 0.

- [ ] **Step 6: Commit**
  ```bash
  git add .gitignore package.json package-lock.json tsconfig.json vite.config.ts vitest.config.ts index.html src/styles.css src/core/events.ts src/core/loop.ts tests/unit/events.test.ts tests/unit/loop.test.ts
  git commit -m "chore: scaffold project, event bus, and fixed-timestep loop"
  ```

---

### Task 2: Auto Quality-Tier Machine & Progressive Asset Loader

**Files:**
- Create: `src/core/quality.ts`, `src/core/assets.ts`
- Test: `tests/unit/quality.test.ts`, `tests/unit/assets.test.ts`

**Interfaces:**
- Produces:
  - `export type QualityTier = 'high' | 'low'`
  - `export interface QualityProfile { tier: QualityTier; pixelRatioCap: number; maxVisibleTris: number; maxDrawCalls: number; maxActiveDebris: number; useShadowMap: boolean; useBloom: boolean; useMallMirror: boolean }`
  - `export function detectInitialTier(signals: { isMobile: boolean; deviceMemory?: number; gpuRenderer?: string }): QualityTier`
  - `export class QualityMonitor` with `constructor(initial: QualityTier, onChange?: (tier: QualityTier) => void)`, `recordFrameMs(ms: number): QualityTier`, `forceTier(tier: QualityTier): void`, `getProfile(): QualityProfile`
  - `export type ZoneId = 1 | 2 | 3`
  - `export type AssetLoadState = 'idle' | 'loading' | 'ready' | 'fallback'`
  - `export class ZoneAssetQueue` with `constructor(fetcher: (zone: ZoneId) => Promise<void>)`, `prefetch(zone: ZoneId): Promise<AssetLoadState>`, `ensureReady(zone: ZoneId): Promise<AssetLoadState>`, `getState(zone: ZoneId): AssetLoadState`

- [ ] **Step 1: Write failing tests**
  In `tests/unit/quality.test.ts`:
  - `detectInitialTier`: desktop returns `'high'`; mobile with `deviceMemory: 4` returns `'low'`; mobile with `deviceMemory: 8` and non-low-end GPU returns `'high'`.
  - `QualityMonitor`: ignores first `120` warm-up frames (`~2s`), computes rolling `90`-frame median FPS; when median `< 42 fps` on `'high'`, downgrades **once** to `'low'` and fires `onChange`; feeding fast frames afterwards does NOT oscillate back up unless `forceTier('high')` is called.
  - `getProfile()` matches exact spec values (`pixelRatioCap` `1.75`/`1.25`, `maxActiveDebris` `48`/`24`, `maxDrawCalls` `110`/`60`, `maxVisibleTris` `90000`/`45000`).
  In `tests/unit/assets.test.ts`:
  - `prefetch(2)` deduplicates concurrent calls (fetcher invoked once).
  - `ensureReady(2)` awaits in-flight slow prefetch instead of rejecting or returning early (Review Focus #4).
  - When fetcher rejects (missing GLB in greybox mode or offline error), transitions to `'fallback'` cleanly without unhandled rejection so procedural greybox builder takes over.

- [ ] **Step 2: Run tests to verify failure**
  Run: `npm test -- tests/unit/quality.test.ts tests/unit/assets.test.ts`
  Expected: FAIL (`Cannot find module`).

- [ ] **Step 3: Implement `src/core/quality.ts` and `src/core/assets.ts`**
  Keep both pure TypeScript with injected `signals`/`fetcher` for deterministic testing.

- [ ] **Step 4: Run tests & typecheck**
  Run: `npm test -- tests/unit/quality.test.ts tests/unit/assets.test.ts && npm run typecheck`
  Expected: PASS, exit 0.

- [ ] **Step 5: Commit**
  ```bash
  git add src/core/quality.ts src/core/assets.ts tests/unit/quality.test.ts tests/unit/assets.test.ts
  git commit -m "feat: add auto quality-tier monitor and progressive zone loader"
  ```

---

### Task 3: Pure Arcade Physics World, Player Controller & Pooled Debris

**Files:**
- Create: `src/physics/world.ts`, `src/physics/controller.ts`, `src/physics/debris.ts`
- Test: `tests/unit/controller.test.ts`, `tests/unit/debris.test.ts`

**Interfaces:**
- Produces:
  - `export interface Vec3 { x: number; y: number; z: number }`
  - `export interface BoxCollider { id: string; center: Vec3; half: Vec3; kind: 'solid' | 'slip' | 'tilt'; tiltZ?: number; velocity?: Vec3 }`
  - `export interface TriggerVolume { id: string; center: Vec3; half: Vec3; kind: 'checkpoint' | 'zone_exit' | 'finish_exit'; zone?: 1 | 2 | 3 }`
  - `export interface BlastProp { id: string; position: Vec3; velocity: Vec3; rotVel: Vec3; radius: number; active: boolean; blasted: boolean }`
  - `export class PhysicsWorld` with `colliders: BoxCollider[]`, `triggers: TriggerVolume[]`, `blastProps: BlastProp[]`, `voidY: number`, `reset(): void`, `overlapsTrigger(pos: Vec3, radius: number, height: number): TriggerVolume | null`
  - `export interface MoveInput { steerX: number; throttleY: number; jumpPressed: boolean; jumpHeld: boolean }`
  - `export interface PlayerConfig { radius: number; height: number; cruiseSpeed: number; boostBonus: number; brakePenalty: number; lateralSpeed: number; jumpVelocity: number; gravity: number; fallGravity: number; coyoteSec: number; jumpBufferSec: number }`
  - `export const DEFAULT_PLAYER_CONFIG: PlayerConfig` (`cruiseSpeed: 8.5`, `boostBonus: 2.0`, `brakePenalty: 3.0`, `jumpVelocity: 11.5`, `gravity: 28`, `fallGravity: 34`, `coyoteSec: 0.11`, `jumpBufferSec: 0.12`)
  - `export interface PlayerState { position: Vec3; velocity: Vec3; grounded: boolean; slippery: boolean; coyoteTimer: number; jumpBufferTimer: number; dashActive: boolean; fellIntoVoid: boolean; facingYaw: number }`
  - `export function createPlayerState(spawn: Vec3, facingYaw?: number): PlayerState`
  - `export function stepPlayer(player: PlayerState, world: PhysicsWorld, input: MoveInput, dt: number, cfg?: PlayerConfig): { jumped: boolean; landed: boolean; bonkReason: 'void' | null }`
  - `export interface DebrisItem { active: boolean; kind: 'tile' | 'chair' | 'cone' | 'debris'; pos: Vec3; vel: Vec3; rot: Vec3; rotVel: Vec3; radius: number; life: number; isHazard: boolean }`
  - `export class DebrisPool` with `constructor(capacity: number)`, `spawn(opts: Omit<DebrisItem, 'active'>): DebrisItem`, `step(dt: number, floorY: number): void`, `clearWithinRadius(center: Vec3, radius: number): number`, `applyShockwave(center: Vec3, radius: number, strength: number): number`, `activeCount(): number`, `readonly items: DebrisItem[]`

- [ ] **Step 1: Write failing tests**
  In `tests/unit/controller.test.ts`:
  - Auto-sprint moves forward at `8.5 m/s` (`-Z` direction by convention) when `steerX: 0, throttleY: 0`.
  - `throttleY: 1` reaches `10.5 m/s`; `throttleY: -1` slows to `5.5 m/s`.
  - Coyote time: stepping off platform edge still allows jumping within `0.11s`, fails after `0.12s`.
  - Jump buffer: pressing jump `0.10s` before landing triggers jump on landing frame.
  - Brushing side `COL_BOX` wall slides smoothly along `-Z` without setting `bonkReason`.
  - Standing on a `'tilt'` collider inherits platform lateral velocity and tracks tilted surface height.
  - Falling below `world.voidY` returns `bonkReason: 'void'`.
  In `tests/unit/debris.test.ts`:
  - Pool strictly caps active count at `capacity` (`48` High / `24` Low), recycling oldest slot.
  - `clearWithinRadius(spawn, 6)` deactivates hazards inside spawn safe zone (supports Review Focus #3).
  - `applyShockwave` launches debris items within `5 m` upward (`vel.y > 0`) and outward, leaving distant items untouched.

- [ ] **Step 2: Run tests to verify failure**
  Run: `npm test -- tests/unit/controller.test.ts tests/unit/debris.test.ts`
  Expected: FAIL (`Cannot find module`).

- [ ] **Step 3: Implement `src/physics/world.ts`, `src/physics/controller.ts`, and `src/physics/debris.ts`**
  Zero DOM and zero Three.js imports. Resolve vertical floor landing first, then horizontal push-out; keep corridor forward along `-Z` so Three.js `camera.lookAt` matches default glTF forward cleanly.

- [ ] **Step 4: Run tests & typecheck**
  Run: `npm test -- tests/unit/controller.test.ts tests/unit/debris.test.ts && npm run typecheck`
  Expected: PASS, exit 0.

- [ ] **Step 5: Commit**
  ```bash
  git add src/physics/world.ts src/physics/controller.ts src/physics/debris.ts tests/unit/controller.test.ts tests/unit/debris.test.ts
  git commit -m "feat: add pure arcade physics controller and pooled debris"
  ```

---

### Task 4: Abilities, Earthquake Curves, Zone Metadata, Run State & Official Drill Grade

**Files:**
- Create: `src/game/abilities.ts`, `src/game/earthquake.ts`, `src/game/zones.ts`, `src/game/state.ts`, `src/game/grade.ts`
- Test: `tests/unit/abilities.test.ts`, `tests/unit/state.test.ts`, `tests/unit/grade.test.ts`

**Interfaces:**
- Produces:
  - `export type AbilityId = 'dash' | 'shield' | 'shockwave'`
  - `export interface AbilitySlot { readonly id: AbilityId; readonly label: string; readonly cooldownSec: number; readonly durationSec: number; cooldownRemaining: number; activeRemaining: number }`
  - `export interface AbilityLoadout { dash: AbilitySlot; shield: AbilitySlot; shockwave: AbilitySlot }`
  - `export function createDefaultLoadout(): AbilityLoadout` (`dash`: cd `3.5s` dur `0.28s`, `shield`: cd `6.0s` dur `2.0s`, `shockwave`: cd `5.0s` dur `0.45s`)
  - `export function triggerAbility(loadout: AbilityLoadout, id: AbilityId): boolean`
  - `export function stepAbilities(loadout: AbilityLoadout, dt: number): AbilityId[]` (returns ids that just became ready)
  - `export function isShieldActive(loadout: AbilityLoadout): boolean`, `isDashActive(loadout: AbilityLoadout): boolean`
  - `export interface ZoneMeta { id: ZoneId; title: string; hudTag: string; swapHeadline: string; lengthM: number; envPath: string; modelPath: string; fogColor: number; fogDensity: number; ambientColor: number; keyLightColor: number; keyLightIntensity: number; hasMirrorFloor: boolean; spawn: Vec3 }`
  - `export const ZONES: Record<ZoneId, ZoneMeta>` (`Z1` BPO Office `180 m`, `Z2` Pinoy Mall / Food Court `200 m`, `Z3` Rooftop / Skybridge Exit `180 m`)
  - `export class EarthquakeDirector` with `sample(timeSec: number, zone: ZoneId): { intensity: number; tiltAngleRad: number; trauma: number; shouldSpawnHazard: boolean }`, `addTrauma(amount: number): void`, `reset(): void`
  - `export type RunPhase = 'title' | 'playing' | 'bonk' | 'zone_swap' | 'finish'`
  - `export interface RunSnapshot { phase: RunPhase; zone: ZoneId; elapsedSec: number; bonks: number; abilitiesUsed: number; deflected: number; propsBlasted: number; lastBonkCause: 'hazard' | 'void' | null; quitEarly: boolean }`
  - `export class RunStateMachine` with `start(): void`, `tick(dt: number): { respawnReady: boolean }`, `triggerBonk(cause: 'hazard' | 'void'): boolean` (returns `false` if already in `'bonk'` or shielded), `enterZoneSwap(next: ZoneId): void`, `completeZoneSwap(next: ZoneId): void`, `finish(): void`, `quit(): void`, `getSnapshot(): RunSnapshot`
  - `export type DrillGradeLetter = 'S' | 'A' | 'B' | 'C' | 'BAGSAK!'`
  - `export interface DrillGradeResult { letter: DrillGradeLetter; headline: string; verdict: string; captionText: string; stats: RunSnapshot }`
  - `export function computeDrillGrade(snapshot: RunSnapshot): DrillGradeResult`

- [ ] **Step 1: Write failing tests**
  In `tests/unit/abilities.test.ts`: cooldown gating, `dash` `3.5s`/`0.28s`, `shield` `6.0s`/`2.0s`, `shockwave` `5.0s`/`0.45s`, `stepAbilities` emits ready id exactly once.
  In `tests/unit/state.test.ts`:
  - `triggerBonk` while already in `'bonk'` returns `false` (no double-increment — Review Focus #3).
  - Respawn completes within `0.35s` (`< 0.4s`) returning to `'playing'` with `elapsedSec` still advancing and `bonks` incremented by exactly `1`.
  - Entering `'zone_swap'` pauses `elapsedSec` until `completeZoneSwap(next)` is called (supports Review Focus #4 slow-4G hold).
  - `quit()` transitions directly to `'finish'` with `quitEarly: true`.
  In `tests/unit/grade.test.ts`: verifies `S` (`<= 75s, 0 bonks`), `A`, `B`, `C`, and `BAGSAK!` (high bonks `>= 6`, slow time `>= 150s`, or `quitEarly: true`) produce Taglish verdict strings with zero profanity/real-person names.

- [ ] **Step 2: Run tests to verify failure**
  Run: `npm test -- tests/unit/abilities.test.ts tests/unit/state.test.ts tests/unit/grade.test.ts`
  Expected: FAIL (`Cannot find module`).

- [ ] **Step 3: Implement the five modules in `src/game/`**
  Keep zero DOM and zero Three.js imports.

- [ ] **Step 4: Run tests & typecheck**
  Run: `npm test -- tests/unit/abilities.test.ts tests/unit/state.test.ts tests/unit/grade.test.ts && npm run typecheck`
  Expected: PASS, exit 0.

- [ ] **Step 5: Commit**
  ```bash
  git add src/game/*.ts tests/unit/abilities.test.ts tests/unit/state.test.ts tests/unit/grade.test.ts
  git commit -m "feat: add abilities, earthquake director, zone meta, state machine, and drill grade"
  ```

---

### Task 5: Three.js Renderer, Atmosphere, Selective Bloom, Mall Mirror & Greybox Zones

**Files:**
- Create: `src/render/renderer.ts`, `src/render/atmosphere.ts`, `src/render/postfx.ts`, `src/render/mall-mirror.ts`, `src/render/zone-builder.ts`
- Test: `tests/unit/zone-builder.test.ts` (tests GLB/greybox naming contract parser independently of WebGL!)

**Interfaces:**
- Produces:
  - `export interface BuiltZone { root: THREE.Group; tiltMeshes: Map<string, THREE.Object3D>; hazardSpawns: Vec3[]; propMeshes: Map<string, THREE.Object3D>; mirrorQuad: THREE.Mesh | null; dispose(): void }`
  - `export function classifySceneNode(name: string): { kind: 'col_box' | 'col_slip' | 'hazard_tilt' | 'hazard_spawn' | 'prop_blast' | 'checkpoint' | 'zone_exit' | 'finish_exit' | 'sign' | 'mirror' | 'skyline' | 'visual'; id: string }`
  - `export function buildGreyboxZone(meta: ZoneMeta, world: PhysicsWorld): BuiltZone` (builds rich stylized low-poly PH-themed BPO cubicles/desks/fluorescent signs, Mall food-court wet floor + `MAT_MALL_MIRROR` + kiosks, Rooftop water tank/sari-sari tarp/helipad skybridge, matching `160–220 m` spec length!)
  - `export function createGameRenderer(canvas: HTMLCanvasElement, quality: QualityMonitor): GameRenderer` configuring `AgXToneMapping`, `PMREMGenerator` procedural fallback env per zone (plus `.hdr` hook when present), `1× 1024px` tight player-following shadow frustum on High vs. blob shadow on Low, responsive FOV (`62°` portrait / `50°` landscape), `webglcontextlost` recovery hook, lazy `postfx.ts` (`UnrealBloomPass` threshold `> 1.0`, half-res), `mall-mirror.ts` (half-res `Reflector` on High only), and `atmosphere.ts` (`FogExp2`, dust motes, parallax Metro Manila skyline silhouettes).

- [ ] **Step 1: Write failing test for naming contract classifier**
  In `tests/unit/zone-builder.test.ts`: assert `classifySceneNode` maps every spec prefix (`COL_BOX_desk1`, `COL_SLIP_spill`, `HAZARD_TILT_slab2`, `HAZARD_SPAWN_tileA`, `PROP_BLAST_chair3`, `CHECKPOINT_2`, `ZONE_EXIT`, `FINISH_EXIT`, `SIGN_exit`, `MAT_MALL_MIRROR`, `BG_SKYLINE`, and regular visual mesh names) accurately.

- [ ] **Step 2: Run test to verify failure**
  Run: `npm test -- tests/unit/zone-builder.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement `src/render/zone-builder.ts` (with `classifySceneNode` pure & exported), `src/render/atmosphere.ts`, `src/render/postfx.ts`, `src/render/mall-mirror.ts`, and `src/render/renderer.ts`**
  Include procedural canvas signage textures (generic PH tropes: `"EXIT"`, `"FIRE DRILL!"`, `"WET FLOOR"`, `"FOOD COURT"`, `"BAYAD PO!"` — zero trademarked logos) with `emissiveIntensity: 1.6` on exit signs/strobes so High-tier selective bloom pops and Low-tier additive glow sprites match! Include stylized chunky low-poly runner mesh (with procedural limbs, office ID lanyard, and overhead monobloc shield mesh) until `runner.glb` arrives. Ensure `dispose()` releases every geometry, material, texture, and render target on zone swap.

- [ ] **Step 4: Run tests & typecheck**
  Run: `npm test -- tests/unit/zone-builder.test.ts && npm run typecheck`
  Expected: PASS, exit 0.

- [ ] **Step 5: Commit**
  ```bash
  git add src/render/*.ts tests/unit/zone-builder.test.ts
  git commit -m "feat: add Three.js AgX renderer, quality-tiered bloom/mirror, atmosphere, and greybox zones"
  ```

---

### Task 6: Multi-Touch Input Router, Desktop Fallback & Procedural Web Audio

**Files:**
- Create: `src/ui/touch.ts`, `src/audio/sound.ts`
- Test: `tests/unit/touch.test.ts`

**Interfaces:**
- Produces:
  - `export interface InputState { steerX: number; throttleY: number; jumpPressed: boolean; jumpHeld: boolean; abilityQueue: AbilityId[]; respawnPressed: boolean }`
  - `export class TouchRouter` (pure pointer-id state machine testable without DOM!) with `pointerDown(id: number, x: number, y: number, viewportW: number, targetRole?: 'jump' | AbilityId): void`, `pointerMove(id: number, x: number, y: number): void`, `pointerUp(id: number): void`, `getStickState(): { active: boolean; originX: number; originY: number; dx: number; dy: number; steerX: number; throttleY: number }`, `consumeSnapshot(): { steerX: number; throttleY: number; jumpPressed: boolean; jumpHeld: boolean; abilityQueue: AbilityId[] }`
  - `export class SoundEngine` with `unlock(): void`, `setMuted(muted: boolean): void`, `isMuted(): boolean`, `playJump(): void`, `playDash(): void`, `playShield(): void`, `playShockwave(): void`, `playBonk(): void`, `playDeflect(): void`, `playAlarm(): void`, `playFinish(): void` (all synthesized via Web Audio oscillators/noise buffers — `0 KB` audio asset payload & 100% copyright-safe until optional recorded Taglish clips are added!)

- [ ] **Step 1: Write failing test for multi-touch isolation**
  In `tests/unit/touch.test.ts`:
  - Pointer `1` starts on left `45%` (`x=80, viewportW=390`), drags right → `steerX > 0.5`.
  - While pointer `1` stays held, pointer `2` taps `jump` → `jumpPressed === true`, pointer `1` steering stays active untouched (Review Focus #1).
  - Pointer `3` taps `'shockwave'` → queues `'shockwave'`, lifting pointer `2` releases `jumpHeld` without canceling pointer `1` steering.
  - Lifting pointer `1` resets stick to `{ active: false, steerX: 0, throttleY: 0 }`.

- [ ] **Step 2: Run test to verify failure**
  Run: `npm test -- tests/unit/touch.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement `src/ui/touch.ts` and `src/audio/sound.ts`**
  Add DOM binding helper `attachDesktopAndTouch(canvas, hudButtons, router)` supporting `WASD`/Arrows, `Space` jump, `J`/`Shift`/`1` Dash, `K`/`E`/`2` Shield, `L`/`F`/`3` Shockwave, `R` respawn.

- [ ] **Step 4: Run tests & typecheck**
  Run: `npm test -- tests/unit/touch.test.ts && npm run typecheck`
  Expected: PASS, exit 0.

- [ ] **Step 5: Commit**
  ```bash
  git add src/ui/touch.ts src/audio/sound.ts tests/unit/touch.test.ts
  git commit -m "feat: add multi-touch floating thumbstick router and procedural Web Audio SFX"
  ```

---

### Task 7: Minimal HUD, Taglish Captions, Zone-Swap Card & Official Drill Grade Share Card

**Files:**
- Create: `src/ui/hud.ts`, `src/ui/share-card.ts`
- Test: `tests/unit/share-card.test.ts`

**Interfaces:**
- Produces:
  - `export interface ShareAdapter { canShareFiles: (file: File) => boolean; shareFile: (data: ShareData) => Promise<void>; downloadBlob: (blob: Blob, filename: string) => void; copyText: (text: string) => Promise<boolean> }`
  - `export async function executeShareAction(file: File, captionText: string, adapter: ShareAdapter): Promise<'shared' | 'fallback'>`
  - `export function renderDrillGradeCanvas(result: DrillGradeResult, canvas?: HTMLCanvasElement): HTMLCanvasElement` (`1080×1920`, essential box centered inside `1080×1080` safe zone)
  - `export class GameHud` mounting: title overlay (`PLAY`), top strip (`zone tag`, `stopwatch`, `quality toggle`, `mute`, `respawn`, `End Drill`), center-upper Taglish caption pop-up, floating stick indicator, right-thumb arc buttons (`JUMP`, `TSINELAS`, `COVER`, `BAYAD!`) with radial SVG cooldown sweeps, `zone_swap` elevator-slam overlay (`"NEXT: FOOD COURT!"` + spinner if prefetching), and results modal with rendered Drill Grade preview + `Share`, `Download PNG`, `Copy Caption`, `Play Again`.

- [ ] **Step 1: Write failing test for share fallbacks**
  In `tests/unit/share-card.test.ts`:
  - When `canShareFiles` returns `true` and `shareFile` resolves → returns `'shared'`.
  - When `canShareFiles` returns `false` → returns `'fallback'` without throwing.
  - When `shareFile` rejects (e.g. Messenger WebView blocks share / user cancels) → catches cleanly and returns `'fallback'` (Review Focus #5).

- [ ] **Step 2: Run test to verify failure**
  Run: `npm test -- tests/unit/share-card.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement `src/ui/share-card.ts` and `src/ui/hud.ts`**
  Keep HUD DOM lean and accessible (`aria-label` on buttons, `safe-area-inset-bottom/top` CSS padding, `user-select: none`).

- [ ] **Step 4: Run tests & typecheck**
  Run: `npm test -- tests/unit/share-card.test.ts && npm run typecheck`
  Expected: PASS, exit 0.

- [ ] **Step 5: Commit**
  ```bash
  git add src/ui/share-card.ts src/ui/hud.ts tests/unit/share-card.test.ts
  git commit -m "feat: add mobile HUD, captions, zone-swap overlay, and Drill Grade share card"
  ```

---

### Task 8: Full Game Wiring (`src/main.ts` + Production Build Check)

**Files:**
- Modify: `index.html`, `src/styles.css`
- Create: `src/main.ts`

**Interfaces:**
- Consumes: `EventBus`, `createFixedLoop`, `QualityMonitor`, `ZoneAssetQueue`, `PhysicsWorld`, `stepPlayer`, `DebrisPool`, `AbilityLoadout`, `EarthquakeDirector`, `RunStateMachine`, `computeDrillGrade`, `createGameRenderer`, `buildGreyboxZone`, `TouchRouter`, `SoundEngine`, `GameHud`, `renderDrillGradeCanvas`.

- [ ] **Step 1: Implement `src/main.ts` wiring**
  - Check WebGL2 support first (show clean fallback banner if absent).
  - Boot Zone 1 greybox immediately (zero blocked spinner), quietly `prefetch(2)` during Zone 1 and `prefetch(3)` during Zone 2.
  - Wire `visibilitychange` to pause loop & reset frame delta cleanly.
  - Connect fixed `60 Hz` step: input → abilities → earthquake → falling hazard spawner → player → debris/shockwave/shield deflection → triggers (`checkpoint`, `zone_exit` holding via `ensureReady` until loaded, `finish_exit`).
  - Expose lightweight read-only debug handle `window.__DCP_DEBUG__` (tier, zone, phase, drawCalls, triangles, bonks) for Playwright E2E verification.
  - Finalize responsive CSS for portrait `390×844` and desktop `1280×720`.

- [ ] **Step 2: Run full unit suite, typecheck, and production build**
  Run: `npm run typecheck && npm test && npm run build`
  Expected: PASS, `dist/` built cleanly with zero TS/Vite errors.

- [ ] **Step 3: Commit**
  ```bash
  git add index.html src/styles.css src/main.ts
  git commit -m "feat: wire full playable 3-zone Duck, Cover, and Parkour! MVP"
  ```

---

### Task 9: Blender → GLB Pipeline Scripts & Budget Gate

**Files:**
- Create: `scripts/export-glb.py`, `scripts/optimize-assets.mjs`, `scripts/check-budgets.mjs`
- Create: `public/assets/.gitkeep`, `assets-src/README.md` (documents Poly Haven / `blosm` / `Mesh2Motion` / `blender-skills` workflow & naming contract)
- Test: `tests/unit/check-budgets.test.ts`

**Interfaces:**
- Produces:
  - `scripts/export-glb.py` — Blender CLI script validating naming prefixes, applied scales `(1,1,1)`, `UVMap`/`LightmapUV` channels, and exporting glTF `+Y up`.
  - `scripts/optimize-assets.mjs` — wraps `@gltf-transform/cli` (`dedupe`, `prune`, texture resize `<= 1024px`, WebP/KTX2, Draco) for any `.glb` files in `assets-src/exported/`.
  - `scripts/check-budgets.mjs` — exports `checkDistBudgets(distDir: string): { ok: boolean; errors: string[]; coreJsCssGzipBytes: number; zone1Bytes: number; totalAssetBytes: number }` asserting spec limits (`core <= 220 KB gz`, `boot+Z1 <= 2.5 MB`, `Z2/Z3 <= 1.8 MB` each, `HDRI <= 100 KB`, `total <= 6.5 MB`).

- [ ] **Step 1: Write failing test for `checkDistBudgets`**
  In `tests/unit/check-budgets.test.ts`: create temporary directories verifying `checkDistBudgets` passes valid sizes and returns descriptive error strings when core gzipped bytes exceed `220 * 1024` or an HDRI exceeds `100 * 1024`.

- [ ] **Step 2: Run test to verify failure**
  Run: `npm test -- tests/unit/check-budgets.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement `scripts/check-budgets.mjs`, `scripts/optimize-assets.mjs`, `scripts/export-glb.py`, and `assets-src/README.md`**
  Ensure `npm run assets:check` runs cleanly against `dist/` right now in greybox mode.

- [ ] **Step 4: Run test + budget gate against production build**
  Run: `npm test -- tests/unit/check-budgets.test.ts && npm run build && npm run assets:check`
  Expected: PASS, reports exact core JS+CSS gzip size (`<= 220 KB`).

- [ ] **Step 5: Commit**
  ```bash
  git add scripts/ public/assets/.gitkeep assets-src/README.md tests/unit/check-budgets.test.ts
  git commit -m "chore: add Blender export, GLB optimization, and bundle budget gate"
  ```

---

### Task 10: Playwright E2E Smoke, Visual Capture & Full Verification Gate

**Files:**
- Create: `playwright.config.ts`, `tests/e2e/smoke.spec.ts`
- Modify: `package.json` (ensure `test:e2e` points to Playwright)

- [ ] **Step 1: Install Playwright & Chromium devDependency (check existing browsers first)**
  Add `@playwright/test`, configure `playwright.config.ts` to serve `npm run preview` (`--port 4173 --strictPort`) with WebGL software fallback flags (`--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader`).

- [ ] **Step 2: Write `tests/e2e/smoke.spec.ts`**
  Cover both **portrait mobile (`390×844`)** and **desktop (`1280×720`)**:
  - Assert zero `console.error` and zero `pageerror`.
  - Assert `<canvas>` mounts with non-zero bounding box.
  - Click `PLAY`, verify `phase === 'playing'`, trigger jump + `TSINELAS` dash + `COVER` shield + `BAYAD!` shockwave, confirm HUD timer increments.
  - Trigger `End Drill` → verify Official Drill Grade modal renders non-empty `<canvas>` PNG (`toDataURL().length > 1000`) and both `Download PNG` & `Copy Caption` buttons are visible.
  - Assert `window.__DCP_DEBUG__` draw calls and visible tris respect tier caps.
  - Save reference screenshots to `test-results/e2e-portrait-playing.png` and `test-results/e2e-grade-card.png` for visual review.

- [ ] **Step 3: Run full verification suite**
  Run: `npm run typecheck && npm test && npm run build && npm run assets:check && npm run test:e2e`
  Expected: ALL PASS, exit 0.

- [ ] **Step 4: Commit**
  ```bash
  git add playwright.config.ts tests/e2e/smoke.spec.ts package.json package-lock.json
  git commit -m "test: add Playwright mobile/desktop E2E smoke and visual verification"
  ```

---

## Self-Review Check
- **Spec coverage:** Orientation (Tasks 1, 5, 8, 10), custom 60 Hz physics + coyote/buffer/tilt/debris (Task 3), bundle budget + CI gate (Tasks 1, 9), touch layout + multi-touch + desktop hotkeys (Tasks 6, 7), Blender→GLB naming/UV/optimization pipeline (Tasks 5, 9), auto High/Low quality tiers + `AgX` + PMREM + `1024px` shadow + Zone 2 planar mirror + `FogExp2` + `blosm` skyline + half-res selective bloom (Tasks 2, 5), 3 abilities + earthquake + 3 zones + unlimited respawn + `BAGSAK!` rubric (Task 4), `1080×1920` Drill Grade card + Web Share/Download/Copy fallbacks (Task 7), E2E + real-browser checks (Task 10).
- **Review Focus coverage:** All 5 failure modes pinned to concrete tests (Tasks 1, 2, 4, 6, 7).
- **Type consistency:** `ZoneId`, `AbilityId`, `QualityTier`, `Vec3`, `RunSnapshot`, `DrillGradeResult`, `BuiltZone` names align across all `Interfaces:` blocks.
- **Dependency note:** `blender` CLI is absent in `PATH`, so Tasks 1–10 are 100% runnable and verifiable today using greybox assets while Task 9 prepares the full Blender→GLB swap pipeline.
