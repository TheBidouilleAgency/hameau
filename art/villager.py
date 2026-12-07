"""
Hameau, pack "cosy" : le villageois.

Lancé dans Blender (5.1+) :  p = "<repo>/art/villager.py"; exec(compile(open(p).read(), p, "exec"), {"__file__": p})
(ou avec la variable d'environnement HAMEAU_REPO)

1. importe le squelette et les 7 animations du mannequin d'origine (web/public/office/mannequin.glb) ;
2. raccourcit jambes et bras (proportions chibi) sans toucher aux orientations des os : les
   rotations des animations restent valables. Seul le bassin est animé en translation : on réduit
   sa descente dans les clips « Sitting » pour que le villageois s'asseye à la même hauteur ;
3. construit le corps en segments arrondis, chacun lié à un seul os (aucun weight painting) ;
4. exporte web/public/office/packs/cosy/villager.glb (si EXPORT est vrai).

Contrat avec engine.ts : matériau M_Main teinté par agent, M_Joints teinté « joints »,
les autres gardent leur couleur ; os « Head » ; clips aux mêmes noms.
"""

import os
import bpy
import bmesh
import math
from mathutils import Vector, Matrix, Quaternion

# the repository: from HAMEAU_REPO, else from this script's place (art/ is at its root)
REPO = os.environ.get("HAMEAU_REPO") or os.path.dirname(os.path.dirname(os.path.abspath(globals()["__file__"])))
SRC = f"{REPO}/web/public/office/mannequin.glb"
OUT = f"{REPO}/web/public/office/packs/cosy/villager.glb"
EXPORT = globals().get("EXPORT", False)

D_LEGS = 0.22  # jambes plus courtes de D_LEGS mètres
ARM = 0.78  # facteur de longueur des bras
SEAT_DROP = 0.434  # descente du bassin dans les clips assis (mannequin d'origine)
SIT_RAISE = 0.075  # assis : remonte le bassin (m, monde) pour poser les fesses sur l'assise (chaise à 0.39 m)
SIT_FORWARD = 0.29  # assis : avance le bassin (m, monde) vers le bord de la chaise
HEAD_R = 0.27
HEAD_LIFT = 13  # degrés : relève la tête, baissée dans les clips d'origine
CLIPS = {"Idle_Loop", "Idle_Talking_Loop", "Walk_Loop", "Sitting_Enter", "Sitting_Exit", "Sitting_Idle_Loop", "Sitting_Talking_Loop"}


