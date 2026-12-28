# Duck, Cover, and Parkour! — Idea One-Pager

> **Status:** Confirmed concept & graphics direction (pre-spec)  
> **Target workspace:** `d:\Programming\SoarByte\Apps\game`

## Problem Statement

**How might we** turn the universally relatable anxiety of Metro Manila's *"The Big One"* and Philippine school/office earthquake drills into a zero-download, mobile-first 3D meme parkour game that spreads organically on TikTok, FB Reels, and Messenger group chats—while staying fast on mid-range Android phones, copyright-safe, and within a \$0 hosting budget?

## Recommended Direction

**"Duck, Cover, and Parkour!"** is a solo, third-person 3D web game built in **Three.js** that plays like a cursed Philippine earthquake drill gone wildly off the rails. You sprint forward through a shaking, mixed "fever dream" Metro Manila tower—switching from a **BPO Office** to a **Pinoy Mall / Food Court** to a **Rooftop / Skybridge Exit** (~60–90 seconds per run)—dodging flying monobloc chairs and tilting floor chunks using **3 always-ready cooldown meme abilities**.

The visual direction targets **"stylized chunky low-poly 3D that still looks and feels real"**, benchmarked against `google/filament`'s PBR shading and tone-mapping discipline without switching engines away from Three.js. Lighting, shadows, reflections, haze, and selective bloom are deliberately engineered with **automatic High/Low quality tiering** so desktop and flagship clips look rich on TikTok while mid-range Android in-app browsers (TikTok/Messenger WebViews) remain smooth and quick to load.

Virality is anchored by two loops: (1) absurd, instantly readable 2-second visual saves and bonks with mute-friendly Taglish captions and original copyright-safe SFX, and (2) a shareable **"Official Drill Grade"** results card summarizing time, zone reached, and comedic cause of fail/survival.

## Core Design Summary

| Dimension | Locked Choice |
| :--- | :--- |
| **Platform & Device** | Three.js web game — **mobile browser first** (thumb controls, mid-range Android FPS), desktop WASD bonus |
| **Camera & Mode** | Third-person chase camera; **solo** for v1 (no backend matchmaking/servers) |
| **Setting & Structure** | Mixed "fever dream" tower; staged forward parkour gauntlet (~60–90s) with zone checkpoints & instant respawn |
| **Zones (v1)** | 1. **BPO Office** → 2. **Pinoy Mall / Food Court** → 3. **Rooftop / Skybridge Exit** |
| **3 Starter Abilities** | (1) **Tsinelas / Clock-In Dash**, (2) **Monobloc / Book "Duck & Cover" Shield**, (3) **"Bayad Po!" / Horn Shockwave** (blasts debris & props) |
| **Tone & Audio** | Cursed PH earthquake-drill satire (zero real-disaster grit/gore); original Taglish SFX + punchy announcer + big on-screen captions |
| **Share Hook** | Funny **"Official Drill Grade"** share card on finish or bonk |
| **Hosting & Budget** | 100% free static hosting, zero ads/payments, **\$0 infra ceiling** in v1 |

## Graphics & Asset Pipeline (Mobile-First, Filament-Benchmarked)

| Feature | High / Desktop Tier | Low / Mid-Range Android Tier (Auto Fallback) |
| :--- | :--- | :--- |
| **Tone Mapping** | `AgXToneMapping` (Filament/Blender-like highlight rolloff) | `AgXToneMapping` |
| **HDRI / IBL Lighting** | 1 compressed Poly Haven PMREM HDRI per zone (BPO fluorescent → mall skylight → golden Manila sunset; target `<300 KB` total) | Same compact pre-filtered PMREM per zone |
| **Shadow Maps & AO** | Blender-baked static AO/lightmaps + 1 tight `1024px` dynamic shadow frustum following the player | Baked static AO/lightmaps + soft blob shadow under player |
| **Reflections** | Per-zone PMREM + roughness/metalness PBR maps + 1 glossy planar reflection on the Mall floor | Per-zone PMREM + roughness/metalness PBR maps only |
| **Depth & Atmosphere** | Per-zone `FogExp2` Manila haze + drifting dust motes + parallax `blosm` skyline outside windows | Same (zero screen-space SSAO/DoF cost) |
| **Bloom & Post-FX** | Half-res selective `UnrealBloom` (threshold `> 1.0` for exit signs, strobes, shockwaves) | Disabled `EffectComposer`; additive glow sprites/halos instead |

### External Reference & Tool Stack

- **`Moh4696/open-3d-skills`** — Three.js code-driven scene patterns, real browser checks, and 60 fps virtual-clock capture workflows for promo/clip recording.
- **`google/filament`** — Reference PBR / IBL / `AgX`-style tone-mapping benchmark (not used as a WASM runtime).
- **`Poly-Haven/polyhavenassets`** — CC0 HDRIs, PBR textures, and prop references imported via Blender.
- **`Mesh2Motion`** — Open-source rigging, skinning, and animation pipeline (Mixamo alternative) for the runner and panicking NPCs.
- **`vvoovv/blosm`** — OpenStreetMap Metro Manila skyline backdrop imported into Blender for window vistas and rooftop parallax.
- **`EL4CTEO/blender-skills`** — Automated/headless Blender modeling, UV unwrapping, lightmap/AO baking, LOD generation, and GLB export QA.

## Key Assumptions & Validation Tests

- [ ] **Mid-range Android WebView performance:** Our baked-AO + `1024px` tight shadow + compact PMREM + auto-downgrade pipeline holds smooth playable FPS and crisp controls inside real mobile browsers (including TikTok/Messenger in-app WebViews).  
  *Validation test:* Ship a barebones Zone 1 (BPO Office) spike, test on at least one mid-range Android phone over mobile data, verify frame time (target 60 fps / graceful Low-tier fallback under 45 fps) and cold-load size.
