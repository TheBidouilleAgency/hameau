"""
Hameau, pack "cosy" : le jardin et la Traverse (le portail) (parties fixes ; engine.ts garde les parties animées).

Lancé dans Blender (5.1+) :  p = "<repo>/art/props.py"; exec(compile(open(p).read(), p, "exec"), {"__file__": p})
(ou avec la variable d'environnement HAMEAU_REPO)

Repères (unités = mètres, origine au sol au centre, devant = -Y) repris des pièces construites en
code dans engine.ts, pour que chaque modèle prenne leur place :
- tree_oak, tree_apple, tree_pine : tronc jusqu'à 1.6, feuillage jusqu'à ~3.6 (put() les met à l'échelle) ;
- bench : assise à 0.45, 1.6 × 0.5, dossier vers +Y ;
- lamppost : mât jusqu'à 2.9 et lanterne autour de la boule lumineuse (code) à 3.1 ;
- fountain : vasque dont l'intérieur reste sous l'eau (disque du code à 0.47), colonne, coupe à 1.5 ;
- traverse : marche, socle (runes du code à 0.31), piliers en y = ±1.3, anneau à 1.75 face à X.

Exporte web/public/office/packs/cosy/props/<nom>.glb si EXPORT est vrai.
"""

import math
import os
import random

# the repository: from HAMEAU_REPO, else from this script's place (art/ is at its root)
REPO = os.environ.get("HAMEAU_REPO") or os.path.dirname(os.path.dirname(os.path.abspath(globals()["__file__"])))
OUT = f"{REPO}/web/public/office/packs/cosy/props"
EXPORT = globals().get("EXPORT", False)
ONLY = globals().get("ONLY")

exec(open(f"{REPO}/art/kit.py").read(), globals())

M = {
    "bark": material("P_Bark", "#7a4f2c", 0.9),
    "leaf_a": material("P_LeafA", "#4f8f35", 0.85),
    "leaf_b": material("P_LeafB", "#6aa845", 0.85),
    "leaf_c": material("P_LeafC", "#3d7431", 0.85),
    "pine": material("P_Pine", "#2f6b3a", 0.85),
    "pine_light": material("P_PineLight", "#3f8248", 0.85),
    "apple": material("P_Apple", "#c8323c", 0.5),
    "wood": material("P_Wood", "#a0673a", 0.8),
    "iron": material("P_Iron", "#2f3d42", 0.45),
    "stone": material("P_Stone", "#cfc6b3", 0.9),
    "stone_dark": material("P_StoneDark", "#a99f8a", 0.95),
    "moss": material("P_Moss", "#6f8f3a", 0.95),
    "gold": material("P_Gold", "#d4a52c", 0.3),
}

sc = scene("Props")
rng = random.Random(3)


# --- arbres ---------------------------------------------------------------------------------
def trunk():
    cyl("trunk", (0, 0, 0), (0, 0, 1.75), 0.26, 0.17, "bark", 10)
    for k in range(3):  # racines
        a = k * math.tau / 3 + 0.4
        cyl(f"root{k}", (0, 0, 0.25), (math.cos(a) * 0.38, math.sin(a) * 0.38, 0.0), 0.11, 0.05, "bark", 6)
    a = 0.9  # une branche qui sort du feuillage
    cyl("branch", (0, 0, 1.3), (math.cos(a) * 0.55, math.sin(a) * 0.55, 1.9), 0.08, 0.05, "bark", 6)


def canopy(blobs, mats):
    for k, (x, y, z, r) in enumerate(blobs):
        ball(f"leaves{k}", (x, y, z), r, mats[k % len(mats)], (1, 1, 0.9), 14, 10)


if want("tree_oak"):  # chêne : feuillage en grappes, trois verts
    trunk()
    canopy([(0, 0, 2.55, 1.15), (0.7, 0.25, 2.2, 0.75), (-0.65, -0.2, 2.25, 0.8), (0.2, -0.6, 2.1, 0.7), (-0.25, 0.6, 2.85, 0.7), (0.35, 0.1, 3.15, 0.6)],
           ["leaf_a", "leaf_b", "leaf_c"])
    finish("tree_oak")

