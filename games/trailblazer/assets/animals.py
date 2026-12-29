"""Builds the animals. All but the snake share one skeleton: body, neck, head, tail and four legs."""
import math
import os
import sys

from modeling import Model, animate, export, reset, rig

OUT = sys.argv[sys.argv.index("--") + 1]


def joints(leg, front, back, half, neck, head):
    result = {
        "body": (None, (0, 0, leg)),
        "neck": ("body", neck),
        "head": ("neck", head),
        "tail": ("body", (0, back + 0.1, leg + 0.1)),
    }
    for name, x, y in (("FL", half, front), ("FR", -half, front), ("BL", half, back), ("BR", -half, back)):
        result[f"leg_{name}"] = ("body", (x, y, leg))
    return result


def add_clips(rig_obj, leg, width, *, graze=50, stretch=1.0, rear=False):
    def clip(name, frames, keys, loop=False):
        animate(rig_obj, name, frames, keys, loop)

    def legs(fl, fr, bl, br):
        return {"leg_FL": (fl, 0, 0), "leg_FR": (fr, 0, 0), "leg_BL": (bl, 0, 0), "leg_BR": (br, 0, 0)}

    clip("idle", 120, [
        (0, {}), (0.2, {"neck": (graze, 0, 0), "head": (10, 0, 0)}),
        (0.4, {"neck": (graze, 8, 0), "head": (18, 0, 0), "tail": (0, 0, 16)}),
        (0.6, {"neck": (graze, -8, 0), "head": (10, 0, 0), "tail": (0, 0, -16)}),
        (0.8, {"neck": (0, 14, 0)}),
    ], loop=True)  # fmt: skip
    s = 24
    clip("walk", 30, [
        (0, {**legs(-s, s, s, -s), "neck": (4, 0, 0)}),
        (0.25, {**legs(0, 0, 0, 0), "move": (0, 0.02, 0)}),
        (0.5, {**legs(s, -s, -s, s), "neck": (4, 0, 0)}),
        (0.75, {**legs(0, 0, 0, 0), "move": (0, 0.02, 0)}),
    ], loop=True)  # fmt: skip
    r = 46 * stretch
    clip("run", 14, [
        (0, {**legs(-r, -r * 0.8, r, r * 0.8), "body": (-7, 0, 0), "neck": (10, 0, 0), "move": (0, leg * 0.16, 0)}),
        (0.5, {**legs(r * 0.8, r, -r * 0.8, -r), "body": (8, 0, 0), "neck": (-4, 0, 0), "tail": (-30, 0, 0)}),
    ], loop=True)  # fmt: skip
    if rear:
        up = {"body": (-52, 0, 0), "move": (0, leg * 0.55, 0), "neck": (30, 0, 0), **legs(-30, -60, 48, 48)}
        slam = {"body": (6, 0, 0), "neck": (20, 0, 0), **legs(-30, -30, 6, 6)}
        clip("attack", 30, [(0, {}), (0.3, up), (0.5, slam), (1, {})])
    else:
        clip("attack", 24, [
            (0, {}),
            (0.25, {"body": (4, 0, 0), "neck": (24, 0, 0), "move": (0, -leg * 0.15, 0)}),
            (0.45, {**legs(-34, -30, 26, 30), "body": (-10, 0, 0), "neck": (-14, 0, 0), "head": (-14, 0, 0),
                    "move": (0, 0.04, 0.2)}),
            (0.6, {"neck": (20, 14, 0)}), (0.75, {"neck": (20, -14, 0)}), (1, {}),
        ])  # fmt: skip
    side = {"body": (0, 0, 86), "move": (0, width * 0.55 - leg, 0), "neck": (14, 0, -6), **legs(-12, 14, 10, -14)}
    clip("dead", 22, [(0, {}), (0.6, {**side, "body": (0, 0, 94)}), (1, side)])


