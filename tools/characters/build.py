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


# ARKit face units (MakeHuman "faceunits01" pack, CC0, by Mika Suominen) baked in as shape keys,
# so the game can blink, smile, gasp and talk. Only the ones the game drives are exported; eye
# direction uses bones instead (rotation, not a mesh blend).
FACE_UNITS = [
    "eyeBlinkLeft", "eyeBlinkRight", "eyeWideLeft", "eyeWideRight", "eyeSquintLeft", "eyeSquintRight",
    "browInnerUp", "browDownLeft", "browDownRight", "browOuterUpLeft", "browOuterUpRight",
    "cheekSquintLeft", "cheekSquintRight", "noseSneerLeft", "noseSneerRight",
    "jawOpen", "mouthClose", "mouthFunnel", "mouthPucker",
    "mouthSmileLeft", "mouthSmileRight", "mouthFrownLeft", "mouthFrownRight",
    "mouthStretchLeft", "mouthStretchRight", "mouthPressLeft", "mouthPressRight",
    "mouthRollLower", "mouthShrugUpper", "mouthUpperUpLeft", "mouthUpperUpRight",
]


def add_face_units(basemesh):
    from bl_ext.blender_org.mpfb.services.faceservice import FaceService

    TargetService.bulk_load_targets(basemesh, [{"target": n, "value": 0.0} for n in FACE_UNITS])
    keys = [k.name for k in basemesh.data.shape_keys.key_blocks] if basemesh.data.shape_keys else []
    log("face shape keys", len(keys), keys[:6])
    # Carry them onto the eyebrows, eyelashes, eyes and teeth (via their MHCLO fitting data).
    FaceService.interpolate_targets(basemesh)


def boundary_loops(obj):
    """Open-edge loops of a mesh: [(vertex indices, centre (world), edge count)]."""
    import bmesh

    bm = bmesh.new()
    bm.from_mesh(obj.data)
    edges = [e for e in bm.edges if e.is_boundary]
    seen, loops = set(), []
    for e in edges:
        if e.index in seen:
            continue
        stack, comp = [e], []
        seen.add(e.index)
        while stack:
            x = stack.pop()
            comp.append(x)
            for v in x.verts:
                for y in v.link_edges:
                    if y.is_boundary and y.index not in seen:
                        seen.add(y.index)
                        stack.append(y)
        vs = {v.index for x in comp for v in x.verts}
        c = sum((obj.matrix_world @ obj.data.vertices[i].co for i in vs), start=__import__("mathutils").Vector()) / len(vs)
        loops.append((vs, c, len(comp)))
    bm.free()
    return loops


def keep_skin_near_openings(basemesh, rig, reach=0.03):
    """MakeHuman deletes the skin under each garment. At a neckline or cuff that leaves a hole you
    can see through (the inside of the shirt's back). Keep the skin within `reach` of a garment's
    open edges so openings show a neck and chest, not a void."""
    from mathutils import kdtree

    mw = basemesh.matrix_world
    for obj in children_of(rig):
        if ObjectService.get_object_type(obj) != "Clothes" or "suit" not in obj.name.lower():
            continue
        group = basemesh.vertex_groups.get(f"Delete.{obj.name.split('.', 1)[-1]}")
        if group is None:
            log("no delete group for", obj.name)
            continue
        mesh = obj.data
        count = {}
        for e in mesh.edges:
            count[e.key] = 0
        for p in mesh.polygons:
            for k in p.edge_keys:
                count[k] += 1
        edge_verts = {i for k, n in count.items() if n == 1 for i in k}
        tree = kdtree.KDTree(len(edge_verts))
        for i in edge_verts:
            tree.insert(obj.matrix_world @ mesh.vertices[i].co, i)
        tree.balance()
        freed = []
        for v in basemesh.data.vertices:
            if any(g.group == group.index for g in v.groups):
                _, _, dist = tree.find(mw @ v.co)
                if dist is not None and dist < reach:
                    freed.append(v.index)
        group.remove(freed)
        log("kept skin near openings of", obj.name, len(freed), "verts")


def subdivide(obj, levels=1):
    """Smooth a low-poly garment (one Catmull-Clark step, applied before the armature)."""
    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    if obj.data.shape_keys:
        obj.shape_key_clear()  # face units carried over by interpolation; a shirt doesn't need them
    mod = obj.modifiers.new("Smooth", "SUBSURF")
    mod.levels = levels
    mod.render_levels = levels
    while obj.modifiers[0] != mod:
        bpy.ops.object.modifier_move_up(modifier=mod.name)
    bpy.ops.object.modifier_apply(modifier=mod.name)
    for p in obj.data.polygons:
        p.use_smooth = True


