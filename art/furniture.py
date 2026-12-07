"""
Hameau, pack "cosy" : les meubles.

Lancé dans Blender (5.1+) :  p = "<repo>/art/furniture.py"; exec(compile(open(p).read(), p, "exec"), {"__file__": p})
(ou avec la variable d'environnement HAMEAU_REPO)

Chaque meuble remplace une pièce KayKit de même nom, aux mêmes dimensions, à la même origine (au sol,
centrée) et dans la même orientation (devant = -Y, dossier vers +Y) : engine.ts les place sans rien
changer. Hauteurs à respecter : assise de chaise 0.50, assise de canapé/fauteuil 0.60, plateau de
table 1.00, table basse 0.50 (unités natives, avant l'échelle de put()).

Exporte web/public/office/packs/cosy/furniture/<nom>.glb si EXPORT est vrai.
"""

import math
import os

# the repository: from HAMEAU_REPO, else from this script's place (art/ is at its root)
REPO = os.environ.get("HAMEAU_REPO") or os.path.dirname(os.path.dirname(os.path.abspath(globals()["__file__"])))
OUT = f"{REPO}/web/public/office/packs/cosy/furniture"
EXPORT = globals().get("EXPORT", False)
ONLY = globals().get("ONLY")  # liste de noms pour n'en construire que certains

exec(open(f"{REPO}/art/kit.py").read(), globals())

# Palette « Solarized Autumn » : bois miel et noyer, tissus rouille et ocre, crème.
M = {
    "wood": material("F_Wood", "#b9804f", 0.7),
    "wood_dark": material("F_WoodDark", "#7a4e2d", 0.7),
    "rust": material("F_Rust", "#c25b35", 0.85),
    "ochre": material("F_Ochre", "#d9a441", 0.85),
    "cream": material("F_Cream", "#efe4cc", 0.9),
    "sand": material("F_Sand", "#d3bf98", 0.9),
    "sage": material("F_Sage", "#8a9a6b", 0.85),
    "terracotta": material("F_Terracotta", "#c8693f", 0.8),
    "leaf": material("F_Leaf", "#5c8a3e", 0.75),
    "leaf_light": material("F_LeafLight", "#86b04f", 0.75),
    "brass": material("F_Brass", "#d4a24c", 0.35),
    "book_a": material("F_BookA", "#2f5d7c", 0.7),
    "book_b": material("F_BookB", "#8c2f39", 0.7),
    "book_c": material("F_BookC", "#e0b84a", 0.7),
}


sc = scene("Furniture")


# --- tables (plateau à 1.00) ----------------------------------------------------------------
def table(name, hx, hy):
    box("top", (0, 0, 0.94), (hx * 2, hy * 2, 0.12), "wood", 0.04, 3)
    box("apron", (0, 0, 0.84), (hx * 2 - 0.3, hy * 2 - 0.3, 0.1), "wood_dark", 0.02)
    for sx in (1, -1):
        for sy in (1, -1):
            turned_leg(f"leg{sx}{sy}", sx * (hx - 0.2), sy * (hy - 0.2), 0.88, 0.075)
    finish(name)


if want("table_medium"):
    table("table_medium", 1.0, 1.0)
if want("table_medium_long"):
    table("table_medium_long", 1.5, 1.0)

if want("table_low"):  # table basse : plateau ovale épais, pieds courts
    ball("top", (0, 0, 0.44), 1.0, "wood", (1.2, 0.75, 0.06), 28, 10)
    box("shelf", (0, 0, 0.16), (1.7, 0.9, 0.06), "wood_dark", 0.02)
    for sx in (1, -1):
        for sy in (1, -1):
            turned_leg(f"leg{sx}{sy}", sx * 0.85, sy * 0.48, 0.42, 0.07)
    finish("table_low")

