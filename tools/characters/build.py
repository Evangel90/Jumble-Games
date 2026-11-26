"""
Builds the Jumble Games contestants with MakeHuman (MPFB2) inside headless Blender
and exports one rigged GLB per contestant.

Run via tools/characters/build.sh (it passes the arguments):
    blender -b --python tools/characters/build.py -- <cast.json> <out_dir> [ids...]
"""
import json
import math
import os
import sys

import bpy

from bl_ext.blender_org.mpfb.services.exportservice import ExportService
from bl_ext.blender_org.mpfb.services.humanservice import HumanService
from bl_ext.blender_org.mpfb.services.objectservice import ObjectService
from bl_ext.blender_org.mpfb.services.targetservice import TargetService

ARGS = sys.argv[sys.argv.index("--") + 1 :]
CAST_PATH, OUT_DIR = ARGS[0], ARGS[1]
ONLY = set(ARGS[2:])

with open(CAST_PATH) as f:
    CAST = json.load(f)
UNIFORM = CAST["uniform"]
ASSETS = os.path.join(os.path.dirname(os.path.abspath(CAST_PATH)), "..", "vendor", "mh_system")


def log(*a):
    print("[jumble]", *a, flush=True)


def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_color(h, alpha=1.0):
    h = h.lstrip("#")
    r, g, b = (int(h[i : i + 2], 16) / 255 for i in (0, 2, 4))
    return (srgb_to_linear(r), srgb_to_linear(g), srgb_to_linear(b), alpha)


def clear_scene():
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    for coll in (bpy.data.meshes, bpy.data.armatures, bpy.data.materials, bpy.data.images):
        for block in list(coll):
            if block.users == 0:
                coll.remove(block)


def human_info_for(c):
    info = HumanService._create_default_human_info_dict()
    info["name"] = c["id"]
    info["phenotype"] = c["phenotype"]
    info["rig"] = "mixamo"
    info["eyes"] = "high-poly.mhclo"
    info["eyebrows"] = c["eyebrows"] + ".mhclo"
    info["eyelashes"] = "eyelashes01.mhclo"
    info["teeth"] = "teeth_base.mhclo"
    info["hair"] = (c["hair"] + ".mhclo") if c["hair"] else ""
    suit = "male_casualsuit02" if c["sex"] == "male" else "female_casualsuit01"
    info["clothes"] = [suit + ".mhclo", UNIFORM["shoes"] + ".mhclo"]
    info["skin_mhmat"] = c["skin"] + ".mhmat"
    info["skin_material_type"] = "GAMEENGINE"
    info["eyes_material_type"] = "MAKESKIN"
    info["clothes_material_type"] = "GAMEENGINE"
    return info


def children_of(rig):
    return [o for o in bpy.data.objects if o.parent == rig]


def principled(mat):
    for n in mat.node_tree.nodes:
        if n.type == "BSDF_PRINCIPLED":
            return n
    return None


def find_image(mat, hint):
    for n in mat.node_tree.nodes:
        if n.type == "TEX_IMAGE" and n.image and hint in n.image.name.lower():
            return n.image
    return None


