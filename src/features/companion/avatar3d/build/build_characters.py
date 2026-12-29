"""Build Joya/Joy real-3D busts in Blender + MPFB2 (CC0 assets).

Usage: blender -b --factory-startup --python build.py -- joya|joy|both
Output: out/<id>.glb + out/<id>.blend, prints PROVENANCE json lines.
Original fictional Bengali adults; parametric sliders recorded below.
"""
import bpy
import json
import math
import os
import sys

ROOT = os.path.dirname(os.path.abspath(__file__))
ASSETS = os.path.join(ROOT, "assets")
TEX = os.path.join(ROOT, "textures-out")
OUT = os.path.join(ROOT, "out")
os.makedirs(OUT, exist_ok=True)

bpy.ops.preferences.addon_enable(module="bl_ext.user_default.mpfb")
from bl_ext.user_default.mpfb.services.humanservice import HumanService
from bl_ext.user_default.mpfb.services.targetservice import TargetService
from bl_ext.user_default.mpfb.services.faceservice import FaceService

# Face morphs kept for runtime (visemes + expressions + blink/gaze).
KEEP_MORPHS = [
    "viseme_aa", "viseme_CH", "viseme_E", "viseme_I", "viseme_O",
    "viseme_PP", "viseme_U",
    "eyeBlinkLeft", "eyeBlinkRight", "eyeSquintLeft", "eyeSquintRight",
    "browInnerUp", "browDownLeft", "browDownRight", "jawOpen",
    "mouthSmileLeft", "mouthSmileRight", "mouthFrownLeft",
    "mouthFrownRight", "mouthPucker", "mouthStretchLeft",
    "mouthStretchRight", "cheekSquintLeft", "cheekSquintRight",
]

CHARACTERS = {
    "joya": {
        "macro": {"gender": 0.0, "age": 0.46, "muscle": 0.40, "weight": 0.47,
                  "proportions": 0.55, "height": 0.44, "cupsize": 0.45,
                  "firmness": 0.55,
                  "race": {"asian": 0.62, "caucasian": 0.18, "african": 0.20}},
        "details": {
            "head-oval": 0.45, "head-fat-decr": 0.15,
            "l-cheek-volume-incr": 0.25, "r-cheek-volume-incr": 0.25,
            "chin-width-decr": 0.15, "chin-prominent-decr": 0.10,
            "nose-scale-horiz-incr": 0.15, "nose-flaring-incr": 0.10,
            "mouth-scale-horiz-incr": 0.05,
            "mouth-lowerlip-height-incr": 0.20,
            "mouth-upperlip-height-incr": 0.20,
            "l-eye-scale-incr": 0.15, "r-eye-scale-incr": 0.15,
            "eyebrows-trans-up": 0.10,
        },
        "skin_mhmat": "skins/cutoff3d_indian_female_enhanced/cutoff3d_indian_female_enhanced.mhmat",
        "skin_tex": "joya-skin.jpg",
        "hair": "hair/long01/long01.mhclo", "hair_tex": "joya-hair.png",
        "brows": "eyebrows/eyebrow002/eyebrow002.mhclo",
        "lashes": "eyelashes/eyelashes02/eyelashes02.mhclo",
        "clothes": [("clothes/toigo_shift_dress/toigo_shift_dress.mhclo", "joya-kurti.jpg", "Kurti")],
        "sleeves": True,
    },
    "joy": {
        "macro": {"gender": 1.0, "age": 0.46, "muscle": 0.52, "weight": 0.48,
                  "proportions": 0.52, "height": 0.52, "cupsize": 0.5,
                  "firmness": 0.5,
                  "race": {"asian": 0.62, "caucasian": 0.18, "african": 0.20}},
        "details": {
            "head-oval": 0.30, "head-fat-decr": 0.10,
            "l-cheek-volume-incr": 0.15, "r-cheek-volume-incr": 0.15,
            "chin-width-incr": 0.10, "chin-prominent-incr": 0.10,
            "nose-scale-horiz-incr": 0.15, "nose-flaring-incr": 0.10,
            "mouth-scale-horiz-incr": 0.05,
            "mouth-lowerlip-height-incr": 0.12,
            "mouth-upperlip-height-incr": 0.12,
            "l-eye-scale-incr": 0.08, "r-eye-scale-incr": 0.08,
            "eyebrows-trans-down": 0.05,
        },
        "skin_mhmat": "skins/young_asian_male/young_asian_male.mhmat",
        "skin_tex": "joy-skin.jpg",
        "hair": "hair/short02/short02.mhclo", "hair_tex": "joy-hair.png",
        "brows": "eyebrows/eyebrow003/eyebrow003.mhclo",
        "lashes": "eyelashes/eyelashes01/eyelashes01.mhclo",
        "clothes": [("clothes/namuhekam_male_polo_shirt/namuhekam_male_polo_shirt.mhclo", "joy-polo.jpg", "Polo")],
        "sleeves": False,
    },
}


