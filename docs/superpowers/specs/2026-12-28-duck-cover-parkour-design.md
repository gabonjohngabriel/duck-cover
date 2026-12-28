# Technical Design Spec: Duck, Cover, and Parkour!

> **Date:** 2026-12-28  
> **Status:** Draft — awaiting approval (do not scaffold or implement until approved)  
> **Source intent:** [duck-cover-parkour.md](../../ideas/duck-cover-parkour.md)  
> **Workspace:** `d:\Programming\SoarByte\Apps\game`

---

## 1. Objective & Scope

Build a solo, mobile-first, browser-based 3D comedic parkour game in **Three.js** (**"Duck, Cover, and Parkour!"**) where players escape a shaking, fever-dream Metro Manila tower across **3 staged zones** (~60–90 seconds per run) using **3 active cooldown meme abilities**, ending in a shareable **"Official Drill Grade"** card.

- **Primary users:** Filipino players arriving from TikTok, FB Reels, and Messenger links on mid-range Android phones (including in-app WebViews).
- **Secondary users:** Desktop players using keyboard controls and creators recording 60 fps clips.
- **Core constraint:** `\$0` infrastructure ceiling — pure static frontend on Cloudflare Pages free tier, zero backend, zero accounts, zero ads/payments in v1.
- **Non-goals (v1):** Switching to Filament-WASM, multiplayer, online leaderboards, cosmetics shop, >3 zones, endless procedural mode, >3 abilities, screen-space SSR/SSAO/DoF/cascaded shadows on mobile, copyrighted trending audio, real-person/brand defamation.

---

## 2. Resolved Design Decisions (Open Questions)

All five open questions from the Idea One-Pager—plus hosting and share-card specs—are resolved below as concrete architectural calls for approval:

| Decision | Chosen Approach | Why / Trade-off |
| :--- | :--- | :--- |
| **Orientation** | **Adaptive, portrait-first (`9:16`)** with automatic landscape support | Zero "rotate your phone" drop-off in TikTok/Messenger; native 9:16 screen-recording aspect. Uses dynamic vertical-FOV scaling (`62°` portrait / `50°` landscape) so sightlines stay readable. |
| **Physics engine** | **Custom fixed-timestep (`60 Hz`) arcade kinematic controller + pooled debris** (0 KB WASM) | Avoids Rapier (~700 KB+ WASM) and cannon-es jitter on tilting platforms; guarantees crisp coyote time (`110 ms`), jump buffering (`120 ms`), and `<0.2 ms` CPU debris bursts. Trade-off: no true multi-body ragdoll solver (replaced by procedural skeleton tumble). |
| **Bundle budget** | **Core JS/CSS `<= 220 KB` gz; Boot + Zone 1 `<= 2.5 MB`; Total `<= 6.5 MB`** | Fast load over PH 4G/mobile data; Zones 2 & 3 lazy-load silently while playing prior zone. |
| **Touch layout** | **Floating left thumbstick + right-thumb arc (`JUMP` + 3 ability cooldown buttons)** | Minimal clutter for TikTok clips, generous `safe-area-inset` targets, zero dead-zone confusion. Desktop WASD/hotkey parity built in. |
| **Blender → GLB pipeline** | **Headless `blender-skills` export + naming contract + `gltf-transform` Draco/KTX2 + budget gate** | Deterministic level colliders/checkpoints/signs straight from `.blend` metadata; automated byte/tri/draw-call ceiling enforcement. |
| **Static host** | **Cloudflare Pages** free tier (zero backend, `\$0` ceiling) | Strong SEA/Manila edge latency, unlimited free static bandwidth, preview URLs per branch. |
| **Drill Grade card** | **Client-side `<canvas>` PNG at `1080×1920` (9:16) with centered `1080×1080` safe box** | Works for IG/FB Stories & TikTok *and* crops cleanly in Messenger/FB 1:1 previews. Uses Web Share API Level 2 with Download + Copy Caption fallback for restricted WebViews. |
| **Zone transitions** | **Discrete door/elevator-slam swaps** (`~0.6s` comedic card, e.g. `"NEXT: FOOD COURT!"`) | Calls `dispose()` on prior zone before mounting next, keeping draw calls/memory strictly inside mobile budgets and masking slow-4G prefetch cleanly. |
| **Run fail & respawn** | **Unlimited instant (`<0.4s`) checkpoint respawns until `FINISH_EXIT`** (+ optional `"End Drill"` quit) | Keeps casual TikTok/Messenger players reaching all 3 zones; `BAGSAK!` comes from high bonk count / slow time or quitting early. |
| **Movement & camera** | **Auto-sprint forward along straight-ish corridor** (thumbstick steers laterally + boost/brake) | Zero manual camera-look headache on portrait phones; camera tracks behind along zone yaw. |
| **Shockwave & NPC scope** | **`PROP_BLAST_<id>` knockable props in v1; animated skinned NPCs deferred** | Lets `"Bayad Po!"` send chairs/cones/monobloc stacks flying for clips while protecting the `<= 60` draw-call / `<= 45k` tri Low-tier budget. |
| **Asset authoring** | **Greybox Three.js spike first → Blender MCP/Poly Haven/`Mesh2Motion` + procedural Web Audio SFX** | Lets gameplay & mobile FPS prove out immediately; recorded Taglish voice clips drop in cleanly later. |