def bison():
    reset()
    m = Model("bison")
    fur, dark, horn = "#5a3b24", "#33221a", "#cfc3a6"
    m.box((0.84, 1.5, 0.9), (0, 0.35, 1.06), "#6b482c", "body", bevel=0.16)
    m.box((0.96, 1.05, 1.18), (0, -0.42, 1.24), fur, "body", bevel=0.22)
    m.box((0.6, 0.8, 0.3), (0, -0.35, 1.84), fur, "body", bevel=0.12, taper=0.6)
    m.box((0.78, 0.5, 0.86), (0, -0.96, 1.12), dark, "neck", bevel=0.14)
    m.box((0.56, 0.5, 0.62), (0, -1.3, 0.96), dark, "head", bevel=0.12)
    m.box((0.34, 0.24, 0.3), (0, -1.56, 0.82), "#241812", "head", bevel=0.06)
    m.box((0.3, 0.3, 0.32), (0, -1.24, 0.6), dark, "head", bevel=0.05, taper=1.5)
    for x in (1, -1):
        m.tube(0.06, 0.26, (x * 0.35, -1.22, 1.24), horn, "head", turn=(0, x * 50, 0), sides=6, taper=0.7)
        m.tube(0.042, 0.2, (x * 0.44, -1.22, 1.4), horn, "head", turn=(0, x * -6, 0), sides=6, taper=0.1)
        m.box((0.03, 0.06, 0.06), (x * 0.285, -1.42, 1.02), "#0f0c0b", "head", bevel=0)
    for name, x, y, c in (("FL", 0.3, -0.6, dark), ("FR", -0.3, -0.6, dark), ("BL", 0.28, 0.86, fur), ("BR", -0.28, 0.86, fur)):
        m.box((0.28, 0.34, 0.46), (x, y, 0.62), c, f"leg_{name}", bevel=0.08)
        m.box((0.17, 0.19, 0.46), (x, y, 0.23), "#2b1d15", f"leg_{name}")
    m.tube(0.035, 0.5, (0, 1.12, 1.0), dark, "tail", turn=(20, 0, 0), sides=5)
    m.box((0.1, 0.1, 0.18), (0, 1.2, 0.72), "#1d1410", "tail")
    add_clips(rig(m.build(), joints(0.85, -0.6, 0.86, 0.3, (0, -0.8, 1.3), (0, -1.1, 1.1))), 0.85, 0.9, graze=22, stretch=0.8)
    export(os.path.join(OUT, "bison.glb"))


def deer():
    reset()
    m = Model("deer")
    coat, belly = "#a8713f", "#e2cba6"
    m.box((0.38, 1.05, 0.44), (0, 0.05, 0.98), coat, "body", bevel=0.1)
    m.box((0.28, 0.9, 0.1), (0, 0.05, 0.78), belly, "body", bevel=0.04)
    m.box((0.2, 0.22, 0.56), (0, -0.6, 1.3), coat, "neck", turn=(28, 0, 0), bevel=0.05, taper=0.8)
    m.box((0.19, 0.3, 0.2), (0, -0.78, 1.58), coat, "head", bevel=0.05)
    m.box((0.12, 0.2, 0.12), (0, -0.98, 1.54), "#8a5a32", "head", bevel=0.03)
    m.box((0.08, 0.04, 0.06), (0, -1.08, 1.57), "#1a1412", "head", bevel=0.01)
    for x in (1, -1):
        m.box((0.05, 0.03, 0.16), (x * 0.13, -0.68, 1.72), coat, "head", turn=(0, x * 48, 0), bevel=0.01)
        m.box((0.02, 0.04, 0.045), (x * 0.098, -0.84, 1.62), "#141010", "head", bevel=0)
        for at, length, tilt in (((0.1, -0.68, 1.86), 0.34, 22), ((0.2, -0.66, 2.04), 0.24, -12), ((0.15, -0.76, 1.98), 0.2, 10)):
            m.tube(0.02, length, (x * at[0], at[1], at[2]), "#d8c7a2", "head", turn=(-8, x * tilt, 0), sides=5, taper=0.5)
    for name, x, y in (("FL", 0.13, -0.36), ("FR", -0.13, -0.36), ("BL", 0.13, 0.46), ("BR", -0.13, 0.46)):
        m.box((0.13, 0.2, 0.36), (x, y, 0.72), coat, f"leg_{name}", bevel=0.04, taper=1.2)
        m.box((0.075, 0.085, 0.6), (x, y, 0.3), "#8a5a32", f"leg_{name}", bevel=0.02)
    m.box((0.12, 0.08, 0.2), (0, 0.6, 1.04), "#f3ead6", "tail", turn=(18, 0, 0))
    add_clips(rig(m.build(), joints(0.82, -0.36, 0.46, 0.13, (0, -0.46, 1.08), (0, -0.7, 1.52))), 0.82, 0.4, graze=82)
    export(os.path.join(OUT, "deer.glb"))