def flat_fabric(name, color_hex, roughness, normal_image):
    """A solid-colour fabric that keeps the garment's folds via its normal map."""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = principled(mat)
    bsdf.inputs["Base Color"].default_value = hex_color(color_hex)
    bsdf.inputs["Roughness"].default_value = roughness
    if normal_image is not None:
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = normal_image
        tex.image.colorspace_settings.name = "Non-Color"
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nt.links.new(tex.outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def restyle_suit(suit_obj, rig, c):
    """Split the casual suit into a seat-coloured top and dark trousers (drops the logo)."""
    src = suit_obj.active_material
    normal_img = find_image(src, "normal") if src else None
    top = flat_fabric(f"{c['id']}_top", c["seat_color"], UNIFORM["top_roughness"], normal_img)
    trousers = flat_fabric(f"{c['id']}_trousers", UNIFORM["trousers_color"], UNIFORM["trousers_roughness"], normal_img)

    mesh = suit_obj.data
    mesh.materials.clear()
    mesh.materials.append(top)
    mesh.materials.append(trousers)

    # The suit is two loose mesh islands (top, trousers). Colour each island whole,
    # so a shirt hem hanging over the waistband stays seat-coloured.
    mw = suit_obj.matrix_world
    polys = mesh.polygons
    neighbours = {}
    for poly in polys:
        for key in poly.edge_keys:
            neighbours.setdefault(key, []).append(poly.index)
    seen = set()
    islands = []
    for poly in polys:
        if poly.index in seen:
            continue
        stack, comp = [poly.index], []
        seen.add(poly.index)
        while stack:
            i = stack.pop()
            comp.append(i)
            for key in polys[i].edge_keys:
                for j in neighbours[key]:
                    if j not in seen:
                        seen.add(j)
                        stack.append(j)
        mean_z = sum((mw @ polys[i].center).z for i in comp) / len(comp)
        islands.append((mean_z, comp))
    islands.sort(key=lambda t: -t[0])
    top_z = islands[0][0]
    for mean_z, comp in islands:
        index = 0 if mean_z > top_z - 0.25 else 1
        for i in comp:
            polys[i].material_index = index


def tint_hair(hair_obj, tint_hex):
    """Recolour hair by multiplying its texture pixels (keeps strands and alpha)."""
    import numpy as np

    tint = np.array(hex_color(tint_hex)[:3], dtype=np.float32)
    # Normalise so the brightest hair strands land near the tint colour.
    for slot in hair_obj.material_slots:
        mat = slot.material
        if not mat or not mat.use_nodes:
            continue
        for n in mat.node_tree.nodes:
            if n.type != "TEX_IMAGE" or not n.image or "normal" in n.image.name.lower():
                continue
            img = n.image
            px = np.empty(len(img.pixels), dtype=np.float32)
            img.pixels.foreach_get(px)
            px = px.reshape(-1, 4)
            luma = px[:, :3] @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
            scale = 1.0 / max(float(np.percentile(luma, 95)), 1e-3)
            px[:, :3] = np.clip(luma[:, None] * scale * tint[None, :], 0.0, 1.0)
            img.pixels.foreach_set(px.ravel())
            img.update()


def relink_base_color(obj):
    """glTF export drops textures routed through Mix nodes (eyes use one). Link the
    image straight into Base Color instead."""
    for slot in obj.material_slots:
        mat = slot.material
        if not mat or not mat.use_nodes:
            continue
        nt = mat.node_tree
        bsdf = principled(mat)
        if bsdf is None:
            continue
        link = next((l for l in nt.links if l.to_socket == bsdf.inputs["Base Color"]), None)
        if link is None or link.from_node.type == "TEX_IMAGE":
            continue
        tex = next((n for n in nt.nodes if n.type == "TEX_IMAGE" and n.image and "normal" not in n.image.name.lower()), None)
        if tex is not None:
            nt.links.remove(link)
            nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])


def set_eye_color(eyes_obj, color):
    path = os.path.join(ASSETS, "eyes", "materials", f"{color}_eye.png")
    if not os.path.exists(path):
        log("eye texture missing", path)
        return
    img = bpy.data.images.load(path, check_existing=True)
    for slot in eyes_obj.material_slots:
        if slot.material and slot.material.use_nodes:
            for n in slot.material.node_tree.nodes:
                if n.type == "TEX_IMAGE" and n.image and "normal" not in n.image.name.lower():
                    n.image = img
                    return


CUTOUT_KINDS = {"Hair", "Eyebrows", "Eyelashes", "Eyes"}  # eyes: clear cornea over the iris