---

## 3. Tech Stack

- **Bundler / Dev:** Vite (`6.x`), TypeScript (`5.x`, strict mode)
- **3D Renderer:** Three.js (`three` — `WebGLRenderer`, `AgXToneMapping`, `PMREMGenerator`, `RGBELoader`, `GLTFLoader`, `DRACOLoader`, `KTX2Loader`, `Reflector`, `EffectComposer` + half-res `UnrealBloomPass` lazy-imported only on High tier)
- **Asset Optimization:** `@gltf-transform/cli` (Draco + KTX2/WebP + dedupe/prune)
- **Audio:** Native Web Audio API (procedural SFX + compressed `.ogg`/`.mp3` announcer sprites, unlocked on first gesture)
- **UI / HUD:** Vanilla TypeScript + CSS (zero React/Vue overhead to protect the `<= 220 KB` gz core budget)
- **Unit Tests:** Vitest (physics, cooldowns, checkpoint state, quality-tier state machine, grade card logic)
- **Browser / E2E Checks:** Playwright (headless/real-browser smoke, console error gate, frame/load telemetry; aligns with `Moh4696/open-3d-skills` patterns)
- **3D Authoring (offline, not in runtime bundle):** Blender (`EL4CTEO/blender-skills`), `Poly-Haven/polyhavenassets` (CC0 HDRIs/PBR), `vvoovv/blosm` (Metro Manila skyline backdrop), `Mesh2Motion` (character rig & clips)

---

## 4. Commands

> Note: exact scripts are created during implementation (`package.json` does not exist yet).

```text
Dev:            npm run dev
Build:          npm run build
Preview:        npm run preview
Typecheck:      npm run typecheck
Lint:           npm run lint
Unit tests:     npm run test
E2E smoke:      npm run test:e2e
Asset export:   blender --background assets-src/zones/z1_bpo.blend --python scripts/export-glb.py -- --out assets-src/exported/z1_bpo.glb
Asset optimize: npm run assets:optimize
Budget check:   npm run assets:check
```

---

## 5. Project Structure