def srgb(h):
    h = h.lstrip("#")
    c = [int(h[i : i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(((x + 0.055) / 1.055) ** 2.4 if x > 0.04045 else x / 12.92 for x in c)


def material(name, hexcolor, rough=0.7):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*srgb(hexcolor), 1)
    bsdf.inputs["Roughness"].default_value = rough
    m.diffuse_color = (*srgb(hexcolor), 1)
    return m


# --- 1. scène propre + import ---------------------------------------------------------------
old = bpy.data.scenes.get("Villager")
if old:
    for o in list(old.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    bpy.data.scenes.remove(old)
for a in list(bpy.data.actions):
    if a.name.split(".")[0] in CLIPS:
        bpy.data.actions.remove(a)
sc = bpy.data.scenes.new("Villager")
sc.render.fps = 24
bpy.context.window.scene = sc
before = set(bpy.data.objects)
before_actions = set(bpy.data.actions)
bpy.ops.import_scene.gltf(filepath=SRC)
new = [o for o in bpy.data.objects if o not in before]
arm = next(o for o in new if o.type == "ARMATURE")
arm.name = "Villager_Rig"
for o in new:
    if o is not arm:
        bpy.data.objects.remove(o, do_unlink=True)
actions = [a for a in bpy.data.actions if a not in before_actions]
for a in actions:
    a.name = a.name.split(".")[0]
    a.use_fake_user = True

# --- 2. proportions chibi -------------------------------------------------------------------
bpy.context.view_layer.objects.active = arm
arm.select_set(True)
bpy.ops.object.mode_set(mode="EDIT")
eb = arm.data.edit_bones
orig = {b.name: (b.head.copy(), b.tail.copy()) for b in eb}
for b in eb:
    b.use_connect = False


def desc(name):
    out = []
    for b in eb:
        p = b
        while p:
            if p.name == name:
                out.append(b.name)
                break
            p = p.parent
    return out


down = Vector((0, 0, D_LEGS))
legs = set(desc("thigh_l") + desc("thigh_r"))
for n in desc("pelvis"):
    if n not in legs:
        eb[n].head, eb[n].tail = orig[n][0] - down, orig[n][1] - down
for s in "lr":
    th, tt = orig[f"thigh_{s}"]
    ch, ct = orig[f"calf_{s}"]
    total = (tt - th).length + (ct - ch).length
    k = (total - D_LEGS) / total
    eb[f"thigh_{s}"].head = th - down
    eb[f"thigh_{s}"].tail = th - down + (tt - th) * k
    knee = eb[f"thigh_{s}"].tail.copy()
    eb[f"calf_{s}"].head, eb[f"calf_{s}"].tail = knee, knee + (ct - ch) * k
    shift = eb[f"calf_{s}"].tail - ct
    for n in desc(f"foot_{s}"):
        eb[n].head, eb[n].tail = orig[n][0] + shift, orig[n][1] + shift
for s in "lr":
    up = eb[f"upperarm_{s}"]
    lo = eb[f"lowerarm_{s}"]
    uh, ut = up.head.copy(), up.tail.copy()
    lh, lt = lo.head.copy(), lo.tail.copy()
    up.tail = uh + (ut - uh) * ARM
    lo.head, lo.tail = up.tail.copy(), up.tail + (lt - lh) * ARM
    shift = lo.tail - lt
    for n in desc(f"hand_{s}"):
        eb[n].head, eb[n].tail = eb[n].head + shift, eb[n].tail + shift
bpy.ops.object.mode_set(mode="OBJECT")

# Assis : le bassin descend moins (jambes plus courtes), se pose sur l'assise (SIT_RAISE) et
# avance vers le bord de la chaise (SIT_FORWARD) pour que les mollets tombent devant l'assise et
# que le buste, plus épais, ne traverse pas le dossier. Chaque correction est pondérée par
# l'avancement de la descente, donc les transitions Enter/Exit restent fluides.
# Les axes locaux du bassin sont inclinés : on convertit la correction voulue (repère monde,
# l'avant est -Y) dans le repère de l'os.
f = 1 - D_LEGS / SEAT_DROP
sit_local = arm.data.bones["pelvis"].matrix_local.to_3x3().transposed() @ Vector((0, -SIT_FORWARD, SIT_RAISE))
for a in actions:
    if not a.name.startswith("Sitting"):
        continue
    for layer in a.layers:
        for strip in layer.strips:
            for cb in strip.channelbags:
                fcs = {fc.array_index: fc for fc in cb.fcurves if fc.data_path == 'pose.bones["pelvis"].location'}
                fy, fz = fcs[1], fcs[2]
                for kp in fy.keyframe_points:
                    for p in (kp.co, kp.handle_left, kp.handle_right):
                        p[1] *= f
                fy.update()
                seated = min(kp.co[1] for kp in fy.keyframe_points)
                progress = lambda frame: max(0.0, fy.evaluate(frame) / seated)
                for kp in fz.keyframe_points:
                    dz = sit_local.z * progress(kp.co[0])
                    for p in (kp.co, kp.handle_left, kp.handle_right):
                        p[1] += dz
                fz.update()
                for kp in fy.keyframe_points:
                    dy = sit_local.y * progress(kp.co[0])
                    for p in (kp.co, kp.handle_left, kp.handle_right):
                        p[1] += dy
                fy.update()

# Les clips d'origine gardent la tête baissée de 10 à 20° ; avec la grosse tête et la caméra
# plongeante, on ne voyait plus que le crâne. On relève l'os Head de HEAD_LIFT dans tous les clips,
# dans son propre repère (rotation de pose post-multipliée).
rest = arm.data.bones["Head"].matrix_local.to_3x3()
lift = (rest.inverted() @ Quaternion((1, 0, 0), -math.radians(HEAD_LIFT)).to_matrix() @ rest).to_quaternion()
for a in actions:
    for layer in a.layers:
        for strip in layer.strips:
            for cb in strip.channelbags:
                fcs = {fc.array_index: fc for fc in cb.fcurves if fc.data_path == 'pose.bones["Head"].rotation_quaternion'}
                if len(fcs) != 4:
                    continue
                for i in range(len(fcs[0].keyframe_points)):
                    q = Quaternion([fcs[c].keyframe_points[i].co[1] for c in range(4)]) @ lift
                    for c in range(4):
                        kp = fcs[c].keyframe_points[i]
                        delta = q[c] - kp.co[1]
                        kp.co[1] += delta
                        kp.handle_left[1] += delta
                        kp.handle_right[1] += delta
                for fc in fcs.values():
                    fc.update()

# Debout, les clips d'origine sont en garde (genoux fléchis, pieds écartés de 43 cm, buste penché,
# bras écartés) : avec des jambes courtes, ça fait posture de combat. Pour chaque os, on calcule
# à une image de référence la rotation qui l'amène vers une direction calme, et on l'applique à
# toutes ses clés (dans le repère posé de l'os). Ensuite on recale le bassin pour garder les pieds
# au sol. Les directions sont en repère monde (avant = -Y, gauche du perso = +X).
CALM = {
    "Idle_Loop": [
        ("spine_01", "spine_03", (0, -0.06, 1)),
        ("thigh_l", "thigh_l", (0.04, -0.06, -1)), ("thigh_r", "thigh_r", (-0.04, -0.06, -1)),
        ("calf_l", "calf_l", (0.03, 0.02, -1)), ("calf_r", "calf_r", (-0.03, 0.02, -1)),
        ("upperarm_l", "upperarm_l", (0.16, 0.02, -1)), ("upperarm_r", "upperarm_r", (-0.16, 0.02, -1)),
        ("lowerarm_l", "lowerarm_l", (0.06, -0.12, -1)), ("lowerarm_r", "lowerarm_r", (-0.06, -0.12, -1)),
        ("Head", "Head", (0, -0.03, 1)),  # le buste redressé, la tête revient à l'horizontale
    ],
    # en parlant : mêmes jambes et buste, les bras gardent leurs gestes
    "Idle_Talking_Loop": [
        ("spine_01", "spine_03", (0, -0.06, 1)),
        ("thigh_l", "thigh_l", (0.04, -0.06, -1)), ("thigh_r", "thigh_r", (-0.04, -0.06, -1)),
        ("calf_l", "calf_l", (0.03, 0.02, -1)), ("calf_r", "calf_r", (-0.03, 0.02, -1)),
        ("Head", "Head", (0, -0.03, 1)),
    ],
}
KEEP_WORLD = ["foot_l", "foot_r"]  # les pieds gardent leur orientation (à plat)


def channel(a, bone, prop):
    for layer in a.layers:
        for strip in layer.strips:
            for cb in strip.channelbags:
                fcs = {fc.array_index: fc for fc in cb.fcurves if fc.data_path == f'pose.bones["{bone}"].{prop}'}
                if fcs:
                    return fcs
    return {}


def post_rotate(a, bone, q_off):
    fcs = channel(a, bone, "rotation_quaternion")
    for i in range(len(fcs[0].keyframe_points)):
        q = Quaternion([fcs[c].keyframe_points[i].co[1] for c in range(4)]) @ q_off
        for c in range(4):
            kp = fcs[c].keyframe_points[i]
            delta = q[c] - kp.co[1]
            kp.co[1] += delta
            kp.handle_left[1] += delta
            kp.handle_right[1] += delta
    for fc in fcs.values():
        fc.update()


def world_rot(bone):
    return (arm.matrix_world @ arm.pose.bones[bone].matrix).to_quaternion()


def bone_dir(bone):
    pb = arm.pose.bones[bone]
    return ((arm.matrix_world @ pb.tail) - (arm.matrix_world @ pb.head)).normalized()


def foot_z():
    return min((arm.matrix_world @ arm.pose.bones[f"ball_{s}"].head).z for s in "lr")


REF_FRAME = 12
for clip, steps in CALM.items():
    a = bpy.data.actions[clip]
    if arm.animation_data is None:
        arm.animation_data_create()
    arm.animation_data.action = a
    sc.frame_set(REF_FRAME)
    bpy.context.view_layer.update()
    z0 = foot_z()
    feet0 = {b: world_rot(b) for b in KEEP_WORLD}
    for bone, probe, target in steps:
        sc.frame_set(REF_FRAME)
        bpy.context.view_layer.update()
        delta = bone_dir(probe).rotation_difference(Vector(target).normalized())
        w = world_rot(bone)
        post_rotate(a, bone, w.inverted() @ delta @ w)
    for b in KEEP_WORLD:
        sc.frame_set(REF_FRAME)
        bpy.context.view_layer.update()
        w = world_rot(b)
        post_rotate(a, b, w.inverted() @ feet0[b])  # monde : w @ q = orientation d'avant
    # pieds au sol : décale le bassin de la différence de hauteur
    sc.frame_set(REF_FRAME)
    bpy.context.view_layer.update()
    dz = z0 - foot_z()
    shift = arm.data.bones["pelvis"].matrix_local.to_3x3().transposed() @ Vector((0, 0, dz))
    for idx, fc in channel(a, "pelvis", "location").items():
        for kp in fc.keyframe_points:
            for p in (kp.co, kp.handle_left, kp.handle_right):
                p[1] += shift[idx]
        fc.update()
arm.animation_data.action = None

# --- 3. le corps ----------------------------------------------------------------------------
MAT = {
    "main": material("M_Main", "#f4a261", 0.75),  # la blouse : teinte de l'agent
    "joints": material("M_Joints", "#3a4a50", 0.85),  # le pantalon : teinte « joints »
    "skin": material("M_Skin", "#f1c9a5", 0.6),
    "blush": material("M_Blush", "#ec9a8a", 0.6),
    "hair": material("M_Hair", "#6b4a2f", 0.8),
    "eyes": material("M_Eyes", "#2a2320", 0.25),
    "leather": material("M_Leather", "#5a3d2b", 0.65),
    "brass": material("M_Brass", "#d4a24c", 0.35),
}
col = sc.collection
B = arm.data.bones
H = lambda n: B[n].head_local.copy()
T = lambda n: B[n].tail_local.copy()
parts = []


def finish(ob, bone, mat):
    ob.data.materials.append(MAT[mat])
    vg = ob.vertex_groups.new(name=bone)
    vg.add(list(range(len(ob.data.vertices))), 1.0, "REPLACE")
    for p in ob.data.polygons:
        p.use_smooth = True
    parts.append(ob)
    return ob


def mesh_obj(name, bm):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    col.objects.link(ob)
    return ob


def add_sphere(bm, r, z=0.0, seg=12, rings=8):
    s = bmesh.new()
    bmesh.ops.create_uvsphere(s, u_segments=seg, v_segments=rings, radius=r)
    bmesh.ops.translate(s, verts=s.verts, vec=(0, 0, z))
    me = bpy.data.meshes.new("tmp")
    s.to_mesh(me)
    s.free()
    bm.from_mesh(me)
    bpy.data.meshes.remove(me)


def capsule(name, bone, p0, p1, r0, r1, mat, seg=12, caps=True):
    p0, p1 = Vector(p0), Vector(p1)
    L = (p1 - p0).length
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=not caps, segments=seg, radius1=r0, radius2=r1, depth=L)
    if caps:
        add_sphere(bm, r0, -L / 2, seg)
        add_sphere(bm, r1, L / 2, seg)
    ob = mesh_obj(name, bm)
    d = (p1 - p0).normalized()
    ob.matrix_world = Matrix.Translation((p0 + p1) / 2) @ d.to_track_quat("Z", "Y").to_matrix().to_4x4()
    return finish(ob, bone, mat)


def blob(name, bone, c, r, mat, scale=(1, 1, 1), seg=16, rings=10):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rings, radius=r)
    ob = mesh_obj(name, bm)
    ob.location, ob.scale = c, scale
    return finish(ob, bone, mat)


def ring(name, bone, c, r, thick, mat, scale=(1, 1, 1)):
    bm = bmesh.new()
    me = bpy.data.meshes.new("tmp")
    bpy.ops.mesh.primitive_torus_add(major_radius=r, minor_radius=thick, major_segments=20, minor_segments=8)
    tmp = bpy.context.active_object
    bm.from_mesh(tmp.data)
    bpy.data.objects.remove(tmp, do_unlink=True)
    bpy.data.meshes.remove(me)
    ob = mesh_obj(name, bm)
    ob.location, ob.scale = c, scale
    return finish(ob, bone, mat)


pelvis = H("pelvis")
chest = H("spine_03")
neck = H("neck_01")
# blouse : buste un peu en poire, qui s'évase sur les hanches
capsule("V_trousers", "pelvis", pelvis + Vector((0, -0.03, -0.02)), pelvis + Vector((0, -0.03, 0.10)), 0.19, 0.2, "joints")
capsule("V_belly", "spine_01", H("spine_01") + Vector((0, -0.01, -0.02)), H("spine_02") + Vector((0, -0.01, 0.05)), 0.225, 0.215, "main", 16)
capsule("V_chest", "spine_03", chest + Vector((0, 0.0, -0.06)), neck + Vector((0, 0.0, -0.03)), 0.205, 0.16, "main", 16)
capsule("V_smock", "pelvis", pelvis + Vector((0, -0.03, 0.12)), pelvis + Vector((0, -0.03, -0.06)), 0.215, 0.235, "main", 16, caps=False)
ring("V_belt", "spine_01", H("spine_01") + Vector((0, -0.01, 0.0)), 0.222, 0.028, "leather", (1, 1, 1))
blob("V_buckle", "spine_01", H("spine_01") + Vector((0, -0.252, 0.0)), 0.035, "brass", (1.1, 0.45, 0.9), 10, 8)
blob("V_collar", "neck_01", neck + Vector((0, 0.0, 0.0)), 0.13, "main", (1, 1, 0.5))
# tête
hc = H("Head") + Vector((0, -0.015, 0.17))
blob("V_head", "Head", hc, HEAD_R, "skin", (1.04, 0.96, 0.95), 24, 16)
for s in (1, -1):
    blob(f"V_eye_{s}", "Head", hc + Vector((0.085 * s, -0.245, 0.005)), 0.03, "eyes", (0.9, 0.55, 1.3), 10, 8)
    blob(f"V_cheek_{s}", "Head", hc + Vector((0.15 * s, -0.205, -0.07)), 0.04, "blush", (1.1, 0.4, 0.7), 10, 8)
    blob(f"V_ear_{s}", "Head", hc + Vector((0.275 * s, 0.0, -0.01)), 0.05, "skin", (0.55, 0.9, 1.15), 10, 8)
blob("V_nose", "Head", hc + Vector((0, -0.262, -0.04)), 0.035, "skin", (1.1, 0.85, 0.85), 10, 8)
# bras
for s, k in ((1, "l"), (-1, "r")):
    capsule(f"V_upper_{k}", f"upperarm_{k}", H(f"upperarm_{k}"), T(f"upperarm_{k}"), 0.08, 0.07, "main")
    capsule(f"V_lower_{k}", f"lowerarm_{k}", H(f"lowerarm_{k}"), T(f"lowerarm_{k}"), 0.068, 0.062, "main")
    ring(f"V_cuff_{k}", f"lowerarm_{k}", T(f"lowerarm_{k}") - Vector((0.01 * s, 0, 0)), 0.062, 0.016, "joints", (1, 1, 1))
    parts[-1].rotation_euler = (0, 1.5708, 0)
    blob(f"V_hand_{k}", f"hand_{k}", H(f"hand_{k}") + Vector((0.055 * s, 0, -0.005)), 0.075, "skin", (1.05, 0.85, 0.95))
    blob(f"V_thumb_{k}", f"hand_{k}", H(f"hand_{k}") + Vector((0.04 * s, -0.05, 0.0)), 0.03, "skin")
    # jambes
    capsule(f"V_thigh_{k}", f"thigh_{k}", H(f"thigh_{k}"), T(f"thigh_{k}"), 0.1, 0.088, "joints")
    capsule(f"V_calf_{k}", f"calf_{k}", H(f"calf_{k}"), T(f"calf_{k}") + Vector((0, 0, 0.06)), 0.085, 0.09, "leather")
    blob(f"V_boot_{k}", f"foot_{k}", H(f"foot_{k}") + Vector((0, -0.06, -0.04)), 0.1, "leather", (0.95, 1.4, 0.65))

pieces = []


def group(name):
    """Joint les parties en cours en un mesh skinné nommé `name` (contrat : Villager, Hair_*, Beard_*, Hat_*, Glasses_*)."""
    global parts
    bpy.ops.object.select_all(action="DESELECT")
    for o in parts:
        o.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    ob = bpy.context.active_object
    ob.name = ob.data.name = name
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    ob.parent = arm
    ob.matrix_parent_inverse = arm.matrix_world.inverted()
    ob.modifiers.new("Armature", "ARMATURE").object = arm
    parts = []
    pieces.append(ob)
    return ob


body = group("Villager")

# --- le vestiaire : coupes, barbes, chapeaux ------------------------------------------------
# Chaque pièce est un mesh à part, entièrement lié à l'os Head. engine.ts n'affiche que celles
# de l'agent (choisies d'après son prénom). M_Hair et M_Skin sont teintés par agent.
MAT.update({
    "beret": material("M_Beret", "#7a2e3a", 0.8),
    "straw": material("M_Straw", "#e2c372", 0.85),
    "wool": material("M_Wool", "#c7553b", 0.95),
    "cream": material("M_Cream", "#f3ead3", 0.95),
})
HD = "Head"


def cap():
    blob("cap", HD, hc + Vector((0, 0.03, 0.06)), HEAD_R * 1.04, "hair", (1.04, 1.0, 0.86), 24, 16)


cap()
blob("fringe", HD, hc + Vector((0.03, -0.17, 0.14)), 0.13, "hair", (1.45, 0.7, 0.5), 14, 10)
group("Hair_short")

cap()
blob("sweep", HD, hc + Vector((-0.06, -0.16, 0.17)), 0.12, "hair", (1.6, 0.7, 0.5), 14, 10)
blob("bun", HD, hc + Vector((0, 0.13, 0.28)), 0.1, "hair", (1, 1, 0.9), 14, 10)
group("Hair_bun")

cap()
import random as _r
_rng = _r.Random(7)
for i in range(26):
    el = math.radians(_rng.uniform(-10, 80))
    az = math.radians(i * 360 / 26 + _rng.uniform(-6, 6))
    d = Vector((math.cos(el) * math.sin(az), -math.cos(el) * math.cos(az), math.sin(el)))
    if d.y < -0.35 and d.z < 0.55:  # pas sur le visage
        continue
    c = hc + Vector((0, 0.03, 0.06)) + Vector((d.x * 0.28, d.y * 0.27, d.z * 0.24))
    blob(f"curl{i}", HD, c, 0.075, "hair", (1, 1, 1), 10, 8)
group("Hair_curly")

cap()
blob("fringe", HD, hc + Vector((0.0, -0.18, 0.15)), 0.12, "hair", (1.7, 0.6, 0.5), 14, 10)
capsule("tail", HD, hc + Vector((0, 0.25, 0.1)), hc + Vector((0, 0.36, -0.2)), 0.07, 0.045, "hair")
blob("tie", HD, hc + Vector((0, 0.255, 0.085)), 0.045, "main", (1, 1, 0.8), 10, 8)
group("Hair_ponytail")

cap()
blob("fringe", HD, hc + Vector((0, -0.18, 0.15)), 0.14, "hair", (1.6, 0.6, 0.5), 14, 10)
for s in (1, -1):
    blob(f"side{s}", HD, hc + Vector((0.22 * s, 0.02, -0.07)), 0.12, "hair", (0.6, 1.1, 1.25), 12, 10)
blob("back", HD, hc + Vector((0, 0.13, -0.05)), 0.2, "hair", (1.25, 0.8, 1.0), 16, 12)
group("Hair_bob")

blob("beard", HD, hc + Vector((0, -0.17, -0.16)), 0.15, "hair", (1.25, 0.75, 0.85), 16, 12)
for s in (1, -1):
    blob(f"chop{s}", HD, hc + Vector((0.2 * s, -0.08, -0.1)), 0.09, "hair", (0.8, 1.2, 1.3), 12, 10)
group("Beard_full")

for s in (1, -1):
    blob(f"stache{s}", HD, hc + Vector((0.045 * s, -0.258, -0.085)), 0.035, "hair", (1.7, 0.7, 0.6), 10, 8)
group("Beard_mustache")

blob("beret", HD, hc + Vector((0.03, 0.02, 0.27)), 0.25, "beret", (1.08, 1.08, 0.32), 20, 12)
blob("stalk", HD, hc + Vector((0.03, 0.02, 0.345)), 0.025, "beret")
group("Hat_beret")

top = hc + Vector((0, 0.02, 0.0))
capsule("brim", HD, top + Vector((0, 0, 0.23)), top + Vector((0, 0, 0.255)), 0.43, 0.43, "straw", 28, caps=False)
capsule("crown", HD, top + Vector((0, 0, 0.25)), top + Vector((0, 0, 0.4)), 0.24, 0.2, "straw", 20, caps=False)
ring("band", HD, top + Vector((0, 0, 0.275)), 0.235, 0.022, "main")
group("Hat_straw")

blob("dome", HD, hc + Vector((0, 0.0, 0.12)), 0.285, "joints", (1.06, 1.12, 0.8), 20, 12)
blob("visor", HD, hc + Vector((0, -0.25, 0.12)), 0.17, "joints", (1.05, 0.85, 0.12), 16, 8)
blob("button", HD, hc + Vector((0, 0.03, 0.335)), 0.03, "joints")
group("Hat_cap")

blob("knit", HD, hc + Vector((0, 0.0, 0.13)), 0.29, "wool", (1.05, 1.12, 0.86), 20, 12)
ring("rib", HD, hc + Vector((0, 0.0, 0.1)), 0.28, 0.04, "wool", (1.04, 1.1, 1.0))
blob("pompom", HD, hc + Vector((0, 0.03, 0.39)), 0.07, "cream", (1, 1, 1), 12, 10)
group("Hat_beanie")

# --- d'autres coupes, des barbes courtes, des lunettes ---------------------------------------
MAT["frame"] = material("M_Frame", "#1d1d1f", 0.35)  # monture : teintée par agent

cap()  # coupe au bol épaisse, frange jusqu'aux sourcils
blob("mop", HD, hc + Vector((0, 0.03, 0.08)), HEAD_R * 1.06, "hair", (1.05, 1.0, 0.86), 24, 16)
blob("fringe", HD, hc + Vector((0, -0.19, 0.16)), 0.15, "hair", (1.5, 0.55, 0.42), 16, 10)
for s in (1, -1):
    blob(f"tuft{s}", HD, hc + Vector((0.24 * s, -0.04, -0.02)), 0.09, "hair", (0.6, 1.1, 1.2), 12, 10)
group("Hair_mop")

# cheveux en bataille, dégarnis devant
blob("crown", HD, hc + Vector((0, 0.05, 0.05)), HEAD_R * 1.04, "hair", (1.04, 0.95, 0.85), 20, 14)
_rng2 = _r.Random(11)
for i in range(26):
    el = math.radians(_rng2.uniform(15, 80))
    az = math.radians(_rng2.uniform(40, 320))  # dégarni devant
    d = Vector((math.cos(el) * math.sin(az), -math.cos(el) * math.cos(az), math.sin(el)))
    base = hc + Vector((0, 0.03, 0.04)) + d * 0.25
    capsule(f"tuft{i}", HD, base, base + d * _rng2.uniform(0.05, 0.08) + Vector((0, 0, 0.02)), 0.05, 0.03, "hair", 8)
group("Hair_messy")

# cheveux tirés en arrière, petit chignon bas, mèches sur les côtés
blob("pulled", HD, hc + Vector((0, 0.04, 0.05)), HEAD_R * 1.03, "hair", (1.03, 0.98, 0.85), 24, 16)
blob("lowbun", HD, hc + Vector((0, 0.27, -0.03)), 0.085, "hair", (1, 0.9, 1), 12, 10)
for s in (1, -1):
    capsule(f"wisp{s}", HD, hc + Vector((0.2 * s, -0.12, 0.12)), hc + Vector((0.25 * s, -0.1, -0.06)), 0.025, 0.015, "hair", 8)
group("Hair_tied")

# barbe taillée courte et barbe de trois jours
blob("chin", HD, hc + Vector((0, -0.16, -0.16)), 0.12, "hair", (1.25, 0.58, 0.62), 16, 12)
for s in (1, -1):
    blob(f"jaw{s}", HD, hc + Vector((0.17 * s, -0.11, -0.12)), 0.08, "hair", (0.7, 1.1, 1.0), 12, 10)
    blob(f"stache{s}", HD, hc + Vector((0.04 * s, -0.255, -0.09)), 0.03, "hair", (1.6, 0.6, 0.55), 10, 8)
group("Beard_short")

blob("chin", HD, hc + Vector((0, -0.15, -0.155)), 0.13, "hair", (1.3, 0.62, 0.66), 16, 12)
for s in (1, -1):
    blob(f"jaw{s}", HD, hc + Vector((0.17 * s, -0.1, -0.11)), 0.08, "hair", (0.65, 1.1, 0.95), 12, 10)
group("Beard_stubble")


def glasses(name, w, h, upswept=False, thick=0.011):
    """Deux verres (anneaux aplatis) devant les yeux, un pont, deux branches jusqu'aux oreilles."""
    for s in (1, -1):
        c = hc + Vector((0.088 * s, -0.272, 0.01))
        ring(f"lens{s}", HD, c, 0.05, thick, "frame", (w, h, 1.0))
        parts[-1].rotation_euler = (1.5708, 0, 0)
        if upswept:  # monture papillon : coins relevés
            blob(f"wing{s}", HD, c + Vector((0.055 * s, 0.0, 0.035)), 0.018, "frame", (1.6, 0.6, 0.8), 8, 6)
        capsule(f"arm{s}", HD, c + Vector((0.05 * w * s, 0.01, 0.01)), hc + Vector((0.265 * s, -0.03, 0.0)), thick, thick, "frame", 6)
    capsule("bridge", HD, hc + Vector((-0.04, -0.278, 0.022)), hc + Vector((0.04, -0.278, 0.022)), thick * 0.8, thick * 0.8, "frame", 6)
    group(name)


glasses("Glasses_round", 1.0, 1.0, thick=0.007)
glasses("Glasses_rect", 1.25, 0.75)
glasses("Glasses_cateye", 1.2, 0.85, upswept=True)

# --- les rôles : maire (orchestrateur), hôtesse (Paulette), apprentis (stagiaires) ---------
MAT.update({
    "blue": material("M_FlagBlue", "#2b4c9b", 0.6),
    "white": material("M_FlagWhite", "#f4f1ea", 0.6),
    "red": material("M_FlagRed", "#c8323c", 0.6),
    "tophat": material("M_Tophat", "#24242a", 0.45),
    "scarf": material("M_Scarf", "#2a9d8f", 0.5),
    "apron": material("M_Apron", "#efe6d2", 0.9),
})

# écharpe tricolore, en bandoulière de l'épaule droite à la hanche gauche
mid = H("spine_02") + Vector((0, -0.005, 0.02))
tilt = Matrix.Rotation(math.radians(-38), 3, "Y")
normal = tilt @ Vector((0, 0, 1))
for k, (col_, off) in enumerate((("blue", -0.034), ("white", 0.0), ("red", 0.034))):
    ring(f"sash{k}", "spine_02", mid + normal * off, 0.234, 0.021, col_, (1.03, 1.0, 1.0))
    parts[-1].rotation_euler = tilt.to_euler()
group("Sash_mayor")

top = hc + Vector((0, 0.01, 0.0))
capsule("brim", HD, top + Vector((0, 0, 0.235)), top + Vector((0, 0, 0.255)), 0.28, 0.28, "tophat", 24, caps=False)
capsule("tube", HD, top + Vector((0, 0, 0.25)), top + Vector((0, 0, 0.56)), 0.175, 0.185, "tophat", 20, caps=False)
ring("band", HD, top + Vector((0, 0, 0.29)), 0.178, 0.02, "red")
group("Hat_tophat")

# foulard noué de l'hôtesse
ring("scarf", "neck_01", neck + Vector((0, 0.0, 0.03)), 0.13, 0.042, "scarf", (1.05, 1.0, 1.0))
blob("knot", "neck_01", neck + Vector((0.03, -0.14, 0.0)), 0.045, "scarf")
capsule("tail_a", "neck_01", neck + Vector((0.03, -0.15, -0.02)), neck + Vector((0.07, -0.19, -0.13)), 0.03, 0.022, "scarf", 8)
capsule("tail_b", "neck_01", neck + Vector((0.02, -0.15, -0.02)), neck + Vector((-0.02, -0.2, -0.12)), 0.028, 0.02, "scarf", 8)
blob("brooch", "spine_03", chest + Vector((-0.1, -0.2, 0.07)), 0.03, "brass", (1, 0.5, 1), 10, 8)
group("Scarf_silk")

# tablier d'apprenti : panneaux arrondis posés par-dessus la ceinture, poche, bretelles
def slab(name, bone, c, size, mat, bevel=0.008):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=2, profile=0.5, affect="EDGES", clamp_overlap=True)
    ob = mesh_obj(name, bm)
    ob.location = c
    return finish(ob, bone, mat)