def log(*args):
    print("BUILD", *args, flush=True)


def find_target(name):
    import glob
    hits = glob.glob(os.path.join(
        ROOT, "mpfb-src/mpfb/data/targets/**", name + ".target.gz"), recursive=True)
    return hits[0] if hits else None


def simple_material(name, tex_path=None, color=(1, 1, 1, 1), roughness=0.65,
                    alpha_test=False, double_sided=False):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = color
    bsdf.inputs["Roughness"].default_value = roughness
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.35
    if tex_path and os.path.exists(tex_path):
        tex = mat.node_tree.nodes.new("ShaderNodeTexImage")
        tex.image = bpy.data.images.load(tex_path)
        mat.node_tree.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
        if alpha_test:
            mat.node_tree.links.new(tex.outputs["Alpha"], bsdf.inputs["Alpha"])
            mat.surface_render_method = 'DITHERED' if hasattr(mat, "surface_render_method") else mat.blend_method
            try:
                mat.blend_method = 'CLIP'
                mat.alpha_threshold = 0.35
            except Exception:
                pass
    if double_sided:
        try:
            mat.use_backface_culling = False
        except Exception:
            pass
    return mat


def set_material(obj, mat):
    obj.data.materials.clear()
    obj.data.materials.append(mat)


def bake_shapekeys(obj, keep):
    """Bake all shape keys not in `keep` (at their values) into Basis and
    shift kept keys by the same delta, then remove baked keys."""
    if not obj.data.shape_keys:
        return
    blocks = obj.data.shape_keys.key_blocks
    basis = blocks[0]
    n = len(basis.data)
    delta = [[0.0, 0.0, 0.0] for _ in range(n)]
    baked = []
    for kb in list(blocks)[1:]:
        if kb.name in keep:
            continue
        if abs(kb.value) > 1e-6:
            v = kb.value
            for i in range(n):
                b = basis.data[i].co
                k = kb.data[i].co
                delta[i][0] += v * (k.x - b.x)
                delta[i][1] += v * (k.y - b.y)
                delta[i][2] += v * (k.z - b.z)
        baked.append(kb.name)
    for kb in blocks:
        if kb.name == basis.name or kb.name in keep:
            for i in range(n):
                co = kb.data[i].co
                kb.data[i].co = (co.x + delta[i][0], co.y + delta[i][1], co.z + delta[i][2])
    # also move the mesh vertices themselves (basis)
    for i, vert in enumerate(obj.data.vertices):
        vert.co = basis.data[i].co
    for name in baked:
        kb = obj.data.shape_keys.key_blocks.get(name)
        if kb:
            obj.shape_key_remove(kb)
    for kb in obj.data.shape_keys.key_blocks:
        kb.value = 0.0
    log(obj.name, "baked", len(baked), "kept", [k.name for k in obj.data.shape_keys.key_blocks])


def crop_below(obj, z_min):
    """Delete faces whose all verts are below z_min (bust crop)."""
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    # shape keys: bmesh preserves them if we operate on bm with layers
    faces = [f for f in bm.faces if all(v.co.z < z_min for v in f.verts)]
    bmesh.ops.delete(bm, geom=faces, context='FACES_ONLY')
    loose = [v for v in bm.verts if not v.link_faces]
    bmesh.ops.delete(bm, geom=loose, context='VERTS')
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()