```text
d:\Programming\SoarByte\Apps\game\
├── assets-src/                    # Offline authoring (git-ignored large binaries or LFS; NOT shipped)
│   ├── zones/                     # z1_bpo.blend, z2_mall.blend, z3_rooftop.blend
│   ├── character/                 # runner.blend (from Mesh2Motion)
│   ├── env/                       # Raw 1K CC0 Poly Haven .hdr files
│   └── exported/                  # Intermediate raw .glb before gltf-transform
├── public/
│   └── assets/                    # Shipped runtime assets (strict budget enforced)
│       ├── models/                # runner.glb, z1_bpo.glb, z2_mall.glb, z3_rooftop.glb
│       ├── env/                   # z1_bpo.hdr, z2_mall.hdr, z3_rooftop.hdr (256x128 linear)
│       ├── audio/                 # sfx sprite + taglish announcer clips (.mp3/.ogg)
│       └── decoders/              # Self-hosted draco/ + basis/ wasm (zero external CDN dependency)
├── scripts/
│   ├── export-glb.py              # Blender headless exporter (checks UV0/UV1, scale, naming)
│   ├── optimize-assets.mjs        # gltf-transform Draco/KTX2/WebP + prune pipeline
│   └── check-budgets.mjs          # Fails build if JS/asset bytes exceed Section 7 limits
├── src/
│   ├── main.ts                    # Boot, WebGL2 capability check, resize, lifecycle
│   ├── core/
│   │   ├── loop.ts                # Fixed 60 Hz physics step + clamped delta render loop
│   │   ├── quality.ts             # Auto High/Low tier detector & dynamic FPS downgrade
│   │   ├── events.ts              # Typed pub/sub bus (decouples sim from UI/audio)
│   │   └── assets.ts              # Progressive loader (Zone 1 boot, Zones 2-3 prefetch)
│   ├── render/
│   │   ├── renderer.ts            # WebGLRenderer, AgX, PMREM, dynamic shadow frustum
│   │   ├── postfx.ts              # Lazy-loaded High-tier EffectComposer + selective bloom
│   │   ├── atmosphere.ts          # Per-zone FogExp2, dust motes, parallax blosm skyline
│   │   └── mall-mirror.ts         # High-tier-only planar Reflector for Zone 2 floor
│   ├── physics/
│   │   ├── world.ts               # Spatial list of AABBs/OBBs, hazards, checkpoints
│   │   ├── controller.ts          # Player capsule controller (coyote, buffer, velocity inherit)
│   │   └── debris.ts              # Pooled ballistic props (max 48 active, zero GC churn)
│   ├── game/
│   │   ├── state.ts               # Run state machine (title, playing, bonk, respawn, finish)
│   │   ├── abilities.ts           # Tsinelas Dash, Monobloc Shield, Bayad Po! Shockwave
│   │   ├── earthquake.ts          # Intensity waves, camera trauma shake, floor tilt curves
│   │   ├── zones.ts               # Zone metadata, spawn points, lighting/fog presets
│   │   └── grade.ts               # Official Drill Grade rubric + comedic Taglish copy
│   ├── audio/
│   │   └── sound.ts               # Web Audio unlock, SFX triggers, mute toggle
│   └── ui/
│       ├── hud.ts                 # Top strip, captions band, cooldown arc buttons
│       ├── touch.ts               # Floating left thumbstick + multi-touch pointer routing
│       └── share-card.ts          # 1080x1920 <canvas> Drill Grade card + Web Share/fallback
├── tests/
│   ├── unit/                      # Vitest suites (controller, abilities, quality, grade)
│   └── e2e/                       # Playwright smoke + WebGL screenshot/FPS check
└── docs/
    ├── ideas/duck-cover-parkour.md
    └── superpowers/specs/2026-12-28-duck-cover-parkour-design.md
```

---

## 6. Architecture & Data Flow

```text
  [Input: Touch / WASD]
           │
           ▼
  [Fixed 60 Hz Simulation Step] ──► physics/controller.ts (AABB/OBB + coyote/buffer)
           │                    ──► game/abilities.ts (cooldowns, hitboxes, shield state)
           │                    ──► game/earthquake.ts (tilt curves, debris spawn triggers)
           │                    ──► physics/debris.ts (pooled ballistic props)
           ▼
    [Typed Event Bus] ────────────► audio/sound.ts (Taglish SFX + announcer)
           │          ────────────► ui/hud.ts (captions, cooldown sweeps, grade card)
           │          ────────────► render/renderer.ts (camera shake, bloom pulse, particles)
           ▼
   [Render Frame (rAF)]
     High tier:  Scene + 1024px tight shadow + Zone2 mirror → half-res UnrealBloom (AgX)
     Low tier:   Scene + baked AO + blob shadow + additive sprites (no EffectComposer, AgX)
```

### Runtime Resilience & Edge Cases
- **Missing WebGL2 / context loss:** Display a clear, lightweight fallback banner with reload button; handle `webglcontextlost` gracefully without throwing unhandled exceptions.
- **Background tab / phone call:** Pause simulation clock and clamp `dt <= 0.05s` when returning so the player never teleports into the void on resume.
- **Zone checkpoint respawn (`< 0.4s`):** Resets player position/velocity to current zone checkpoint, clears active falling hazards directly above spawn, restores Monobloc shield charge if interrupted mid-bonk, keeps run timer & bonk counter incrementing (so Drill Grade reflects actual chaos).
- **Audio unlock:** AudioContext initializes on first `pointerdown`; game remains 100% readable via mute-friendly Taglish captions if audio fails or phone is silenced.
- **Multi-touch isolation:** `touch.ts` tracks `pointerId` independently per control so holding the left thumbstick never steals taps on `JUMP` or ability buttons (`touch-action: none` on game surface).