s01 = H("spine_01")
belt_z = s01.z
bib_top = chest.z + 0.06
slab("bib", "spine_02", Vector((0, -0.258, (bib_top + belt_z) / 2)), (0.25, 0.022, bib_top - belt_z), "apron")
slab("skirt", "pelvis", Vector((0, -0.266, belt_z - 0.12)), (0.33, 0.022, 0.24), "apron")
slab("pocket", "pelvis", Vector((0, -0.279, belt_z - 0.1)), (0.13, 0.01, 0.07), "leather", 0.004)
for sx in (1, -1):
    capsule(f"strap{sx}", "spine_03", Vector((0.11 * sx, -0.253, bib_top - 0.01)), neck + Vector((0.07 * sx, -0.07, 0.0)), 0.012, 0.012, "apron", 6)
group("Apron_work")

# casquette à l'envers (visière derrière)
blob("dome", HD, hc + Vector((0, 0.0, 0.12)), 0.285, "joints", (1.06, 1.12, 0.8), 20, 12)
blob("visor", HD, hc + Vector((0, 0.27, 0.1)), 0.15, "joints", (1.0, 0.8, 0.12), 16, 8)
group("Hat_capback")

arm.data.pose_position = "POSE"
if arm.animation_data is None:
    arm.animation_data_create()
arm.animation_data.action = bpy.data.actions.get("Idle_Loop")

result = {
    "pieces": {p.name: sum(len(f.vertices) - 2 for f in p.data.polygons) for p in pieces},
    "actions": [a.name for a in actions],
}

# --- 4. export ------------------------------------------------------------------------------
if EXPORT:
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    arm.select_set(True)
    for p in pieces:
        p.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=OUT,
        use_selection=True,
        use_active_scene=True,
        export_format="GLB",
        export_animations=True,
        export_animation_mode="ACTIONS",
        export_force_sampling=True,
        export_optimize_animation_size=True,
        export_yup=True,
        export_apply=False,
        export_skins=True,
        export_texcoords=False,  # pas de textures
        export_meshopt_compression_enable=True,  # décodé par MeshoptDecoder (engine.ts)
        export_meshopt_extension="EXT_meshopt_compression",
    )
    result["exported"] = OUT
    result["size"] = os.path.getsize(OUT)