# --- chaise (assise à 0.50, dossier à barreaux vers +Y) -------------------------------------
if want("chair_A"):
    box("seat", (0, 0, 0.44), (0.72, 0.72, 0.08), "wood", 0.03)
    box("cushion", (0, -0.01, 0.5), (0.6, 0.6, 0.06), "rust", 0.03, 3)
    for sx in (1, -1):
        turned_leg(f"front{sx}", sx * 0.29, -0.29, 0.42, 0.045)
        cyl(f"back{sx}", (sx * 0.29, 0.3, 0.0), (sx * 0.29, 0.38, 1.22), 0.045, 0.04, "wood_dark", 10)
        ball(f"knob{sx}", (sx * 0.29, 0.38, 1.24), 0.05, "wood_dark", (1, 1, 1), 10, 8)
    box("rail_top", (0, 0.37, 1.12), (0.58, 0.06, 0.14), "wood", 0.025)
    for k, z in enumerate((0.72, 0.9)):
        box(f"rail{k}", (0, 0.35, z), (0.56, 0.04, 0.05), "wood", 0.015)
    finish("chair_A")


# --- canapé et fauteuil (assise à 0.60, dossier vers +Y) ------------------------------------
def sofa(name, hx, seats):
    box("base", (0, -0.05, 0.26), (hx * 2 - 0.1, 1.5, 0.42), "rust", 0.05, 2)
    box("back", (0, 0.5, 0.78), (hx * 2 - 0.1, 0.42, 0.88), "rust", 0.11, 3)
    for sx in (1, -1):
        box(f"arm{sx}", (sx * (hx - 0.16), -0.05, 0.62), (0.32, 1.55, 0.6), "rust", 0.11, 3)
    w = (hx * 2 - 0.62) / seats
    for k in range(seats):
        x = -hx + 0.31 + w * (k + 0.5)
        box(f"cushion{k}", (x, -0.12, 0.55), (w - 0.04, 1.1, 0.18), "ochre", 0.07, 3)
        box(f"backcushion{k}", (x, 0.27, 0.92), (w - 0.06, 0.2, 0.5), "ochre", 0.08, 3)
    for sx in (1, -1):
        box(f"pillow{sx}", (sx * (hx - 0.5), 0.05, 0.82), (0.42, 0.14, 0.38), "cream", 0.06, 3)
        for sy in (1, -1):
            cyl(f"foot{sx}{sy}", (sx * (hx - 0.2), sy * 0.6 - 0.05, 0), (sx * (hx - 0.2), sy * 0.6 - 0.05, 0.06), 0.06, 0.05, "wood_dark", 8)
    finish(name)


if want("couch_pillows"):
    sofa("couch_pillows", 1.5, 2)
if want("armchair_pillows"):
    sofa("armchair_pillows", 0.9, 1)


# --- plantes (gardent les noms cactus_* attendus par engine.ts) -----------------------------
def pot(r, h):
    cyl("pot", (0, 0, 0), (0, 0, h), r * 0.78, r, "terracotta", 16)
    torus("rim", (0, 0, h), r * 1.0, r * 0.12, "terracotta", (1, 1, 1), 20, 6)
    cyl("soil", (0, 0, h - 0.04), (0, 0, h - 0.02), r * 0.92, r * 0.92, "wood_dark", 16)


if want("cactus_medium_A"):  # pot rond et buisson touffu
    pot(0.3, 0.34)
    for k, (x, y, z, s) in enumerate(((0, 0, 0.6, 0.26), (0.15, 0.08, 0.5, 0.18), (-0.14, -0.06, 0.52, 0.19), (0.04, -0.15, 0.48, 0.16), (-0.05, 0.13, 0.72, 0.16))):
        ball(f"leaves{k}", (x, y, z), s, "leaf" if k % 2 == 0 else "leaf_light", (1, 1, 0.9), 12, 9)
    finish("cactus_medium_A")

if want("cactus_small_B"):  # petit pot et plante grasse en rosette
    pot(0.17, 0.2)
    for k in range(7):
        a = k * math.tau / 7
        ball(f"leaf{k}", (math.cos(a) * 0.07, math.sin(a) * 0.07, 0.27), 0.08, "sage", (1.0, 0.45, 0.3), 8, 6)
        parts[-1].rotation_euler = (0.5, 0, a + math.pi / 2)
    ball("heart", (0, 0, 0.3), 0.06, "leaf_light", (1, 1, 0.9), 8, 6)
    finish("cactus_small_B")