if want("tree_apple"):  # pommier : feuillage rond et clair, des pommes
    trunk()
    canopy([(0, 0, 2.5, 1.2), (0.6, 0.3, 2.3, 0.7), (-0.55, -0.3, 2.35, 0.72), (0.0, 0.0, 3.0, 0.75)], ["leaf_b", "leaf_a"])
    for k in range(11):
        a, el = rng.uniform(0, math.tau), rng.uniform(-0.3, 0.7)
        d = Vector((math.cos(a) * math.cos(el), math.sin(a) * math.cos(el), math.sin(el)))
        ball(f"apple{k}", Vector((0, 0, 2.5)) + d * 1.17, 0.09, "apple", (1, 1, 1), 8, 6)
    finish("tree_apple")

if want("tree_pine"):  # sapin : étages arrondis
    cyl("trunk", (0, 0, 0), (0, 0, 1.6), 0.22, 0.15, "bark", 10)
    for k in range(4):
        z = 1.35 + k * 0.62
        r = 1.35 - k * 0.27
        cyl(f"tier{k}", (0, 0, z), (0, 0, z + 1.0), r, 0.06, "pine" if k % 2 == 0 else "pine_light", 12)
        torus(f"skirt{k}", (0, 0, z + 0.04), r * 0.92, 0.1, "pine" if k % 2 == 0 else "pine_light", (1, 1, 0.6), 16, 6)
    finish("tree_pine")

# --- banc (assise 0.45, dossier vers +Y) ----------------------------------------------------
if want("bench"):
    for k, y in enumerate((-0.17, 0.0, 0.17)):
        box(f"slat{k}", (0, y, 0.45), (1.6, 0.14, 0.05), "wood", 0.015)
    for k, z in enumerate((0.68, 0.86)):
        box(f"back{k}", (0, 0.26, z), (1.6, 0.05, 0.13), "wood", 0.015)
        parts[-1].rotation_euler = (-0.18, 0, 0)
    for sx in (-0.68, 0.68):
        # piètement en fonte : pied avant, montant arrière jusqu'au dossier, accoudoir enroulé
        cyl(f"front{sx}", (sx, -0.2, 0), (sx, -0.2, 0.44), 0.035, 0.03, "iron", 8)
        cyl(f"rear{sx}", (sx, 0.2, 0), (sx, 0.27, 0.95), 0.035, 0.03, "iron", 8)
        cyl(f"rail{sx}", (sx, -0.24, 0.42), (sx, 0.24, 0.42), 0.03, 0.03, "iron", 8)
        torus(f"scroll{sx}", (sx, -0.24, 0.62), 0.09, 0.022, "iron", (1, 1, 1), 16, 6)
        parts[-1].rotation_euler = (0, math.pi / 2, 0)
        cyl(f"arm{sx}", (sx, -0.24, 0.71), (sx, 0.22, 0.7), 0.028, 0.028, "iron", 8)
    finish("bench")

# --- lampadaire (mât, lanterne autour de la boule du code à 3.1) ----------------------------
if want("lamppost"):
    cyl("plinth", (0, 0, 0), (0, 0, 0.3), 0.24, 0.18, "iron", 10)
    torus("collar0", (0, 0, 0.3), 0.15, 0.04, "iron", (1, 1, 1), 14, 6)
    cyl("pole", (0, 0, 0.3), (0, 0, 2.88), 0.07, 0.055, "iron", 10)
    torus("collar1", (0, 0, 1.6), 0.07, 0.03, "iron", (1, 1, 1), 12, 6)
    torus("cup", (0, 0, 2.88), 0.2, 0.035, "iron", (1, 1, 1), 16, 6)
    for k in range(4):
        a = k * math.pi / 2 + math.pi / 4
        x, y = math.cos(a) * 0.25, math.sin(a) * 0.25
        cyl(f"post{k}", (x, y, 2.88), (x * 1.15, y * 1.15, 3.33), 0.016, 0.016, "iron", 6)
    cyl("roof", (0, 0, 3.32), (0, 0, 3.55), 0.36, 0.05, "iron", 12)
    ball("finial", (0, 0, 3.58), 0.05, "iron", (1, 1, 1), 8, 6)
    finish("lamppost")

