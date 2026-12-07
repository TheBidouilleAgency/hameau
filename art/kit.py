"""
Hameau : outils Blender communs aux scripts d'art (furniture.py, props.py).

À charger dans l'espace de noms du script appelant :  exec(open(f"{REPO}/art/kit.py").read(), globals())
Le script appelant définit M (ses matériaux), puis construit avec box/cyl/ball/torus et finish(nom).
"""

import math
import os

import bmesh
import bpy
from mathutils import Matrix, Vector

def srgb(h):
    h = h.lstrip("#")
    c = [int(h[i : i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(((x + 0.055) / 1.055) ** 2.4 if x > 0.04045 else x / 12.92 for x in c)


def material(name, hexcolor, rough=0.75):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*srgb(hexcolor), 1)
    bsdf.inputs["Roughness"].default_value = rough
    m.diffuse_color = (*srgb(hexcolor), 1)
    return m


# --- primitives -----------------------------------------------------------------------------
parts = []


def _obj(name, bm, mat):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    ob.data.materials.append(M[mat])
    for p in ob.data.polygons:
        p.use_smooth = True
    parts.append(ob)
    return ob


def box(name, c, size, mat, bevel=0.03, seg=2):
    """Pavé arrondi : centre c, dimensions size."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    if bevel:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=min(bevel, min(size) * 0.45), segments=seg, profile=0.5, affect="EDGES", clamp_overlap=True)
    ob = _obj(name, bm, mat)
    ob.location = c
    return ob


def cyl(name, p0, p1, r0, r1, mat, seg=12):
    """Cylindre ou cône fermé de p0 à p1."""
    p0, p1 = Vector(p0), Vector(p1)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r0, radius2=r1, depth=(p1 - p0).length)
    ob = _obj(name, bm, mat)
    d = (p1 - p0).normalized()
    ob.matrix_world = Matrix.Translation((p0 + p1) / 2) @ d.to_track_quat("Z", "Y").to_matrix().to_4x4()
    return ob


def ball(name, c, r, mat, scale=(1, 1, 1), seg=14, rings=10):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rings, radius=r)
    ob = _obj(name, bm, mat)
    ob.location, ob.scale = c, scale
    return ob


def torus(name, c, R, r, mat, scale=(1, 1, 1), seg=32, ring_seg=8):
    bpy.ops.mesh.primitive_torus_add(major_radius=R, minor_radius=r, major_segments=seg, minor_segments=ring_seg)
    tmp = bpy.context.active_object
    bm = bmesh.new()
    bm.from_mesh(tmp.data)
    old = tmp.data
    bpy.data.objects.remove(tmp, do_unlink=True)
    bpy.data.meshes.remove(old)
    ob = _obj(name, bm, mat)
    ob.location, ob.scale = c, scale
    return ob


def turned_leg(name, x, y, h, r, mat="wood_dark"):
    """Pied tourné : fût fuselé et une bague."""
    cyl(f"{name}_shaft", (x, y, 0.0), (x, y, h), r * 0.75, r, mat, 10)
    ball(f"{name}_ring", (x, y, h * 0.62), r * 1.25, mat, (1, 1, 0.45), 10, 6)


built = {}


def finish(name):
    """Joint les parties en un objet `name`, origine au sol au centre (celle du monde)."""
    global parts
    bpy.ops.object.select_all(action="DESELECT")
    for o in parts:
        o.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    ob = bpy.context.active_object
    ob.name = ob.data.name = name
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    # lissage par angle : les rondeurs restent lisses, les faces planes ne bavent plus
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(50))
    parts = []
    built[name] = ob
    return ob


def want(name):
    return globals().get("ONLY") is None or name in ONLY


def scene(name):
    """Scène propre, active."""
    sc = bpy.data.scenes.get(name)
    if sc:
        for o in list(sc.objects):
            bpy.data.objects.remove(o, do_unlink=True)
    else:
        sc = bpy.data.scenes.new(name)
    bpy.context.window.scene = sc
    return sc


def export_built(out, export):
    """Bilan de chaque pièce construite, export en .glb compressé (meshopt, sans UV) si `export`, puis
    rangées pour l'aperçu (les fichiers gardent l'origine au centre)."""
    result = {}
    for name, ob in built.items():
        pts = [ob.matrix_world @ v.co for v in ob.data.vertices]
        result[name] = {
            "tris": sum(len(p.vertices) - 2 for p in ob.data.polygons),
            "min": [round(min(p[k] for p in pts), 2) for k in range(3)],
            "max": [round(max(p[k] for p in pts), 2) for k in range(3)],
        }
        if export:
            os.makedirs(out, exist_ok=True)
            bpy.ops.object.select_all(action="DESELECT")
            ob.select_set(True)
            path = f"{out}/{name}.glb"
            bpy.ops.export_scene.gltf(
                filepath=path, use_selection=True, use_active_scene=True, export_format="GLB", export_yup=True, export_apply=True,
                export_texcoords=False, export_meshopt_compression_enable=True, export_meshopt_extension="EXT_meshopt_compression",
            )
            result[name]["kb"] = round(os.path.getsize(path) / 1024)
    for i, ob in enumerate(built.values()):
        ob.location = ((i % 5) * 3.6, (i // 5) * 3.6, 0)
    return result
