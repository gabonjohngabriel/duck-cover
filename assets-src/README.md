# Blender → GLB Asset Pipeline (`assets-src/`)

This folder holds offline Blender source files (`.blend`) and raw intermediate exports (`assets-src/exported/`, gitignored). Nothing in `assets-src/` is bundled into `dist/`.

The game follows a **greybox-first swap contract**: runtime code renders procedural/greybox geometry until optimized `.glb`, `.hdr`, and audio assets are dropped into `public/assets/`.

---

## Directory Layout

```text
assets-src/
├── characters/          # runner.blend (Mesh2Motion rig + clips)
├── zones/               # z1_bpo.blend, z2_mall.blend, z3_rooftop.blend
└── exported/            # gitignored raw GLBs written by scripts/export-glb.py

public/assets/
├── models/              # Optimized runtime GLBs (runner.glb, z1_bpo.glb, z2_mall.glb, z3_rooftop.glb)
├── env/                 # 256×128 equirectangular HDRIs (z1_bpo.hdr, z2_mall.hdr, z3_rooftop.hdr)
├── audio/               # Optional recorded Taglish SFX / ambience
└── decoders/            # Self-hosted Draco & Basis/KTX2 WASM decoders (zero CDN dependency)
```

---

## Authoring Tools & Asset Sources

- **Procedural Blender MCP authoring:** [`EL4CTEO/blender-skills`](https://github.com/EL4CTEO/blender-skills) for headless scene assembly, material assignment, and baking.
- **Manila skyline backdrop:** [`vvoovv/blosm`](https://github.com/vvoovv/blosm) OpenStreetMap building massing around Makati / EDSA, decimated into an unlit `BG_SKYLINE` ring with no collision.
- **Character rigging & clips (`runner.glb`):** [`Mesh2Motion`](https://mesh2motion.org/) (`<= 6,000` tris) exporting animation clips:
  `Idle`, `Run`, `Jump`, `Fall`, `Dash`, `ShieldCrouch`, `ShockwaveShout`, `Bonk`.
- **PBR textures & HDRIs:** [Poly Haven](https://polyhaven.com/) (CC0), downscaled to `256×128` `.hdr` (`<= 100 KB` each).

---

## Blender Scene & Naming Contract

Author in Blender using **Z-up** (`1 unit = 1 m`), apply scale `(1, 1, 1)` on all objects (`Ctrl+A → Scale`), and export with `+Y up` (`export_yup=True`).

| Prefix / Material | Runtime Handling |
| :--- | :--- |
| `COL_BOX_<id>` | Static AABB/OBB collider; mesh hidden at runtime |
| `COL_SLIP_<id>` | Wet-floor / slippery friction zone (Zone 2 Food Court) |
| `HAZARD_TILT_<id>` | Floor segment driven by `earthquake.ts` tilt curve |
| `HAZARD_SPAWN_<id>` | Spawner anchor for falling ceiling tiles / flying monobloc chairs |
| `PROP_BLAST_<id>` | Knockable track prop blasted sky-high by `"Bayad Po!"` shockwave |
| `CHECKPOINT_<1\|2\|3>` | Zone respawn anchor + camera forward yaw |
| `ZONE_EXIT` | Door/elevator cut trigger swapping to the next zone |
| `FINISH_EXIT` | Rooftop skybridge goal trigger |
| `SIGN_<id>` | PH signage atlas (`emissiveIntensity > 1.0` for exit signs / strobes) |
| `MAT_MALL_MIRROR` | Single flat quad in Zone 2 bound to High-tier planar `Reflector` |
| `BG_SKYLINE` | Decimated `blosm` Metro Manila skyline ring (unlit, no collision) |

---

## UV Channels & Cycles Baking

Every static visual mesh must define two UV layers in exact order:

1. **`UVMap` (channel `0`):** Tiled/atlased PBR `baseColor`, `roughness`, `metalness`, and optional `normal`.
2. **`LightmapUV` (channel `1`):** Non-overlapping atlas baked in Cycles (`AO` + indirect diffuse), exported as a compressed texture and bound to Three.js `aoMap` / `lightMap` (`channel = 1`).

---

## Pipeline Commands

1. **Export & validate from Blender** (checks prefixes, `(1, 1, 1)` scale within `1e-4`, `UVMap` / `LightmapUV`, and exports `+Y up` GLB):
   ```bash
   blender --background assets-src/zones/z1_bpo.blend --python scripts/export-glb.py -- --out assets-src/exported/z1_bpo.glb
   ```
2. **Optimize GLBs** (`dedupe`, `prune`, texture resize `<= 1024`, WebP, Draco into `public/assets/models/`):
   ```bash
   npm run assets:optimize
   ```
3. **Build & verify asset/bundle budgets**:
   ```bash
   npm run build && npm run assets:check
   ```

---

## Self-Hosted Decoders (`public/assets/decoders/`)

Never fetch Draco or KTX2/Basis decoders from external CDNs. Copy the WASM/JS decoder files directly from the installed `three` package into `public/assets/decoders/`:

```bash
# Draco GLTF decoder -> public/assets/decoders/draco/
cp -r node_modules/three/examples/jsm/libs/draco/gltf/* public/assets/decoders/draco/

# Basis / KTX2 transcoder -> public/assets/decoders/basis/
cp -r node_modules/three/examples/jsm/libs/basis/* public/assets/decoders/basis/
```

---

## Hard Byte Budgets (`scripts/check-budgets.mjs`)

| Metric | Ceiling |
| :--- | :--- |
| Core JS + CSS (entry, gzipped) | `<= 220 KB` |
| Boot + Zone 1 payload | `<= 2.5 MB` |
| Zone 2 lazy payload | `<= 1.8 MB` |
| Zone 3 lazy payload | `<= 1.8 MB` |
| Per-zone HDRI (`public/assets/env/*.hdr`) | `<= 100 KB` |
| Total shipped payload | `<= 6.5 MB` |