# --- lampadaire (2.52 de haut) --------------------------------------------------------------
if want("lamp_standing"):
    cyl("base", (0, 0, 0), (0, 0, 0.08), 0.32, 0.28, "wood_dark", 18)
    cyl("pole", (0, 0, 0.08), (0, 0, 1.9), 0.04, 0.035, "wood", 10)
    ball("knot", (0, 0, 1.0), 0.06, "wood", (1, 1, 0.6), 10, 6)
    cyl("shade", (0, 0, 1.8), (0, 0, 2.5), 0.48, 0.3, "cream", 20)
    torus("trim", (0, 0, 1.8), 0.48, 0.02, "ochre", (1, 1, 1), 24, 6)
    finish("lamp_standing")

# --- étagère murale décorée (dos à y=0, s'avance vers -Y) -----------------------------------
if want("shelf_B_large_decorated"):
    box("plank", (0, -0.25, -0.05), (2.0, 0.5, 0.1), "wood", 0.02)
    for sx in (1, -1):
        box(f"bracket{sx}", (sx * 0.75, -0.08, -0.2), (0.08, 0.14, 0.26), "wood_dark", 0.02)
    x = 0.25
    for k, (w, h, mat) in enumerate(((0.12, 0.5, "book_a"), (0.1, 0.44, "book_b"), (0.13, 0.55, "book_c"), (0.1, 0.42, "book_a"), (0.12, 0.48, "book_b"))):
        box(f"book{k}", (x + w / 2, -0.24, h / 2), (w - 0.01, 0.34, h), mat, 0.012)
        x += w
    box("leaning", (x + 0.12, -0.24, 0.18), (0.1, 0.34, 0.4), "book_c", 0.012)
    parts[-1].rotation_euler = (0, 0.5, 0)
    cyl("jar", (-0.55, -0.25, 0.0), (-0.55, -0.25, 0.3), 0.12, 0.12, "cream", 14)
    cyl("lid", (-0.55, -0.25, 0.3), (-0.55, -0.25, 0.34), 0.13, 0.11, "brass", 14)
    box("frame", (-0.15, -0.12, 0.25), (0.42, 0.05, 0.5), "wood_dark", 0.02)
    box("picture", (-0.15, -0.15, 0.25), (0.32, 0.02, 0.4), "sage", 0.01)
    finish("shelf_B_large_decorated")


# --- tapis (épaisseur 0.1) ------------------------------------------------------------------
if want("rug_oval_A"):  # tapis tressé : anneaux concentriques
    colors = ["rust", "ochre", "cream", "rust", "sage", "ochre"]
    for k, mat in enumerate(colors):
        s = 1.0 - k * 0.16
        torus(f"braid{k}", (0, 0, 0.04), 0.92 * s, 0.07, mat, (1.5, 1.0, 0.55), 32, 5)
    ball("center", (0, 0, 0.03), 0.14, "cream", (1.5, 1.0, 0.25), 16, 6)
    ball("base", (0, 0, 0.0), 1.0, "ochre", (1.45, 0.95, 0.03), 32, 6)
    finish("rug_oval_A")

if want("rug_rectangle_stripes_A"):  # tissage à rayures, franges aux bouts
    box("base", (0, 0, 0.04), (2.8, 2.0, 0.06), "cream", 0.02)
    for k, (y, mat) in enumerate(((-0.7, "rust"), (-0.45, "ochre"), (0.0, "rust"), (0.45, "ochre"), (0.7, "rust"))):
        box(f"stripe{k}", (0, y, 0.075), (2.7, 0.14, 0.012), mat, 0)
    for sx in (1, -1):
        for k in range(12):
            box(f"fringe{sx}{k}", (sx * 1.44, -0.88 + k * 0.16, 0.03), (0.1, 0.03, 0.01), "cream", 0)
    finish("rug_rectangle_stripes_A")

if want("rug_rectangle_A"):  # uni à liseré, clair : engine.ts le teinte par îlot (multiplication)
    box("base", (0, 0, 0.04), (2.9, 1.9, 0.06), "cream", 0.03)
    box("inner", (0, 0, 0.073), (2.5, 1.5, 0.01), "sand", 0.01)
    box("core", (0, 0, 0.08), (2.3, 1.3, 0.01), "cream", 0.01)
    finish("rug_rectangle_A")
# --- aperçu et export -----------------------------------------------------------------------
result = export_built(OUT, EXPORT)