---

## 7. Graphics Quality Tiers & Performance Budgets

### Auto-Tier Selection (`src/core/quality.ts`)
- **Initial tier heuristic:** Start `High` if desktop OR high-tier mobile (`deviceMemory >= 6`, non-low-end GPU renderer string, not throttled); otherwise start `Low`.
- **Dynamic safety downgrade:** Sample rolling 90-frame median FPS after 2s warm-up. If median `< 42 fps` on `High`, automatically step down to `Low` once per session (no rapid oscillation / hysteresis). Manual toggle in pause/HUD allows creators to force `High` for recording.
- **Pixel ratio cap:** `High`: `Math.min(devicePixelRatio, 1.75)`; `Low`: `Math.min(devicePixelRatio, 1.25)`.

### Hard Performance & Asset Budgets

| Metric | High / Desktop | Low / Mid-Range Android | Enforcement |
| :--- | :--- | :--- | :--- |
| **Core JS + CSS (gz)** | `<= 220 KB` | `<= 220 KB` | `scripts/check-budgets.mjs` |
| **Boot + Zone 1 payload** | `<= 2.5 MB` | `<= 2.5 MB` | `scripts/check-budgets.mjs` |
| **Zones 2 & 3 lazy payload** | `<= 1.8 MB` each | `<= 1.8 MB` each | `scripts/check-budgets.mjs` |
| **Total game payload** | `<= 6.5 MB` | `<= 6.5 MB` | `scripts/check-budgets.mjs` |
| **Per-zone HDRI (`256×128`)** | `<= 100 KB` | `<= 100 KB` | `scripts/check-budgets.mjs` |
| **Visible triangles** | `<= 90,000` | `<= 45,000` | Blender export QA + runtime log |
| **Draw calls / frame** | `<= 110` | `<= 60` | Playwright telemetry check |
| **Active pooled debris** | `48` | `24` | `physics/debris.ts` constant |
| **Shadow map** | `1× 1024px` tight frustum | Baked AO + blob shadow | `render/renderer.ts` |
| **Mall floor reflection** | `1× Reflector` (half-res) | PMREM only | `render/mall-mirror.ts` |
| **Post-processing** | Half-res `UnrealBloom` (`threshold > 1.0`) | Off (additive glow sprites) | `render/postfx.ts` |

---

## 8. Blender → GLB Asset Pipeline

### Scene & Naming Contract
Author in Blender (`Z-up`, `1 unit = 1 m`), apply scale `(1, 1, 1)`, export glTF with `+Y up` (`export_yup=True`).

| Prefix / Material | Runtime Handling |
| :--- | :--- |
| `COL_BOX_<id>` | Parsed into static AABB/OBB collider; mesh hidden at runtime |
| `COL_SLIP_<id>` | Wet-floor / slippery friction zone (Zone 2 Food Court) |
| `HAZARD_TILT_<id>` | Floor segment driven by `earthquake.ts` tilt curve |
| `HAZARD_SPAWN_<id>` | Spawner anchor for falling ceiling tiles / flying monobloc chairs |
| `PROP_BLAST_<id>` | Pre-placed knockable track prop (chairs, cones, boxes) blasted sky-high by `"Bayad Po!"` shockwave |
| `CHECKPOINT_<1\|2\|3>` | Zone respawn point + camera forward yaw |
| `ZONE_EXIT` | Door/elevator cut trigger swapping to the next zone (`dispose()` previous zone, wait briefly if prefetch still running) |
| `FINISH_EXIT` | Rooftop skybridge goal trigger |
| `SIGN_<id>` | PH signage atlas (`emissiveIntensity > 1.0` for exit signs / strobes) |
| `MAT_MALL_MIRROR` | Single flat quad in Zone 2 bound to High-tier planar `Reflector` |
| `BG_SKYLINE` | Decimated `vvoovv/blosm` Metro Manila skyline ring (unlit, no collision) |

### UV Channels & Baking
- **`UVMap` (channel `0`):** Tiled/atlased PBR `baseColor`, `roughness`, `metalness`, optional `normal`.
- **`LightmapUV` (channel `1`):** Non-overlapping atlas baked in Cycles (`AO` + indirect diffuse), exported as compressed texture and wired to Three.js `aoMap` / `lightMap` (`channel = 1`).
- **Character (`runner.glb`):** Rigged in `Mesh2Motion` (`<= 6k` tris) with clips `Idle`, `Run`, `Jump`, `Fall`, `Dash`, `ShieldCrouch`, `ShockwaveShout`, `Bonk`.