def make_sleeve(name, shoulder, elbow, wrist, mat):
    """Tapered 3/4 sleeve tube along the posed arm, cloth-fold radius noise."""
    import mathutils
    pts = []
    # sample shoulder->elbow->mid-forearm
    end = wrist
    path = [shoulder, shoulder.lerp(elbow, 0.5), elbow, elbow.lerp(end, 0.5), end]
    radii = [0.064, 0.060, 0.054, 0.050, 0.048]
    sides = 20
    verts, faces, uvs = [], [], []
    for pi, (p, r) in enumerate(zip(path, radii)):
        tangent = (path[min(pi + 1, len(path) - 1)] - path[max(pi - 1, 0)]).normalized()
        up = mathutils.Vector((0, 0, 1))
        if abs(tangent.dot(up)) > 0.9:
            up = mathutils.Vector((0, 1, 0))
        n1 = tangent.cross(up).normalized()
        n2 = tangent.cross(n1).normalized()
        for si in range(sides):
            a = 2 * math.pi * si / sides
            fold = 1.0 + 0.06 * math.sin(a * 5 + pi * 1.7) + 0.03 * math.sin(a * 9 - pi)
            off = (n1 * math.cos(a) + n2 * math.sin(a)) * r * fold
            # flatten slightly against the torso
            verts.append(tuple(p + off))
            uvs.append((si / sides, pi / (len(path) - 1)))
    for pi in range(len(path) - 1):
        for si in range(sides):
            a = pi * sides + si
            b = pi * sides + (si + 1) % sides
            c = (pi + 1) * sides + (si + 1) % sides
            d = (pi + 1) * sides + si
            faces.append((a, b, c, d))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    uv = mesh.uv_layers.new(name="UVMap")
    for loop in mesh.loops:
        uv.data[loop.index].uv = uvs[loop.vertex_index]
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    for poly in mesh.polygons:
        poly.use_smooth = True
    set_material(obj, mat)
    # solidify for a hem edge
    mod = obj.modifiers.new("Solidify", 'SOLIDIFY')
    mod.thickness = 0.004
    return obj