# --- fontaine -------------------------------------------------------------------------------
if want("fountain"):
    cyl("basin", (0, 0, 0), (0, 0, 0.44), 1.78, 1.66, "stone", 32)  # l'eau du code est à 0.47
    torus("rim", (0, 0, 0.5), 1.62, 0.13, "stone_dark", (1, 1, 1), 40, 8)
    for k in range(8):  # pierres de bordure et mousse
        a = k * math.tau / 8 + 0.2
        box(f"block{k}", (math.cos(a) * 1.74, math.sin(a) * 1.74, 0.22), (0.3, 0.16, 0.42), "stone_dark", 0.04)
        parts[-1].rotation_euler = (0, 0, a)
        if k % 3 == 0:
            ball(f"moss{k}", (math.cos(a) * 1.62, math.sin(a) * 1.62, 0.6), 0.1, "moss", (1.4, 1, 0.5), 8, 6)
    cyl("column", (0, 0, 0.44), (0, 0, 1.4), 0.26, 0.18, "stone", 14)
    torus("ring", (0, 0, 0.95), 0.21, 0.05, "stone_dark", (1, 1, 1), 16, 6)
    cyl("bowl", (0, 0, 1.38), (0, 0, 1.6), 0.28, 0.62, "stone", 20)
    torus("lip", (0, 0, 1.6), 0.6, 0.05, "stone_dark", (1, 1, 1), 24, 6)
    ball("finial", (0, 0, 1.68), 0.12, "stone", (1, 1, 0.8), 12, 8)
    finish("fountain")

# --- traverse, le portail (parties fixes : marche, socle, piliers, cristaux, anneau) ------------------------
if want("traverse"):
    cyl("step", (0, 0, 0), (0, 0, 0.12), 2.05, 1.95, "stone_dark", 40)
    cyl("base", (0, 0, 0.12), (0, 0, 0.3), 1.75, 1.6, "stone", 40)
    for k in range(10):  # dalles irrégulières sur le pourtour
        a = k * math.tau / 10
        box(f"slab{k}", (math.cos(a) * 1.7, math.sin(a) * 1.7, 0.16), (0.5, 0.28, 0.1), "stone_dark", 0.03)
        parts[-1].rotation_euler = (0, 0, a + math.pi / 2)
    for sy in (-1.3, 1.3):
        z = 0.3
        for k, (w, h, twist) in enumerate(((0.5, 0.55, 0.12), (0.44, 0.5, -0.15), (0.4, 0.45, 0.1))):
            box(f"stone{sy}{k}", (0, sy, z + h / 2), (w, w, h), "stone", 0.07, 3)
            parts[-1].rotation_euler = (0, 0, twist)
            z += h - 0.02
        ball(f"moss{sy}", (0.12, sy, 0.95), 0.13, "moss", (1.3, 1.2, 0.5), 8, 6)
        cyl(f"socket{sy}", (0, sy, z), (0, sy, z + 0.08), 0.18, 0.2, "gold", 10)
        cyl(f"crystal_lo{sy}", (0, sy, z + 0.08), (0, sy, z + 0.3), 0.06, 0.16, "gold", 6)
        cyl(f"crystal_hi{sy}", (0, sy, z + 0.3), (0, sy, z + 0.55), 0.16, 0.01, "gold", 6)
    torus("ring", (0, 0, 1.75), 1.15, 0.12, "gold", (1, 1, 1), 56, 12)
    parts[-1].rotation_euler = (0, math.pi / 2, 0)
    for k in range(8):  # rivets de pierre sur l'anneau
        a = k * math.tau / 8
        ball(f"stud{k}", (0, math.cos(a) * 1.15, 1.75 + math.sin(a) * 1.15), 0.09, "stone", (1.3, 1, 1), 8, 6)
    finish("traverse")

# --- aperçu et export -----------------------------------------------------------------------
result = export_built(OUT, EXPORT)