def copy_body_weights(garment, basemesh, reach=0.12):
    """Around the neckline, give the garment the body's own skin weights (nearest face,
    interpolated) so the collar moves exactly with the skin under it; MakeHuman's fitted
    weights drift there and the chest pokes through the collar in some poses. Elsewhere the
    garment keeps its own weights (a full transfer tears the armpits). Fades out over `reach`."""
    from mathutils import kdtree

    mw = garment.matrix_world
    loops = boundary_loops(garment)
    neck = max(loops, key=lambda l: l[1].z)[0]  # the highest opening
    tree = kdtree.KDTree(len(neck))
    for i in neck:
        tree.insert(mw @ garment.data.vertices[i].co, i)
    tree.balance()
    zone = garment.vertex_groups.new(name="NeckZone")
    for v in garment.data.vertices:
        _, _, d = tree.find(mw @ v.co)
        w = max(0.0, 1.0 - d / reach)
        if w > 0:
            zone.add([v.index], w * w * (3 - 2 * w), "REPLACE")

    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = garment
    garment.select_set(True)
    mod = garment.modifiers.new("BodyWeights", "DATA_TRANSFER")
    mod.object = basemesh
    mod.use_vert_data = True
    mod.data_types_verts = {"VGROUP_WEIGHTS"}
    mod.vert_mapping = "POLYINTERP_NEAREST"
    mod.layers_vgroup_select_src = "ALL"
    mod.layers_vgroup_select_dst = "NAME"
    mod.vertex_group = zone.name
    bpy.ops.object.datalayout_transfer(modifier=mod.name)
    while garment.modifiers[0] != mod:
        bpy.ops.object.modifier_move_up(modifier=mod.name)
    bpy.ops.object.modifier_apply(modifier=mod.name)
    for vg in list(garment.vertex_groups):
        if vg.name.startswith("Delete.") or vg.name in ("body", "HelperGeometry", "JointCubes", "NeckZone"):
            garment.vertex_groups.remove(vg)


def add_eye_bones(rig, eyes_obj):
    """Two eye bones under the head, eyeballs weighted 100% to them: the game turns them to aim
    the gaze (look at the camera, at the floor, at the opponent)."""
    import mathutils

    mw = eyes_obj.matrix_world
    pts = [mw @ v.co for v in eyes_obj.data.vertices]
    to_rig = rig.matrix_world.inverted()
    bpy.context.view_layer.objects.active = rig
    for o in bpy.context.selected_objects:
        o.select_set(False)
    rig.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    eb = rig.data.edit_bones
    head = next(b for b in eb if b.name.endswith("Head"))
    prefix = head.name[: -len("Head")]
    left_arm = next(b for b in eb if b.name.endswith("LeftArm"))
    left_sign = 1.0 if (rig.matrix_world @ left_arm.head).x > 0 else -1.0
    groups = {}
    for side, sign in (("Left", left_sign), ("Right", -left_sign)):
        side_pts = [p for p in pts if p.x * sign > 0]
        lo = mathutils.Vector((min(p.x for p in side_pts), min(p.y for p in side_pts), min(p.z for p in side_pts)))
        hi = mathutils.Vector((max(p.x for p in side_pts), max(p.y for p in side_pts), max(p.z for p in side_pts)))
        radius = (hi.x - lo.x) / 2
        centre = mathutils.Vector(((lo.x + hi.x) / 2, 0, (lo.z + hi.z) / 2))
        # The cornea bulges forward (−Y in Blender): centre the pivot on the ball, behind it.
        centre.y = hi.y - radius
        b = eb.new(f"{prefix}{side}Eye")
        b.head = to_rig @ centre
        b.tail = to_rig @ (centre + mathutils.Vector((0, -radius * 1.5, 0)))
        b.parent = head
        b.use_connect = False
        groups[b.name] = sign
    bpy.ops.object.mode_set(mode="OBJECT")
    for vg in list(eyes_obj.vertex_groups):
        eyes_obj.vertex_groups.remove(vg)
    for name, sign in groups.items():
        vg = eyes_obj.vertex_groups.new(name=name)
        idx = [v.index for v in eyes_obj.data.vertices if (mw @ v.co).x * sign > 0]
        vg.add(idx, 1.0, "REPLACE")
    log("eye bones", list(groups))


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


def relax_chest(obj, sex):
    """A knit top hangs from the chest in one plane; the garment as exported clings to each
    pectoral like a second skin, which reads as a balloon. Relax the front of the top between
    the collar and the stomach so it drapes. (The skin under clothes is already removed, so
    nothing can poke through.)"""
    import bmesh

    mesh = obj.data
    mw = obj.matrix_world
    top = [p for p in mesh.polygons if p.material_index == 0]
    if not top:
        return
    ids = {v for p in top for v in p.vertices}
    zs = [(mw @ mesh.vertices[i].co).z for i in ids]
    z_hem, z_collar = min(zs), max(zs)
    # Sleeves (A-pose) share the height range: keep to the trunk.
    # Down past the bottom of the ribcage, so no crease is left under the chest.
    lo = z_collar - 0.52
    hi = z_collar - 0.05
    front_y = sum((mw @ mesh.vertices[i].co).y for i in ids) / len(ids)
    picked = set()
    for i in ids:
        w = mw @ mesh.vertices[i].co
        if lo < w.z < hi and abs(w.x) < 0.2 and w.y < front_y:
            picked.add(i)
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.verts.ensure_lookup_table()
    verts = [bm.verts[i] for i in picked]
    rounds = 60 if sex == "male" else 10
    for _ in range(rounds):
        bmesh.ops.smooth_vert(bm, verts=verts, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
    log("relaxed chest", obj.name, "verts", len(picked), "hem", round(z_hem, 2), "collar", round(z_collar, 2))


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

    # Bake the phenotype into the mesh, add the face shape keys, then apply masks (helpers +
    # skin hidden under clothes).
    TargetService.bake_targets(basemesh)
    keep_skin_near_openings(basemesh, rig)
    add_face_units(basemesh)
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
            subdivide(obj)
            inflate(obj, 0.006)  # Catmull-Clark pulls the cloth in; push it back out past the skin
            relax_chest(obj, c["sex"])
            copy_body_weights(obj, basemesh)
        elif kind == "Clothes" and "shoes" in name:
            trim_socks(obj)
        elif kind == "Hair" and c.get("hair_tint"):
            tint_hair(obj, c["hair_tint"])
        elif kind == "Eyes":
            set_eye_color(obj, c["eyes"])
            add_eye_bones(rig, obj)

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