def build(cid):
    cfg = CHARACTERS[cid]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.preferences.addon_enable(module="bl_ext.user_default.mpfb")

    human = HumanService.create_human(macro_detail_dict=cfg["macro"], scale=0.1)
    human.name = cid.capitalize() + "Body"
    for name, weight in cfg["details"].items():
        path = find_target(name)
        if path:
            TargetService.load_target(human, path, weight=weight, name="detail-" + name)
        else:
            log("detail target missing", name)
    human.use_shape_key_edit_mode = True
    log(cid, "human verts", len(human.data.vertices), "dims", tuple(round(d, 3) for d in human.dimensions))

    rig = HumanService.add_builtin_rig(human, "default", import_weights=True)
    log(cid, "rig", rig.name if rig else None,
        [b.name for b in rig.data.bones][:40] if rig else [])

    # skin (material replaced later with retoned texture; mhmat for provenance)
    HumanService.set_character_skin(
        os.path.join(ASSETS, cfg["skin_mhmat"]), human, skin_type="MAKESKIN",
        material_instances=False)

    parts = {}
    def add(rel, asset_type, key):
        path = os.path.join(ASSETS, rel)
        obj = HumanService.add_mhclo_asset(
            path, human, asset_type=asset_type, subdiv_levels=0,
            material_type="MAKESKIN")
        parts[key] = obj
        log(cid, "added", key, obj.name, len(obj.data.vertices))
        return obj

    add("eyes/high-poly/high-poly.mhclo", "eyes", "eyes")
    add(cfg["brows"], "eyebrows", "brows")
    add(cfg["lashes"], "eyelashes", "lashes")
    add("teeth/teeth_base/teeth_base.mhclo", "teeth", "teeth")
    add("tongue/tongue01/tongue01.mhclo", "tongue", "tongue")
    add(cfg["hair"], "hair", "hair")
    for rel, tex, label in cfg["clothes"]:
        add(rel, "Clothes", label)

    # face morphs: visemes02 + faceunits01 targets by file
    for folder in ["targets/visemes", "targets/faceunits"]:
        d = os.path.join(ASSETS, folder)
        for fn in sorted(os.listdir(d)):
            if fn.endswith(".target"):
                name = fn[:-len(".target")]
                if name in KEEP_MORPHS:
                    TargetService.load_target(
                        human, os.path.join(d, fn), weight=0.0, name=name)
    log(cid, "morphs", [k.name for k in human.data.shape_keys.key_blocks
                         if k.name in KEEP_MORPHS])
    try:
        FaceService.interpolate_targets(human)
        log(cid, "interpolated morphs to children")
    except Exception as e:
        log(cid, "interpolate failed", repr(e))

    # ---- pose arms down (relaxed, slightly away from torso) ----
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='POSE')
    bones = rig.pose.bones
    def bone_world(name):
        pb = bones.get(name)
        return rig.matrix_world @ pb.head if pb else None
    def rotate_bone(name, axis, degrees):
        pb = bones.get(name)
        if not pb:
            log("bone missing", name); return
        pb.rotation_mode = 'XYZ'
        e = list(pb.rotation_euler); e[axis] += math.radians(degrees)
        pb.rotation_euler = e
    arm_joints = {}
    # Rest pose is A-pose; upperarm local Z swings the arm down to the
    # side (probed: axis2 -26deg -> elbow x .21, wrist x .26 z .82).
    for side, sign in [("L", -1), ("R", 1)]:
        rotate_bone(f"upperarm01.{side}", 2, sign * 26)
        rotate_bone(f"upperarm02.{side}", 2, sign * 6)
        rotate_bone(f"lowerarm01.{side}", 0, -sign * 8)
        bpy.context.view_layer.update()
        log(cid, "arm pose", side,
            "elbow", tuple(round(v,3) for v in bone_world(f"lowerarm01.{side}")),
            "wrist", tuple(round(v,3) for v in bone_world(f"wrist.{side}")))
    for n in ["upperarm01.L","lowerarm01.L","wrist.L","upperarm01.R","lowerarm01.R","wrist.R","head","neck01"]:
        p = bone_world(n)
        arm_joints[n] = p.copy() if p else None
        log(cid, "bone", n, tuple(round(v, 3) for v in p) if p else None)

    # ---- apply pose to every mesh, drop rig ----
    # Armature modifier cannot apply over shape keys; apply as shape key
    # (value 1) and let bake_shapekeys fold it into Basis. Mask/helper
    # geometry is deleted by vertex group instead.
    bpy.ops.object.mode_set(mode='OBJECT')
    meshes = [o for o in bpy.data.objects if o.type == 'MESH']
    for obj in meshes:
        bpy.ops.object.select_all(action='DESELECT')
        bpy.context.view_layer.objects.active = obj
        obj.select_set(True)
        for mod in list(obj.modifiers):
            if mod.type == 'ARMATURE':
                if obj.data.shape_keys:
                    bpy.ops.object.modifier_apply_as_shapekey(
                        keep_modifier=False, modifier=mod.name)
                    kb = obj.data.shape_keys.key_blocks[-1]
                    kb.name = "pose-bake"
                    kb.value = 1.0
                else:
                    bpy.ops.object.modifier_apply(modifier=mod.name)
            elif mod.type in ('MASK', 'SUBSURF'):
                obj.modifiers.remove(mod)
        obj.parent = None
        # clear parent transform baked into vertices already; reset loc
        obj.location = (0, 0, 0); obj.rotation_euler = (0, 0, 0); obj.scale = (1, 1, 1)
    bpy.data.objects.remove(rig, do_unlink=True)

    # delete helper geometry (verts outside the 'body' group) on basemesh
    def delete_helpers(obj):
        gi = obj.vertex_groups.get("body")
        if not gi:
            return
        import bmesh
        keep = set()
        for v in obj.data.vertices:
            for g in v.groups:
                if g.group == gi.index and g.weight > 0.5:
                    keep.add(v.index)
        bm = bmesh.new(); bm.from_mesh(obj.data)
        bm.verts.ensure_lookup_table()
        doomed = [v for v in bm.verts if v.index not in keep]
        bmesh.ops.delete(bm, geom=doomed, context='VERTS')
        bm.to_mesh(obj.data); bm.free(); obj.data.update()
        log(cid, "helpers deleted", obj.name, len(obj.data.vertices))
    delete_helpers(human)

    # bake macro/detail/pose shape keys, keep face morphs
    for obj in meshes:
        bake_shapekeys(obj, set(KEEP_MORPHS))

    # ---- materials (retoned textures, simple PBR for glTF) ----
    skin_mat = simple_material(cid + "-skin", os.path.join(TEX, cfg["skin_tex"]),
                               roughness=0.58)
    skin_mat.name = cid + "-skin"
    set_material(human, skin_mat)
    hair_mat = simple_material(cid + "-hair", os.path.join(TEX, cfg["hair_tex"]),
                               roughness=0.72, alpha_test=True, double_sided=True)
    set_material(parts["hair"], hair_mat)
    eye_mat = simple_material(cid + "-eyes", os.path.join(TEX, "eyes-brown.jpg"),
                              roughness=0.18)
    set_material(parts["eyes"], eye_mat)
    dark = simple_material(cid + "-brows-lashes", None, color=(0.055, 0.045, 0.04, 1),
                           roughness=0.8, double_sided=True)
    set_material(parts["brows"], dark)
    set_material(parts["lashes"], dark)
    teeth_mat = simple_material(cid + "-teeth",
                                os.path.join(TEX, "teeth.jpg"),
                                roughness=0.35)
    set_material(parts["teeth"], teeth_mat)
    tongue_mat = simple_material(cid + "-tongue",
                                 os.path.join(TEX, "tongue.jpg"),
                                 roughness=0.45)
    set_material(parts["tongue"], tongue_mat)
    for rel, tex, label in cfg["clothes"]:
        cloth_mat = simple_material(cid + "-" + label.lower(),
                                    os.path.join(TEX, tex), roughness=0.82,
                                    double_sided=True)
        set_material(parts[label], cloth_mat)

    # ---- bust crop + decimation + head/torso split ----
    zs = [v.co.z for v in human.data.vertices]
    z_top, z_bot = max(zs), min(zs)
    height = z_top - z_bot
    crop_z = z_bot + height * 0.46
    log(cid, "height", round(height, 3), "crop_z", round(crop_z, 3))
    for obj in [o for o in bpy.data.objects if o.type == 'MESH']:
        crop_below(obj, crop_z)
        log(cid, "cropped", obj.name, len(obj.data.vertices))
    # decimate non-morph meshes (clothes/teeth/hair) for size
    decimate = {parts["teeth"].name: 0.35, parts["hair"].name: 0.8}
    for rel, tex, label in cfg["clothes"]:
        decimate[parts[label].name] = 0.8
    for obj in [o for o in bpy.data.objects if o.type == 'MESH']:
        ratio = decimate.get(obj.name)
        if ratio and not obj.data.shape_keys:
            bpy.ops.object.select_all(action='DESELECT')
            bpy.context.view_layer.objects.active = obj
            obj.select_set(True)
            mod = obj.modifiers.new("Decimate", 'DECIMATE')
            mod.ratio = ratio
            bpy.ops.object.modifier_apply(modifier=mod.name)
            log(cid, "decimated", obj.name, len(obj.data.vertices))
    # split body at neck: head keeps morphs, torso ships without them
    neck_z = (arm_joints.get("neck01").z + 0.03) if arm_joints.get("neck01") else z_top - 0.28
    log(cid, "neck split z", round(neck_z, 3))
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active = human
    human.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='DESELECT')
    bpy.ops.object.mode_set(mode='OBJECT')
    for poly in human.data.polygons:
        poly.select = poly.center.z < neck_z
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.separate(type='SELECTED')
    bpy.ops.object.mode_set(mode='OBJECT')
    torso = None
    known = {id(o) for o in parts.values()} | {id(human)}
    for obj in bpy.data.objects:
        if obj.type == 'MESH' and id(obj) not in known and not obj.name.startswith(cid + "-sleeve"):
            torso = obj
    if torso:
        torso.name = cid + "-torso"
        # torso: remove all shape keys (morphs live on the head mesh)
        if torso.data.shape_keys:
            for kb in list(torso.data.shape_keys.key_blocks)[1:]:
                torso.shape_key_remove(kb)
            torso.shape_key_remove(torso.data.shape_keys.key_blocks[0])
        log(cid, "split head", len(human.data.vertices), "torso", len(torso.data.vertices))
    human.name = cid + "-head"

    # ---- sleeves fitted to the posed arm mesh (kurti 3/4, polo short) ----
    def arm_path(side_sign, z_top, z_bot, steps=5):
        pts = []
        for i in range(steps):
            z = z_top + (z_bot - z_top) * i / (steps - 1)
            band = [v.co for v in torso.data.vertices
                    if abs(v.co.z - z) < 0.035 and v.co.x * side_sign > 0.12]
            if len(band) < 8:
                continue
            import mathutils as _mu
            c = _mu.Vector((0, 0, 0))
            for p in band:
                c += p
            c /= len(band)
            c.z = z
            pts.append(c)
        return pts
    if torso:
        sleeve_tex = "joya-kurti.jpg" if cid == "joya" else "joy-polo.jpg"
        sleeve_mat = simple_material(cid + "-sleeve", os.path.join(TEX, sleeve_tex),
                                     roughness=0.85, double_sided=True)
        sh_z = arm_joints["upperarm01.L"].z
        el_z = arm_joints["lowerarm01.L"].z
        wr_z = arm_joints["wrist.L"].z
        z_bot = el_z + (wr_z - el_z) * (0.45 if cid == "joya" else 0.05)
        for side, sign in [("L", 1), ("R", -1)]:
            pts = arm_path(sign, sh_z + 0.055, z_bot)
            import mathutils as _mu2
            pts = [p + _mu2.Vector((sign * 0.008, -0.012, 0)) for p in pts]
            log(cid, "arm path", side, [tuple(round(v, 3) for v in p) for p in pts])
            if cid == "joy" and len(pts) >= 3:
                # make_sleeve expects shoulder/elbow/wrist; pass path ends
                make_sleeve(f"{cid}-sleeve-{side}", pts[0], pts[len(pts) // 2], pts[-1],
                            sleeve_mat)
    # raise kurti neckline (shift dress scoop is too low for a kurti)
    if cid == "joya":
        dress = parts["Kurti"]
        for v in dress.data.vertices:
            if v.co.z > 1.14:
                v.co.z += (v.co.z - 1.14) * 0.3
                v.co.x *= 0.98
        dress.data.update()

    # delete cornea cap faces (UV island at the texture's white dot);
    # opaque, they cover the iris with a white shell
    def delete_cornea(obj):
        import bmesh
        uv_layer = obj.data.uv_layers.active
        bm = bmesh.new(); bm.from_mesh(obj.data)
        uv_bm = bm.loops.layers.uv.active
        doomed = []
        for f in bm.faces:
            us = [l[uv_bm].uv.x for l in f.loops]
            vs = [l[uv_bm].uv.y for l in f.loops]
            if min(us) > 0.84 and max(vs) < 0.16:
                doomed.append(f)
        bmesh.ops.delete(bm, geom=doomed, context='FACES_ONLY')
        loose = [v for v in bm.verts if not v.link_faces]
        bmesh.ops.delete(bm, geom=loose, context='VERTS')
        bm.to_mesh(obj.data); bm.free(); obj.data.update()
        log(cid, "cornea faces deleted", len(doomed), "verts", len(obj.data.vertices))
    delete_cornea(parts["eyes"])

    # rename eyes for gaze rotation in the WebGL engine
    parts["eyes"].name = cid + "-eyes"

    for obj in bpy.data.objects:
        obj.select_set(obj.type == 'MESH')
    bpy.context.view_layer.objects.active = human
    blend_path = os.path.join(OUT, cid + ".blend")
    bpy.ops.wm.save_as_mainfile(filepath=blend_path)
    glb_path = os.path.join(OUT, cid + ".glb")
    bpy.ops.export_scene.gltf(
        filepath=glb_path, export_format='GLB', use_selection=True,
        export_apply=True, export_yup=True,
        export_morph=True, export_morph_normal=False,
        export_image_format='AUTO', export_jpeg_quality=85,
    )
    # hair alpha: BLEND sorting looks glassy; force MASK alpha-test
    import struct as _struct
    _data = open(glb_path, "rb").read()
    _jlen = _struct.unpack("<I", _data[12:16])[0]
    _gltf = json.loads(_data[20:20 + _jlen])
    for _mat in _gltf.get("materials", []):
        if "hair" in _mat.get("name", ""):
            _mat["alphaMode"] = "MASK"
            _mat["alphaCutoff"] = 0.32
    _gltf.setdefault("extras", {})["companionFrame"] = {
        "height": 0.6,
    }
    _gltf["extras"]["provenance"] = (
        "Original fictional character; CC0 MakeHuman/MPFB assets; "
        "see docs/companion-3d-avatar.md")
    _json = json.dumps(_gltf, separators=(",", ":")).encode()
    _json += b" " * ((4 - len(_json) % 4) % 4)
    _rest = _data[20 + _jlen:]
    _total = 12 + 8 + len(_json) + len(_rest)
    with open(glb_path, "wb") as _f:
        _f.write(_struct.pack("<III", 0x46546C67, 2, _total))
        _f.write(_struct.pack("<II", len(_json), 0x4E4F534A))
        _f.write(_json)
        _f.write(_rest)
    size = os.path.getsize(glb_path)
    log(cid, "GLB", glb_path, size)
    print("PROVENANCE", json.dumps({
        "id": cid, "macro": cfg["macro"], "details": cfg["details"],
        "skin": cfg["skin_mhmat"], "hair": cfg["hair"],
        "clothes": [c[0] for c in cfg["clothes"]],
        "morphs": KEEP_MORPHS, "glb_bytes": size,
        "height_m": round(height, 3),
    }))


if __name__ == "__main__":
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else ["both"]
    ids = ["joya", "joy"] if argv[0] == "both" else [argv[0]]
    for cid in ids:
        build(cid)