def wolf():
    reset()
    m = Model("wolf")
    fur, dark, pale = "#6f7278", "#44464c", "#b9b7b0"
    m.box((0.3, 0.86, 0.34), (0, 0.08, 0.66), fur, "body", bevel=0.08)
    m.box((0.36, 0.4, 0.42), (0, -0.28, 0.69), fur, "body", bevel=0.1)
    m.box((0.2, 0.86, 0.08), (0, 0.05, 0.85), dark, "body", bevel=0.03)
    m.box((0.27, 0.3, 0.3), (0, -0.53, 0.8), fur, "neck", bevel=0.07)
    m.box((0.24, 0.26, 0.23), (0, -0.74, 0.88), fur, "head", bevel=0.05)
    m.box((0.12, 0.24, 0.1), (0, -0.95, 0.84), pale, "head", bevel=0.02)
    m.box((0.05, 0.03, 0.04), (0, -1.07, 0.88), "#111113", "head", bevel=0)
    for x in (1, -1):
        m.tube(0.05, 0.14, (x * 0.08, -0.7, 1.05), dark, "head", sides=4, taper=0.1)
        m.box((0.05, 0.02, 0.03), (x * 0.075, -0.872, 0.92), "#f2c84b", "head", bevel=0)
    for name, x, y in (("FL", 0.12, -0.32), ("FR", -0.12, -0.32), ("BL", 0.12, 0.42), ("BR", -0.12, 0.42)):
        m.box((0.12, 0.17, 0.3), (x, y, 0.5), fur, f"leg_{name}")
        m.box((0.08, 0.09, 0.36), (x, y, 0.18), dark, f"leg_{name}", bevel=0.02)
        m.box((0.09, 0.14, 0.05), (x, y - 0.03, 0.025), dark, f"leg_{name}", bevel=0.01)
    m.tube(0.075, 0.5, (0, 0.68, 0.56), dark, "tail", turn=(-140, 0, 0), sides=6, taper=0.5)
    add_clips(rig(m.build(), joints(0.56, -0.32, 0.42, 0.12, (0, -0.42, 0.76), (0, -0.64, 0.86))), 0.56, 0.34, graze=20, stretch=1.1)
    export(os.path.join(OUT, "wolf.glb"))


def bear():
    reset()
    m = Model("bear")
    fur, dark = "#4f3624", "#38261a"
    m.box((0.86, 1.5, 0.86), (0, 0.15, 0.98), fur, "body", bevel=0.24)
    m.box((0.7, 0.6, 0.4), (0, -0.42, 1.4), fur, "body", bevel=0.16)
    m.box((0.6, 0.46, 0.6), (0, -0.82, 1.12), fur, "neck", bevel=0.16)
    m.box((0.46, 0.42, 0.42), (0, -1.12, 1.16), fur, "head", bevel=0.12)
    m.box((0.24, 0.26, 0.2), (0, -1.4, 1.08), "#8a6a48", "head", bevel=0.05)
    m.box((0.1, 0.05, 0.07), (0, -1.54, 1.14), "#141010", "head", bevel=0.01)
    for x in (1, -1):
        m.ball((0.16, 0.08, 0.16), (x * 0.2, -1.04, 1.4), dark, "head")
        m.box((0.04, 0.02, 0.05), (x * 0.12, -1.332, 1.24), "#0f0c0b", "head", bevel=0)
    for name, x, y in (("FL", 0.28, -0.42), ("FR", -0.28, -0.42), ("BL", 0.28, 0.66), ("BR", -0.28, 0.66)):
        m.box((0.32, 0.38, 0.74), (x, y, 0.42), dark, f"leg_{name}", bevel=0.1)
        m.box((0.32, 0.44, 0.14), (x, y - 0.06, 0.07), dark, f"leg_{name}", bevel=0.04)
        for i in (-1, 0, 1):
            m.tube(0.022, 0.12, (x + i * 0.09, y - 0.32, 0.06), "#d8cfb8", f"leg_{name}", turn=(80, 0, 0), sides=4, taper=0.2)
    m.ball((0.16, 0.16, 0.16), (0, 0.92, 1.1), dark, "tail")
    add_clips(rig(m.build(), joints(0.72, -0.42, 0.66, 0.28, (0, -0.65, 1.15), (0, -0.96, 1.15))), 0.72, 0.9, graze=34, stretch=0.8, rear=True)
    export(os.path.join(OUT, "bear.glb"))