def fix_material_alpha(obj, kind):
    """MakeHuman materials export as alpha BLEND, which makes the skin see-through
    (eyeballs and teeth show through the face). Make everything opaque and
    back-face culled, except hair/brows/lashes, which become alpha-clipped (MASK)."""
    cutout = kind in CUTOUT_KINDS
    for slot in obj.material_slots:
        mat = slot.material
        if not mat or not mat.use_nodes:
            continue
        nt = mat.node_tree
        bsdf = principled(mat)
        if bsdf is None:
            continue
        alpha_in = bsdf.inputs["Alpha"]
        links = [l for l in nt.links if l.to_socket == alpha_in]
        if cutout and links:
            src = links[0].from_socket
            for l in links:
                nt.links.remove(l)
            rnd = nt.nodes.new("ShaderNodeMath")
            rnd.operation = "ROUND"
            nt.links.new(src, rnd.inputs[0])
            nt.links.new(rnd.outputs[0], alpha_in)
            mat.use_backface_culling = False
        else:
            for l in links:
                nt.links.remove(l)
            alpha_in.default_value = 1.0
            mat.use_backface_culling = kind not in ("Clothes",)
        if hasattr(mat, "surface_render_method"):
            mat.surface_render_method = "DITHERED"


def trim_socks(shoes_obj, max_z=0.13):
    """Delete sock geometry above the sneaker; it pokes through narrow trouser hems."""
    import bmesh

    mw = shoes_obj.matrix_world
    bm = bmesh.new()
    bm.from_mesh(shoes_obj.data)
    doomed = [f for f in bm.faces if (mw @ f.calc_center_median()).z > max_z]
    bmesh.ops.delete(bm, geom=doomed, context="FACES")
    bm.to_mesh(shoes_obj.data)
    bm.free()


def inflate(obj, distance):
    """Push a garment out along its vertex normals so skin can't poke through when posed."""
    mesh = obj.data
    for v in mesh.vertices:
        v.co += v.normal * distance
    mesh.update()


def shrink_textures(max_size):
    for img in bpy.data.images:
        if img.size[0] > max_size or img.size[1] > max_size:
            img.scale(max_size, max_size)


def build(c):
    clear_scene()
    log("building", c["id"])
    settings = HumanService.get_default_deserialization_settings()
    settings["subdiv_levels"] = 0
    basemesh = HumanService.deserialize_from_dict(human_info_for(c), settings)

    rig = ObjectService.find_object_of_type_amongst_nearest_relatives(basemesh, "Skeleton")
    if rig is None:
        rig = basemesh.parent
    log("rig", rig.name if rig else None, "children", [o.name for o in children_of(rig)])

    # Bake the phenotype into the mesh, then apply masks (helpers + skin hidden under clothes).
    TargetService.bake_targets(basemesh)
    ExportService.bake_modifiers_remove_helpers(basemesh, bake_masks=True, bake_subdiv=False, remove_helpers=True)

    for obj in children_of(rig):
        kind = ObjectService.get_object_type(obj)
        name = obj.name.lower()
        log("part", obj.name, kind)
        relink_base_color(obj)
        # Shoes include socks with alpha cut-outs, so treat them like hair.
        fix_material_alpha(obj, "Hair" if (kind == "Clothes" and "shoes" in name) else kind)
        if kind == "Clothes" and "suit" in name:
            restyle_suit(obj, rig, c)
            inflate(obj, 0.004)
        elif kind == "Clothes" and "shoes" in name:
            trim_socks(obj)
        elif kind == "Hair" and c.get("hair_tint"):
            tint_hair(obj, c["hair_tint"])
        elif kind == "Eyes":
            set_eye_color(obj, c["eyes"])

    shrink_textures(1024)

    # Export rig + all its meshes.
    bpy.ops.object.select_all(action="DESELECT")
    rig.select_set(True)
    for obj in children_of(rig):
        obj.select_set(True)
    bpy.context.view_layer.objects.active = rig
    os.makedirs(OUT_DIR, exist_ok=True)
    out = os.path.join(OUT_DIR, f"{c['id']}.glb")
    bpy.ops.export_scene.gltf(
        filepath=out,
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_skins=True,
        export_morph=True,
        export_animations=False,
        export_yup=True,
        export_image_format="WEBP",
    )
    tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in children_of(rig) if o.type == "MESH")
    log("exported", out, "triangles", tris)


for contestant in CAST["contestants"]:
    if ONLY and contestant["id"] not in ONLY:
        continue
    build(contestant)
log("done")