### Asset Swap Contract & Optimization Command Chain
- **Greybox-first swap contract:** Engineering builds and verifies against procedural/greybox placeholder geometry first; final Blender MCP / `Mesh2Motion` / Poly Haven `.glb` & `.hdr` assets and recorded Taglish voice clips drop into `public/assets/` without code changes.
1. `scripts/export-glb.py` validates naming prefixes, applied scales, triangle counts, and UV channel presence before writing `assets-src/exported/*.glb`.
2. `scripts/optimize-assets.mjs` runs `@gltf-transform/cli` (`dedupe`, `prune`, `resize` `<= 1024px` signage/lightmaps & `<= 512px` props, `ktx2`/`webp` compression, `draco` geometry compression).
3. `scripts/check-budgets.mjs` asserts every byte/tri ceiling and exits non-zero if violated.
4. Note: Self-host Three.js Draco/Basis decoder WASM files under `public/assets/decoders/` so the game has zero runtime dependency on external CDNs.

---

## 9. Core Gameplay Numbers & Ability Contracts

| Ability | Cooldown | Duration | Effect & Clip Moment |
| :--- | :--- | :--- | :--- |
| **Tsinelas / Clock-In Dash** | `3.5s` | `0.28s` | Forward burst (`+16 m/s`), brief gravity suspend (clutch gap saves), dust trail + *"LATE NA!"* caption |
| **Monobloc / Book Shield** | `6.0s` | `2.0s` | Overhead plastic chair/book pose; deflects falling debris with comedic *BONK!* bounce + zero knockback |
| **"Bayad Po!" Shockwave** | `5.0s` | `0.45s` | `5 m` radial blast knocking props/debris sky-high + small upward micro-hop + emissive ring bloom pulse |

### Player Movement Baseline (tunable during Zone 1 spike)
- **Auto-sprint run speed:** `8.5 m/s` forward along zone corridor axis; thumbstick X steers laterally across track width, Y applies gentle boost (`+2.0 m/s`) or brake (`-3.0 m/s`). Releasing the stick maintains cruise speed so portrait-phone players never stall accidentally.
- **Bonk triggers:** Falling hazard impacts (when Shield is inactive) and void falls below zone floor trigger a comedic bonk + `<0.4s` checkpoint respawn (increments bonk counter, keeps run timer running). Brushing side `COL_BOX` walls slides smoothly without unfair bonks.
- Jump velocity: `11.5 m/s`; gravity: `28 m/s²` (snappier fall `34 m/s²`)
- Coyote time: `110 ms`; jump buffer: `120 ms`
- Zone length target: `~160–220 m` per zone (`~20–30s` each → `~60–90s` full run)

---

## 10. Official Drill Grade Share Card

- Rendered client-side onto a `1080×1920` PNG `<canvas>` (no server).
- All essential info sits inside the centered `1080×1080` safe box so 9:16 Stories/TikTok and 1:1 Messenger previews both display intact.
- Contains: bold `"OFFICIAL DRILL GRADE"` stamp, letter grade (`S` / `A` / `B` / `C` / `BAGSAK!`), Taglish verdict (e.g., *"Nakaligtas pero nabagsakan ng monobloc sa Food Court"*), total time, bonks, abilities used, zone reached, and clean short game URL.
- Share flow: `navigator.canShare({ files })` → native share sheet; fallback → `Download PNG` button + `Copy Caption` button (no broken share dead-ends inside Messenger WebView).

---

## 11. Code Style & Conventions

```ts
// Small pure simulation modules: explicit units, zero Three.js imports inside physics/
export interface AbilitySlot {
  readonly id: 'dash' | 'shield' | 'shockwave';
  readonly cooldownSec: number;
  readonly durationSec: number;
  cooldownRemaining: number;
  activeRemaining: number;
}

export function triggerAbility(slot: AbilitySlot): boolean {
  if (slot.cooldownRemaining > 0) return false;
  slot.cooldownRemaining = slot.cooldownSec;
  slot.activeRemaining = slot.durationSec;
  return true;
}
```