def rabbit():
    reset()
    m = Model("rabbit")
    fur = "#9a8468"
    m.box((0.17, 0.32, 0.2), (0, 0.04, 0.2), fur, "body", bevel=0.06)
    m.box((0.1, 0.08, 0.1), (0, -0.12, 0.26), fur, "neck", bevel=0.02)
    m.box((0.13, 0.17, 0.14), (0, -0.2, 0.32), fur, "head", bevel=0.04)
    for x in (1, -1):
        m.box((0.04, 0.03, 0.2), (x * 0.04, -0.15, 0.47), "#b59c7c", "head", turn=(-14, x * 8, 0), bevel=0.01)
        m.box((0.01, 0.03, 0.03), (x * 0.066, -0.23, 0.35), "#141010", "head", bevel=0)
    for name, x, y, length in (("FL", 0.05, -0.08, 0.1), ("FR", -0.05, -0.08, 0.1), ("BL", 0.07, 0.12, 0.2), ("BR", -0.07, 0.12, 0.2)):
        m.box((0.05, length, 0.12), (x, y - length * 0.2, 0.06), fur, f"leg_{name}", bevel=0.015)
    m.ball((0.1, 0.1, 0.1), (0, 0.22, 0.22), "#f3ead6", "tail")
    add_clips(rig(m.build(), joints(0.14, -0.08, 0.12, 0.06, (0, -0.08, 0.24), (0, -0.14, 0.28))), 0.14, 0.2, graze=24)
    export(os.path.join(OUT, "rabbit.glb"))


def ox():
    reset()
    m = Model("ox")
    hide, dark = "#c9b08a", "#8a6a4a"
    m.box((0.66, 1.62, 0.76), (0, 0.1, 1.08), hide, "body", bevel=0.16)
    m.box((0.68, 0.6, 0.5), (0, 0.5, 1.12), "#a3734a", "body", bevel=0.14)
    m.box((0.42, 0.44, 0.5), (0, -0.86, 1.18), hide, "neck", bevel=0.1)
    m.box((0.32, 0.5, 0.34), (0, -1.2, 1.24), hide, "head", bevel=0.07, turn=(18, 0, 0))
    m.box((0.24, 0.12, 0.2), (0, -1.47, 1.14), "#d8b9a0", "head", bevel=0.04)
    for x in (1, -1):
        m.tube(0.045, 0.34, (x * 0.3, -1.04, 1.46), "#e6dcc4", "head", turn=(0, x * 66, 0), sides=6, taper=0.6)
        m.tube(0.028, 0.18, (x * 0.46, -1.06, 1.6), "#4a3d30", "head", turn=(0, x * 14, 0), sides=6, taper=0.2)
        m.box((0.18, 0.04, 0.09), (x * 0.24, -1.0, 1.32), dark, "head", turn=(0, x * 16, 0), bevel=0.01)
        m.box((0.02, 0.05, 0.05), (x * 0.165, -1.24, 1.32), "#141010", "head", bevel=0)
    for name, x, y in (("FL", 0.22, -0.52), ("FR", -0.22, -0.52), ("BL", 0.22, 0.74), ("BR", -0.22, 0.74)):
        m.box((0.2, 0.26, 0.4), (x, y, 0.62), hide, f"leg_{name}", bevel=0.05)
        m.box((0.13, 0.15, 0.44), (x, y, 0.24), dark, f"leg_{name}")
    m.tube(0.03, 0.7, (0, 0.98, 1.0), dark, "tail", turn=(12, 0, 0), sides=5)
    add_clips(rig(m.build(), joints(0.8, -0.52, 0.74, 0.22, (0, -0.7, 1.2), (0, -0.98, 1.3))), 0.8, 0.7, graze=30)
    export(os.path.join(OUT, "ox.glb"))


def snake():
    reset()
    m = Model("snake")
    points = []
    for i in range(46):  # coiled up, with the head raised and the rattle in the middle
        t = i / 45
        a = t * 4.6 * math.pi
        r = 0.1 + 0.2 * t
        points.append((r * math.cos(a), r * math.sin(a), 0.12 - 0.07 * t))
    for i, (p, q) in enumerate(zip(points, points[1:])):
        middle = [(a + b) / 2 for a, b in zip(p, q)]
        yaw = math.degrees(math.atan2(q[1] - p[1], q[0] - p[0]))
        m.box((0.085, 0.075, 0.07), middle, "#5b4426" if i % 5 == 0 else "#b59a62", None, turn=(0, 0, yaw), bevel=0.02)
    for i in range(6):
        m.box((0.075, 0.075, 0.07), (0, -0.3 - 0.012 * i * i * 0.3, 0.1 + i * 0.052), "#b59a62", None, bevel=0.02)
    m.box((0.12, 0.17, 0.07), (0, -0.46, 0.4), "#a08650", None, bevel=0.025)
    for x in (1, -1):
        m.box((0.02, 0.03, 0.025), (x * 0.058, -0.48, 0.42), "#1a1a10", None, bevel=0)
    m.box((0.015, 0.1, 0.008), (0, -0.58, 0.39), "#c22a2a", None, bevel=0)
    m.tube(0.03, 0.2, (0, 0.02, 0.24), "#e6d8a8", None, sides=6, taper=0.3)
    m.build()
    export(os.path.join(OUT, "snake.glb"))


for make in (bison, deer, wolf, bear, rabbit, ox, snake):
    make()
