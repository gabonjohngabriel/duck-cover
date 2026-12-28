"""Standalone Blender headless GLB exporter and contract validator.

Usage:
    blender --background <file.blend> --python scripts/export-glb.py -- --out <out.glb>
"""

from __future__ import annotations

import argparse
import os
import re
import sys

import bpy  # type: ignore[import-not-found]


ALLOWED_PREFIXES = (
    "COL_BOX_",
    "COL_SLIP_",
    "HAZARD_TILT_",
    "HAZARD_SPAWN_",
    "PROP_BLAST_",
    "CHECKPOINT_",
    "ZONE_EXIT",
    "FINISH_EXIT",
    "SIGN_",
    "MAT_MALL_MIRROR",
    "BG_SKYLINE",
)

# Stems reserved for gameplay/contract entities so typos fail validation.
RESERVED_CONTRACT_STEMS = (
    "COL_",
    "HAZARD_",
    "PROP_",
    "CHECKPOINT",
    "ZONE_EXIT",
    "FINISH_EXIT",
    "SIGN",
    "MAT_",
    "BG_",
)

NON_STATIC_MESH_PREFIXES = (
    "COL_BOX_",
    "COL_SLIP_",
    "HAZARD_SPAWN_",
    "CHECKPOINT_",
    "ZONE_EXIT",
    "FINISH_EXIT",
    "BG_SKYLINE",
)

SCALE_TOLERANCE = 1e-4


def parse_args(argv: list[str]) -> argparse.Namespace:
    if "--" in argv:
        script_args = argv[argv.index("--") + 1 :]
    else:
        script_args = []

    parser = argparse.ArgumentParser(description="Validate Blender scene contract and export GLB.")
    parser.add_argument("--out", required=True, help="Destination .glb path.")
    parser.add_argument(
        "--max-tris",
        type=int,
        default=None,
        help="Optional triangle ceiling for exported meshes.",
    )
    parser.add_argument(
        "--strict-prefixes",
        action="store_true",
        help="Require every non-light/camera object to match an ALLOWED_PREFIXES entry.",
    )
    return parser.parse_args(script_args)


def has_valid_contract_prefix(name: str) -> bool:
    if name in ("ZONE_EXIT", "FINISH_EXIT", "MAT_MALL_MIRROR", "BG_SKYLINE"):
        return True
    if name.startswith("CHECKPOINT_"):
        return bool(re.match(r"^CHECKPOINT_[123](?:_.*)?$", name))
    return any(name.startswith(prefix) for prefix in ALLOWED_PREFIXES)


def is_reserved_stem(name: str) -> bool:
    return any(name.startswith(stem) for stem in RESERVED_CONTRACT_STEMS)


def is_armature_driven(obj: bpy.types.Object) -> bool:
    if obj.parent and obj.parent.type == "ARMATURE":
        return True
    return any(mod.type == "ARMATURE" for mod in obj.modifiers)


def count_evaluated_tris(obj: bpy.types.Object, depsgraph: bpy.types.Depsgraph) -> int:
    eval_obj = obj.evaluated_get(depsgraph)
    mesh = eval_obj.to_mesh()
    if mesh is None:
        return 0
    try:
        mesh.calc_loop_triangles()
        return len(mesh.loop_triangles)
    finally:
        eval_obj.to_mesh_clear()


def validate_scene(strict_prefixes: bool, max_tris: int | None) -> list[str]:
    errors: list[str] = []
    depsgraph = bpy.context.evaluated_depsgraph_get()
    total_tris = 0

    for obj in bpy.context.scene.objects:
        if obj.type in ("CAMERA", "LIGHT"):
            continue

        # 1. Validate naming contract
        if strict_prefixes:
            if not has_valid_contract_prefix(obj.name):
                errors.append(
                    f"Object '{obj.name}' does not match allowed contract prefixes: {', '.join(ALLOWED_PREFIXES)}"
                )
        elif obj.type == "EMPTY" or is_reserved_stem(obj.name):
            if not has_valid_contract_prefix(obj.name):
                errors.append(
                    f"Contract object '{obj.name}' has invalid prefix/format (allowed: {', '.join(ALLOWED_PREFIXES)})"
                )

        # 2. Validate applied scale (1, 1, 1) within 1e-4
        sx, sy, sz = obj.scale
        if (
            abs(sx - 1.0) > SCALE_TOLERANCE
            or abs(sy - 1.0) > SCALE_TOLERANCE
            or abs(sz - 1.0) > SCALE_TOLERANCE
        ):
            errors.append(
                f"Object '{obj.name}' has unapplied scale ({sx:.6f}, {sy:.6f}, {sz:.6f}); "
                "apply scale to (1, 1, 1) before exporting."
            )

        if obj.type != "MESH" or obj.data is None:
            continue

        total_tris += count_evaluated_tris(obj, depsgraph)

        # 3. Validate UVMap (channel 0) and LightmapUV (channel 1) on static visual meshes
        is_static_visual = (
            not obj.name.startswith(NON_STATIC_MESH_PREFIXES)
            and not is_armature_driven(obj)
        )
        if is_static_visual:
            uv_layers = obj.data.uv_layers
            if len(uv_layers) < 2:
                errors.append(
                    f"Static visual mesh '{obj.name}' requires 2 UV channels: "
                    "'UVMap' (channel 0) and 'LightmapUV' (channel 1)."
                )
            else:
                if uv_layers[0].name != "UVMap":
                    errors.append(
                        f"Static visual mesh '{obj.name}' UV channel 0 must be named 'UVMap' (got '{uv_layers[0].name}')."
                    )
                if uv_layers[1].name != "LightmapUV":
                    errors.append(
                        f"Static visual mesh '{obj.name}' UV channel 1 must be named 'LightmapUV' (got '{uv_layers[1].name}')."
                    )

    if max_tris is not None and total_tris > max_tris:
        errors.append(
            f"Scene triangle count ({total_tris}) exceeds --max-tris ceiling ({max_tris})."
        )

    return errors


def export_glb(out_path: str) -> None:
    out_dir = os.path.dirname(os.path.abspath(out_path))
    if out_dir:
        os.makedirs(out_dir, exist_ok=True)

    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_yup=True,
        export_apply=False,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_cameras=False,
        export_lights=False,
        export_animations=True,
        export_extras=True,
    )


def main() -> int:
    args = parse_args(sys.argv)
    errors = validate_scene(strict_prefixes=args.strict_prefixes, max_tris=args.max_tris)

    if errors:
        print("[export-glb] Validation failed:", file=sys.stderr)
        for err in errors:
            print(f"  - {err}", file=sys.stderr)
        return 1

    export_glb(args.out)
    print(f"[export-glb] Exported validated GLB (+Y up) to {args.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
