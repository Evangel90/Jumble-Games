"""
Converts Mixamo FBX files to web GLBs inside headless Blender.

    blender -b --python tools/characters/convert_fbx.py -- character <in.fbx> <out.glb> [max_texture]
    blender -b --python tools/characters/convert_fbx.py -- animation <in.fbx> <out.glb> <clip_name>

character: rigged mesh, textures downscaled (default 1024) and re-encoded as WebP.
animation: skeleton + one action renamed to <clip_name> (no mesh).
"""
import os
import sys

import bpy

args = sys.argv[sys.argv.index("--") + 1 :]
mode, src, out = args[0], args[1], args[2]


def log(*a):
    print("[convert]", *a, flush=True)


for obj in list(bpy.data.objects):
    bpy.data.objects.remove(obj, do_unlink=True)
for action in list(bpy.data.actions):
    bpy.data.actions.remove(action)

bpy.ops.import_scene.fbx(filepath=src)
armature = next(o for o in bpy.data.objects if o.type == "ARMATURE")
os.makedirs(os.path.dirname(out), exist_ok=True)

if mode == "character":
    max_tex = int(args[3]) if len(args) > 3 else 1024
    for img in bpy.data.images:
        if img.size[0] > max_tex or img.size[1] > max_tex:
            img.scale(max_tex, max_tex)
    # Mixamo materials sometimes come in with alpha blending on opaque skin; force opaque
    # except for eyelashes / hair-like materials.
    for mat in bpy.data.materials:
        if not mat.use_nodes:
            continue
        name = mat.name.lower()
        bsdf = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if bsdf is None:
            continue
        if any(k in name for k in ("lash", "hair", "brow")):
            continue
        for link in [l for l in mat.node_tree.links if l.to_socket == bsdf.inputs["Alpha"]]:
            mat.node_tree.links.remove(link)
        bsdf.inputs["Alpha"].default_value = 1.0
    # Mixamo characters ship glossiness maps wired into Roughness, plus a constant 0.5
    # metallic: that renders as wet plastic. Invert the gloss maps and make it dielectric.
    import numpy as np

    inverted = set()
    for mat in bpy.data.materials:
        bsdf = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None) if mat.use_nodes else None
        if bsdf is None:
            continue
        bsdf.inputs["Metallic"].default_value = 0.0
        for link in mat.node_tree.links:
            img = getattr(link.from_node, "image", None)
            if link.to_socket == bsdf.inputs["Roughness"] and img and "gloss" in img.filepath.lower() and img.name not in inverted:
                px = np.empty(len(img.pixels), dtype=np.float32)
                img.pixels.foreach_get(px)
                px = px.reshape(-1, 4)
                px[:, :3] = 1.0 - px[:, :3]
                img.pixels.foreach_set(px.ravel())
                img.update()
                inverted.add(img.name)
    log("inverted gloss maps", sorted(inverted))
    # The FBX ships an embedded animation (bind pose); drop it.
    if armature.animation_data:
        armature.animation_data_clear()
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(
        filepath=out,
        export_format="GLB",
        use_selection=True,
        export_skins=True,
        export_animations=False,
        export_image_format="WEBP",
        export_yup=True,
    )
    tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in bpy.data.objects if o.type == "MESH")
    log("character", out, "triangles", tris)

elif mode == "animation":
    clip = args[3]
    action = armature.animation_data.action
    action.name = clip
    # Keep only the skeleton.
    for obj in list(bpy.data.objects):
        if obj.type != "ARMATURE":
            bpy.data.objects.remove(obj, do_unlink=True)
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(
        filepath=out,
        export_format="GLB",
        use_selection=True,
        export_skins=False,
        export_animations=True,
        export_animation_mode="ACTIVE_ACTIONS",
        export_force_sampling=True,
        export_yup=True,
    )
    log("animation", clip, out, "frames", tuple(action.frame_range))