- Keep `src/physics/` and `src/game/` **free of DOM and Three.js imports** so Vitest runs fast and deterministically.
- All numeric tuning constants live in dedicated config objects (no magic numbers buried inside render loops).
- All units are SI (`meters`, `seconds`, `m/s`, `radians`).
- Dispose Three.js geometries, materials, textures, and render targets explicitly when unloading zones or resetting.

---

## 12. Testing & Verification Strategy

- **Unit tests (Vitest, `tests/unit/`):**
  - `controller.test.ts`: coyote time, jump buffer, OBB/AABB landing, moving/tilting platform velocity inheritance, checkpoint respawn reset.
  - `abilities.test.ts`: cooldown gating, active duration expiry, shield debris deflection, shockwave radius check.
  - `quality.test.ts`: initial tier heuristic, rolling FPS median downgrade with hysteresis (downgrades once, no flapping).
  - `grade.test.ts`: grade thresholds and Taglish copy selection across win/bonk cases.
- **Asset & bundle gates (`scripts/check-budgets.mjs`):**
  - Fails build if core JS+CSS, Zone 1 boot payload, HDRI, or GLB sizes exceed Section 7 limits.
- **Browser / E2E smoke (Playwright, `tests/e2e/`):**
  - Launches production build at portrait `390×844` and desktop `1280×720`.
  - Asserts zero console/page errors, canvas mounts, Zone 1 renders, start → jump → dash → pause → checkpoint flow works, and Drill Grade canvas generates a non-empty PNG.
- **Manual device check (required before public launch):**
  - Test on at least one real mid-range Android phone over mobile data and inside Messenger/TikTok in-app browser (verify thumb reach, FPS, WebGL stability, and mute readability).

---

## 13. Boundaries

- **Always:**
  - Run `npm run typecheck`, `npm run test`, `npm run build`, and `npm run assets:check` before closing a milestone.
  - Keep `\$0` infra ceiling (static build only; zero server/metered API calls).
  - Self-host decoders and use only original/CC0/properly licensed assets (no copyrighted audio, no real people/trademarked logos).
  - Keep earthquake comedy strictly in drill-satire tone (*"Duck, Cover, and Parkour!"*).
- **Ask first:**
  - Adding any runtime dependency larger than `20 KB` gzipped or introducing WASM (e.g., physics engine swap).
  - Adding any backend, analytics SDK, external CDN, ad script, or payment link.
  - Expanding v1 beyond 3 zones or 3 starter abilities.
- **Never:**
  - Commit copyrighted audio/models, secrets, or personal data.
  - Ship unoptimized multi-megabyte raw `.hdr`/`.png`/`.glb` files in `public/`.
  - Bypass the auto quality-tier downgrade on low-end mobile devices.

---

## 14. Success Criteria (Acceptance Checklist)

- [ ] Production build passes `typecheck`, `test`, `build`, `assets:check`, and Playwright E2E smoke with zero console errors.
- [ ] Core JS+CSS `<= 220 KB` gz; Boot + Zone 1 `<= 2.5 MB`; total payload `<= 6.5 MB`.
- [ ] Portrait `390×844` mobile layout fits cleanly inside safe areas with responsive floating thumbstick + Jump + 3 ability arc buttons; desktop WASD/hotkeys also work.
- [ ] All 3 zones (BPO Office → Pinoy Mall / Food Court → Rooftop / Skybridge Exit) are completable end-to-end with working checkpoints and instant respawn.
- [ ] High tier renders `AgX`, per-zone PMREM HDRI, `1024px` tight shadow, Zone 2 glossy floor reflection, `FogExp2` + `blosm` skyline, and half-res selective bloom; Low tier auto-downgrades cleanly with zero errors.
- [ ] Client-side `1080×1920` Official Drill Grade PNG renders cleanly with Web Share / Download / Copy Caption fallbacks.
- [ ] Verified playable on a real mid-range Android phone with audio muted.

---

## 15. Remaining Choices Left to the Builder

- Exact Vite/ESLint/Prettier config details and CSS styling palette matching PH office/mall/sunset lighting.
- Exact obstacle layouts within the `160–220 m` bounds of each zone (desk jumps, swivel chair hazards, escalator hops, skybridge planks).
- Exact Taglish caption pool (minimum 4–6 punchy lines per zone/ability/grade tier) and procedural Web Audio synth patches.
- Exact `glTF` exporter flags inside `scripts/export-glb.py` compatible with the installed Blender version.