- [ ] **Fast cold load drives completion:** Players clicking from Messenger/TikTok won't wait past a few seconds to play.  
  *Validation test:* Measure compressed bundle + Zone 1 Draco/KTX2 asset payload; aim for progressive/lazy loading of Zones 2 & 3 while playing Zone 1.
- [ ] **Third-person thumb controls feel fun, not frustrating:** Running, jumping, steering, and triggering 3 cooldown buttons on a portrait or landscape phone screen feels intuitive within 5 seconds.  
  *Validation test:* 5-person quick playtest with zero tutorial text — watch whether players land their first dash, shield, and shockwave naturally.
- [ ] **"Duck, Cover, and Parkour!" tone lands as funny, not insensitive:** PH players immediately read it as school/office drill comedy rather than real-disaster mockery.  
  *Validation test:* Share 10–15s Zone 1 clip and the Drill Grade card with a small Filipino friend group/community and check immediate reactions (laughs vs. discomfort).
- [ ] **Original Taglish audio + captions work on mute:** The game still reads clearly and humorously with phone volume off.  
  *Validation test:* Record a muted screen capture and confirm a first-time viewer understands the joke, objective, and ability triggers.
- [ ] **Drill Grade card drives shares:** Players willingly screenshot or share their grade after a bonk or win.  
  *Validation test:* Include 1-tap share/copy on the prototype results screen and observe unprompted sharing during playtesting.

## Risks & Mitigations

| Risk | Category | Mitigation |
| :--- | :--- | :--- |
| **"The Big One" sensitivity / social backlash** | Reputation / Safety | Keep framing unmistakably cartoonish drill satire (*"Duck, Cover, and Parkour!"*), zero gore/injury/real collapse tragedy, zero mocking real victims. |
| **Copyright strikes / muted TikTok uploads** | Legal / Distribution | Use only original or properly licensed SFX, original Taglish announcer lines, and CC0 Poly Haven assets. Zero trending copyrighted audio clips. |
| **Defamation / trademark claims** | Legal | Parody generic PH tropes (BPO floor, generic mall/food court, monobloc chair, sari-sari rooftop) — no real politicians, celebrities, or trademarked mall/company logos. |
| **In-app WebView crashes or sluggishness** | Technical / UX | Auto quality-tiering (disable `EffectComposer`, planar mirror, and dynamic shadow below FPS threshold); keep textures KTX2/WebP and meshes Draco-compressed. |
| **Unbounded cloud / infra bill** | Cost Control | Pure static frontend on free tier (Cloudflare Pages / Vercel / itch.io). Zero backend, zero accounts, zero metered APIs in v1 (`\$0` ceiling). |
| **Scope creep into a multi-month project** | Execution | Enforce the 3-Zone Vertical Slice (~60–90s) and prove Zone 1 feel/FPS before building Zones 2 & 3. |

## MVP Scope (v1 Vertical Slice)

**In scope:**
- Three.js mobile-first engine with responsive touch controls + desktop WASD/hotkey fallback
- Auto High/Low graphics quality tiering implementing the table above
- 3 handcrafted staged zones: **BPO Office → Pinoy Mall / Food Court → Rooftop / Skybridge Exit**
- Zone checkpoints, instant respawn, falling/shaking debris physics, basic panicking props/silhouettes
- 3 active cooldown abilities: **Tsinelas / Clock-In Dash**, **Monobloc / Book "Duck & Cover" Shield**, **"Bayad Po!" / Horn Shockwave**
- Original Taglish SFX + announcer cues + mute-friendly pop-up captions
- Shareable **"Official Drill Grade"** results card (image/copy-friendly, generated client-side)
- Static free-tier deployment

**Out of scope / Not Doing (and Why):**
- **Switching to Filament-WASM** — heavier WASM payload and harder custom arcade physics/Three.js ecosystem compared to benchmarking PBR inside Three.js.
- **Real-time multiplayer** — adds WebSocket/DO server infra, matchmaking friction, and cost risk before the solo loop is proven funny.
- **Online accounts & global leaderboards** — requires backend, auth, spam/cheating moderation, and ongoing ops cost.
- **Ads, payments, or cosmetics shop** — kills early viral retention and adds compliance work before traction exists.
- **5+ zones or endless procedural mode** — delays playtesting the core 60–90s comedic arc.
- **6+ unlockable abilities** — three balanced, memorable powers are enough to prove clutch clips and combos.
- **Screen-space SSR, SSAO, DoF, or cascaded shadow maps** — blow up mid-range Android GPU budgets; baked AO + `FogExp2` + PMREM cover the depth/reflection read cheaply.
- **Trending copyrighted meme audio or real people/brands** — unacceptable takedown, muted-clip, and legal risk.

## Open Questions (for Technical Design Spec)

- Portrait vs. landscape orientation lock (or adaptive) for mobile TikTok/Messenger play?
- Exact initial bundle-size budget (e.g., `<3 MB` boot + Zone 1, `<8 MB` total with lazy-loaded Zones 2 & 3)?
- Exact physics library choice (`cannon-es`, lightweight custom arcade AABB/capsule collider, or Rapier WASM) balancing mobile bundle size vs. ragdoll comedy?
- Exact static host choice (Cloudflare Pages, Vercel, or itch.io) and whether to capture clips via `open-3d-skills` virtual-clock pipeline?
- Visual design of the "Official Drill Grade" canvas card (dimensions optimized for FB Story/IG Story/TikTok 9:16 vs. Messenger 1:1 preview).
