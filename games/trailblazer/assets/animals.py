"""Builds the animals: see `beast.py` in tools/blender. The snake, which has no legs, is made here.

`STRIDES` in the game's figure.ts has to agree with the strides here.
"""

import math
import os
import sys

from beast import Beast, Eye, Leg, Painted, add_death, add_gaits, blended, patchy, shag, tuft, wave
from mathutils import Vector
from modeling import animate, export, reset, rig
from shrink import shrink
from skin import Skin, mix, shade

OUT = sys.argv[sys.argv.index("--") + 1]


def save(name):
    path = os.path.join(OUT, f"{name}.glb")
    export(path)
    shrink(path)


def add_idle(rig_obj, beast, *, graze, chew=8.0, deep=0.0):
    """Grazes, chews, and has a look around. `graze` is how far neck and head go down."""
    neck, head = graze
    down = {"neck": (neck, 0, 0), "head": (head, 0, 0), "chest": deep}
    keys = [(0, beast.pose())]
    for i in range(7):
        side = 6 * wave(i / 6)
        bite = {"jaw": (chew if i % 2 else 1, 0, 0), "neck": (neck, side, 0), "tail": (0, 0, 18 * wave(i / 3, 0.1)), "tip": (0, 0, 24 * wave(i / 3))}
        flick = {"ear_L": (0, 0, 24 if i == 2 else 0), "ear_R": (0, 0, -24 if i == 5 else 0)}
        keys.append((0.13 + i * 0.07, beast.pose(**{**down, **bite, **flick})))
    for i in range(5):
        look = {"neck": (0, 16 if i < 3 else -10, 0), "head": (0, 14 if i < 3 else -12, 0), "jaw": (chew if i % 2 else 1, 0, 3 * wave(i / 4))}
        keys.append((0.68 + i * 0.06, beast.pose(**look, lids=58 if i == 2 else 0, ear_L=(0, 0, 20 if i == 1 else 0))))
    animate(rig_obj, "idle", 120, keys, loop=True)


def add_bite(rig_obj, beast):
    """Lands at 45% of its length, where the game starts it."""
    tall = beast.front.joints[0][1]
    animate(rig_obj, "attack", 24, [
        (0, beast.pose()),
        (0.2, beast.pose(body=-3, up=-0.14 * tall, ahead=-0.12, neck=(14, 0, 0), head=(-10, 0, 0), jaw=(16, 0, 0), ear_L=(40, 0, 0), ear_R=(40, 0, 0))),
        (0.36, beast.pose(body=-14, chest=-4, up=0.06, ahead=0.22, feet={"FL": (0.3, 0.25, 40), "FR": (0.24, 0.2, 40)}, neck=(-12, 0, 0),
                          head=(-16, 0, 0), jaw=(48, 0, 0), ear_L=(50, 0, 0), ear_R=(50, 0, 0))),
        (0.45, beast.pose(body=-4, ahead=0.26, feet={"FL": (0.3, 0, 0), "FR": (0.22, 0, 0)}, neck=(8, 0, 0), head=(4, 0, 0), jaw=(4, 0, 0))),
        (0.58, beast.pose(ahead=0.2, feet={"FL": (0.2, 0, 0), "FR": (0.15, 0, 0)}, neck=(14, 26, 0), head=(4, 10, 24), jaw=(8, 0, 0))),
        (0.72, beast.pose(ahead=0.12, neck=(14, -26, 0), head=(4, -10, -24), jaw=(8, 0, 0))),
        (1, beast.pose()),
    ])  # fmt: skip


# ---- Bison ----


def bison():
    fur, light, dark, wool = "#7a5233", "#9a6c44", "#40291d", "#543624"

    def paint(p):
        tone = blended(light, fur, (0.55 - p.y) / 0.5 + 0.35 * patchy(p, 0.35))
        tone = blended(tone, wool, (-0.25 - p.y) / 0.25 + (0.95 - p.z) * 1.6 if p.y < 0.1 else (0.72 - p.z) * 4)
        return blended(tone, dark, (0.5 - p.z) * 5)

    trunk = [(1.06, 1.14, 0.08, 0.12), (1.0, 1.13, 0.22, 0.27), (0.84, 1.12, 0.31, 0.36), (0.5, 1.08, 0.37, 0.4), (0.15, 1.08, 0.42, 0.46),
             (-0.15, 1.15, 0.45, 0.56), (-0.42, 1.24, 0.45, 0.65), (-0.62, 1.25, 0.41, 0.65), (-0.8, 1.2, 0.32, 0.52), (-0.94, 1.14, 0.16, 0.3)]  # fmt: skip

    def mane(beast, skin, rng):
        cape = lambda y: mix("chest", "neck", (-0.7 - y) / 0.5)  # noqa: E731
        shag(skin, trunk[5:], rng, 230, (0, 0.55, -0.8), 0.17, 0.055, paint, cape, (0, 150))
        shag(skin, [(-0.72, 1.24, 0.33, 0.5), (-1.12, 1.16, 0.26, 0.36)], rng, 60, (0, 0.35, -0.9), 0.2, 0.05, paint, cape, (0, 170))
        # Trousers on the front legs.
        for side in (1, -1):
            for i in range(16):
                a = i / 16 * 2 * math.pi
                out = Vector((math.cos(a), math.sin(a), 0))
                at = Vector((side * 0.27, -0.55, 0.66 - 0.1 * (i % 2))) + out * 0.13
                tuft(skin, at, (0, 0, -1), out, 0.2, 0.05, wool, {f"leg_F{'L' if side > 0 else 'R'}": 1})
        for i in range(7):
            a = i / 7 * 2 * math.pi
            out = Vector((math.cos(a), math.sin(a), 0))
            tuft(skin, Vector((0, 1.2, 0.68)) + out * 0.02, out * 0.22 + Vector((0, 0.1, -1)), out, 0.24, 0.035, dark, {"tip": 1})

    def crown(_beast, skin, rng):
        on = {"head": 1}
        for x in (1, -1):
            path = [(x * 0.15, 0.0, 0.12), (x * 0.27, 0.0, 0.16), (x * 0.34, -0.01, 0.25), (x * 0.32, -0.03, 0.36)]
            skin.tube(path, [0.055, 0.052, 0.036, 0.006], lambda row, _c: ["#3a3028", "#5d5040", "#2a221c"][row], on, 9)
        curls = lambda p: "#5a3a26" if p.y > -0.2 else dark  # noqa: E731
        shag(skin, [(0.12, 0.02, 0.17, 0.17), (-0.2, 0.04, 0.17, 0.16)], rng, 60, (0, -0.75, -0.3), 0.12, 0.04, curls, on, (0, 95))
        # The beard.
        for i in range(26):
            d, x = rng.uniform(0.02, 0.32), rng.uniform(-0.07, 0.07)
            tuft(skin, (x, -d, -0.17), (0, 0.55, -1), Vector((x * 8, -0.5, 0)).normalized(), rng.uniform(0.16, 0.28), 0.04, dark, {"jaw": 1})

    beast = Beast(
        trunk=trunk,
        neck=[(-0.66, 1.22, 0.32, 0.46), (-0.86, 1.2, 0.29, 0.42), (-1.02, 1.16, 0.23, 0.33), (-1.12, 1.13, 0.17, 0.22)],
        pivot=(-1.02, 1.16), droop=52,
        head=[(-0.12, 0.0, 0.12, 0.12), (-0.02, 0.02, 0.2, 0.19), (0.12, 0.03, 0.22, 0.19), (0.25, 0.01, 0.19, 0.16), (0.36, 0.0, 0.155, 0.135),
              (0.45, -0.01, 0.16, 0.125), (0.51, -0.015, 0.11, 0.085)],  # fmt: skip
        jaw=[(0.02, -0.14, 0.13, 0.05), (0.2, -0.155, 0.13, 0.05), (0.37, -0.15, 0.12, 0.04), (0.48, -0.13, 0.095, 0.028)],
        front=Leg(0.27, [(-0.55, 1.05), (-0.46, 0.74), (-0.52, 0.42), (-0.5, 0.13), (-0.56, 0)], 0.17, 0.95),
        hind=Leg(0.24, [(0.72, 1.12), (0.6, 0.76), (0.88, 0.46), (0.82, 0.13), (0.76, 0)], 0.16, 0.95),
        eye=Eye(0.192, 0.19, 0.05, 0.046, 62, "#6b3c1a", 0.55, 0.35),
        paint=paint, face=lambda p: blended(wool, "#33211a", (-0.3 - p.y) * 5),
        ear={"at": (0.18, 0.02, 0.05), "way": (1, 0.35, -0.15), "open": (0.2, -1, 0.1), "long": 0.17, "wide": 0.055, "color": fur, "inner": "#6b4a3c"},
        tail=[(1.02, 1.28, 0.035), (1.1, 1.2, 0.03), (1.17, 1.02, 0.024), (1.19, 0.85, 0.02), (1.2, 0.68, 0.02)],
        nose=(0.085, 0.035, 0.05), extras=mane, head_extras=crown,
    )  # fmt: skip
    rig_obj = beast.build("bison")
    add_idle(rig_obj, beast, graze=(26, 4), deep=3)
    add_gaits(rig_obj, beast, stride=1.3, heavy=1.2)
    add_death(rig_obj, beast)


# ---- Ox ----


def ox():
    hide, patch, dark = "#dcc6a2", "#9a6238", "#6b4a34"

    def paint(p):
        tone = blended(hide, patch, (patchy(p, 0.42, 3.3) - 0.56) * 9)
        tone = blended(tone, "#efe2c8", (0.78 - p.z) * 5 if abs(p.y) < 0.5 else 0)
        return blended(tone, dark, (0.36 - p.z) * 5)

    def horns(_beast, skin, rng):
        on = {"head": 1}
        for x in (1, -1):
            path = [(x * 0.09, 0.02, 0.1), (x * 0.22, 0.02, 0.15), (x * 0.36, 0.0, 0.17), (x * 0.46, -0.05, 0.25), (x * 0.5, -0.08, 0.36)]
            skin.tube(path, [0.045, 0.043, 0.036, 0.024, 0.004], lambda row, _c: ["#8d7a5c", "#e8dcc0", "#e0d2b2", "#3d3128"][row], on, 9)
        for i in range(16):
            x = rng.uniform(-0.07, 0.07)
            tuft(skin, (x, 0.0 - rng.random() * 0.07, 0.135), (x * 4, -1, -0.25), (0, -0.2, 1), 0.12, 0.028, patch, on)

    def rest(_beast, skin, _rng):
        # A dewlap, a brush at the end of the tail.
        rows = [[skin.point((x, y, z - drop * (1 - abs(x) / 0.05)), {"chest": 1 - t, "neck": t}) for x in (-0.05, -0.02, 0, 0.02, 0.05)]
                for y, z, drop, t in ((-0.5, 0.8, 0.02, 0), (-0.62, 0.86, 0.06, 0.2), (-0.74, 0.98, 0.09, 0.6), (-0.86, 1.1, 0.05, 1))]  # fmt: skip
        skin.grid(rows, shade(hide, 0.92), closed=False)
        for i in range(7):
            a = i / 7 * 2 * math.pi
            out = Vector((math.cos(a), math.sin(a), 0))
            tuft(skin, Vector((0, 1.13, 0.56)) + out * 0.02, out * 0.22 + Vector((0, 0.05, -1)), out, 0.24, 0.03, dark, {"tip": 1})

    beast = Beast(
        trunk=[(1.02, 1.18, 0.08, 0.12), (0.97, 1.17, 0.2, 0.24), (0.84, 1.15, 0.29, 0.32), (0.6, 1.1, 0.31, 0.36), (0.25, 1.05, 0.36, 0.41),
               (-0.1, 1.05, 0.37, 0.42), (-0.4, 1.1, 0.32, 0.4), (-0.6, 1.12, 0.27, 0.37), (-0.74, 1.12, 0.18, 0.27), (-0.8, 1.12, 0.08, 0.14)],
        neck=[(-0.5, 1.18, 0.23, 0.32), (-0.74, 1.24, 0.185, 0.25), (-0.92, 1.33, 0.15, 0.19), (-1.03, 1.38, 0.115, 0.13)],
        pivot=(-0.97, 1.38), droop=36,
        head=[(-0.09, 0.0, 0.08, 0.08), (-0.02, 0.02, 0.13, 0.125), (0.1, 0.02, 0.15, 0.135), (0.22, 0.0, 0.125, 0.11), (0.36, -0.015, 0.1, 0.085),
              (0.47, -0.02, 0.115, 0.085), (0.53, -0.025, 0.08, 0.06)],
        jaw=[(0.02, -0.095, 0.095, 0.04), (0.18, -0.11, 0.085, 0.036), (0.36, -0.103, 0.08, 0.028), (0.49, -0.092, 0.078, 0.022)],
        front=Leg(0.2, [(-0.5, 1.05), (-0.4, 0.76), (-0.46, 0.44), (-0.44, 0.13), (-0.5, 0)], 0.135, 1.0),
        hind=Leg(0.19, [(0.68, 1.14), (0.56, 0.76), (0.83, 0.48), (0.77, 0.13), (0.71, 0)], 0.135, 1.0),
        eye=Eye(0.125, 0.15, 0.045, 0.04, 62, "#4a2c18", 0.6, 0.45),
        paint=paint, face=lambda p: blended(blended(hide, patch, (abs(p.x) - 0.035) * 14), "#e8cdb4", (-0.38 - p.y) * 10),
        ear={"at": (0.12, 0.0, 0.05), "way": (1, 0.25, -0.12), "open": (0.2, -1, 0), "long": 0.22, "wide": 0.062, "color": patch, "inner": "#d8a898"},
        tail=[(0.98, 1.36, 0.032), (1.06, 1.24, 0.028), (1.11, 1.0, 0.02), (1.12, 0.78, 0.016), (1.13, 0.56, 0.016)],
        nose=(0.075, 0.03, 0.045), nose_color="#c89a8c", foot_color="#33261d", extras=rest, head_extras=horns, seed=4,
    )  # fmt: skip
    rig_obj = beast.build("ox")
    add_idle(rig_obj, beast, graze=(14, 12), chew=11)
    add_gaits(rig_obj, beast, stride=1.5)
    add_death(rig_obj, beast)


# ---- Deer ----


def deer():
    coat, back, cream = "#b0743f", "#7f4f2a", "#ecdcba"

    def paint(p):
        tone = blended(coat, back, (p.z - 1.08) * 8 if p.y > -0.5 else (p.y + 0.5) * 3 + 0.4)
        tone = blended(tone, cream, (0.83 - p.z) * 11 if abs(p.x) < 0.13 and p.z > 0.66 and -0.4 < p.y < 0.4 else 0)
        tone = blended(tone, cream, (p.y - 0.5) * 14)
        # The throat.
        tone = blended(tone, cream, (-0.42 * p.z - p.y - 0.13) * 14 if p.z > 1.2 else 0)
        return blended(tone, back, (0.5 - p.z) * 2.2)

    def antlers(_beast, skin, _rng):
        on = {"head": 1}
        horn = lambda row, _c: ["#6d5236", "#a88a5e", "#cdb58a", "#efe3c4"][min(row, 3)]  # noqa: E731
        for x in (1, -1):
            beam = [(0.035, 0.01, 0.09), (0.09, 0.05, 0.2), (0.19, 0.05, 0.32), (0.25, -0.03, 0.44), (0.22, -0.12, 0.53)]
            skin.tube([(x * a, b, c) for a, b, c in beam], [0.02, 0.018, 0.016, 0.012, 0.002], horn, on, 7)
            for foot, tip in ((beam[1], (0.09, -0.08, 0.3)), (beam[2], (0.17, -0.06, 0.45)), (beam[3], (0.31, 0.0, 0.54))):
                half = [(p + q) / 2 + (0.015 if i == 2 else 0) for i, (p, q) in enumerate(zip(foot, tip))]
                skin.tube([(x * p[0], p[1], p[2]) for p in (foot, half, tip)], [0.014, 0.011, 0.002], lambda row, c: horn(row + 2, c), on, 6)

    def scut(_beast, skin, _rng):
        for i in range(5):
            tuft(skin, ((i - 2) * 0.02, 0.6, 1.02), ((i - 2) * 0.1, 0.35, -1), (0, 1, 0.2), 0.13, 0.03, "#f6efe0", {"tail": 1})

    beast = Beast(
        trunk=[(0.57, 1.02, 0.04, 0.06), (0.53, 1.01, 0.12, 0.14), (0.42, 1.0, 0.165, 0.19), (0.2, 0.97, 0.165, 0.185), (-0.02, 0.95, 0.18, 0.2),
               (-0.22, 0.95, 0.185, 0.22), (-0.38, 0.97, 0.16, 0.22), (-0.48, 1.0, 0.115, 0.17), (-0.54, 1.03, 0.05, 0.08)],
        neck=[(-0.34, 1.02, 0.125, 0.18), (-0.47, 1.14, 0.1, 0.14), (-0.57, 1.28, 0.078, 0.105), (-0.63, 1.42, 0.07, 0.085), (-0.68, 1.52, 0.06, 0.065)],
        pivot=(-0.65, 1.5), droop=24, head_size=1.15,
        head=[(-0.065, 0.01, 0.045, 0.045), (-0.02, 0.025, 0.078, 0.078), (0.05, 0.028, 0.092, 0.084), (0.12, 0.008, 0.07, 0.064), (0.2, -0.008, 0.048, 0.045),
              (0.27, -0.015, 0.046, 0.038), (0.305, -0.017, 0.03, 0.026)],
        jaw=[(0.0, -0.045, 0.05, 0.026), (0.1, -0.048, 0.044, 0.022), (0.2, -0.047, 0.036, 0.015), (0.28, -0.045, 0.028, 0.012)],
        front=Leg(0.1, [(-0.34, 0.93), (-0.27, 0.72), (-0.31, 0.42), (-0.3, 0.1), (-0.345, 0)], 0.074, 0.82),
        hind=Leg(0.1, [(0.36, 1.0), (0.25, 0.7), (0.47, 0.44), (0.42, 0.1), (0.375, 0)], 0.078, 0.8),
        eye=Eye(0.074, 0.07, 0.04, 0.03, 60, "#2e1a10", 0.72, 0.18),
        paint=paint, face=lambda p: blended(blended(coat, back, (p.z - 0.05) * 14), cream, max((-0.2 - p.y) * 9, (-0.02 - p.z) * 26)),
        ear={"at": (0.06, -0.01, 0.07), "way": (1, 0.25, 0.62), "open": (0.25, -1, 0.1), "long": 0.19, "wide": 0.05, "color": coat, "inner": "#ecd2c0"},
        tail=[(0.55, 1.1, 0.03), (0.6, 1.05, 0.04), (0.63, 0.98, 0.034), (0.64, 0.9, 0.008)],
        tail_paint=lambda p: back, nose=(0.026, 0.016, 0.018), extras=scut, head_extras=antlers, seed=2,
    )  # fmt: skip
    rig_obj = beast.build("deer")
    add_idle(rig_obj, beast, graze=(102, -40), chew=9, deep=12)
    add_gaits(rig_obj, beast, stride=1.2)
    add_death(rig_obj, beast)


# ---- Wolf ----


def wolf():
    fur, dark, pale = "#777a80", "#3c3e45", "#cfcabd"

    def paint(p):
        tone = blended(fur, dark, (p.z - 0.74 + 0.1 * patchy(p, 0.12)) * 9)
        tone = blended(tone, pale, (0.6 - p.z) * 8 if p.z > 0.36 else 0.65)
        return blended(tone, pale, (-0.46 - p.y + (0.72 - p.z)) * 3 if p.y < -0.3 and p.z > 0.4 else 0)

    trunk = [(0.53, 0.68, 0.035, 0.05), (0.49, 0.67, 0.09, 0.11), (0.36, 0.665, 0.125, 0.145), (0.12, 0.665, 0.115, 0.14), (-0.08, 0.655, 0.135, 0.175),
             (-0.26, 0.655, 0.15, 0.205), (-0.4, 0.68, 0.125, 0.18), (-0.48, 0.7, 0.06, 0.1)]  # fmt: skip

    def ruff(_beast, skin, rng):
        shag(skin, [(-0.32, 0.72, 0.145, 0.19), (-0.58, 0.88, 0.115, 0.13)], rng, 80, (0, 0.8, -0.55), 0.13, 0.03, paint, lambda y: mix("chest", "neck", (-0.3 - y) / 0.18), (0, 180))
        shag(skin, trunk[1:6], rng, 60, (0, 1, -0.2), 0.12, 0.028, paint, lambda y: mix("body", "chest", 0.5 - y * 2.4), (0, 60))
        shag(skin, trunk[1:6], rng, 26, (0, 0.6, -0.8), 0.1, 0.028, paint, lambda y: mix("body", "chest", 0.5 - y * 2.4), (125, 180))
        # A bushy tail.
        for i in range(34):
            f = i / 34
            a = rng.uniform(0, 2 * math.pi)
            at = Vector((0, 0.53 + 0.17 * f, 0.7 - 0.38 * f))
            out = Vector((math.cos(a), math.sin(a), 0.2)).normalized()
            tuft(skin, at + out * 0.045, (0, 0.35, -1), out, 0.13, 0.03, dark if f > 0.7 or out.y > 0.3 else fur, mix("tail", "tip", 2 * f - 0.5))

    def cheeks(_beast, skin, rng):
        for x in (1, -1):
            for i in range(9):
                a = 0.3 + 0.27 * i
                out = Vector((x * math.sin(a), -0.1, math.cos(a))).normalized()
                tuft(skin, Vector((x * 0.09 * math.sin(a), 0.0, 0.01 + 0.085 * math.cos(a))), out * 0.7 + Vector((0, 0.8, -0.2)), Vector((0, -1, 0)) + out,
                     rng.uniform(0.08, 0.12), 0.025, pale if i > 4 else fur, {"head": 1})  # fmt: skip
            # An angry brow.
            skin.tube([(x * 0.018, -0.118, 0.052), (x * 0.05, -0.115, 0.075), (x * 0.088, -0.075, 0.088)], [0.012, 0.016, 0.006], dark, {"head": 1}, 6)

    beast = Beast(
        trunk=trunk,
        neck=[(-0.3, 0.72, 0.125, 0.175), (-0.43, 0.81, 0.11, 0.14), (-0.54, 0.88, 0.095, 0.11), (-0.62, 0.92, 0.075, 0.08)],
        pivot=(-0.57, 0.91), droop=14, head_size=1.18,
        head=[(-0.07, 0.0, 0.055, 0.055), (-0.02, 0.015, 0.09, 0.085), (0.05, 0.018, 0.1, 0.083), (0.11, 0.0, 0.07, 0.06), (0.17, -0.008, 0.045, 0.04),
              (0.25, -0.012, 0.04, 0.032), (0.285, -0.013, 0.026, 0.022)],
        jaw=[(0.02, -0.043, 0.055, 0.022), (0.1, -0.052, 0.045, 0.018), (0.18, -0.052, 0.034, 0.014), (0.25, -0.05, 0.022, 0.01)],
        front=Leg(0.095, [(-0.28, 0.62), (-0.22, 0.45), (-0.25, 0.22), (-0.26, 0.075), (-0.33, 0)], 0.066, 0.95),
        hind=Leg(0.09, [(0.36, 0.68), (0.27, 0.44), (0.45, 0.25), (0.4, 0.07), (0.33, 0)], 0.066, 0.95),
        eye=Eye(0.05, 0.085, 0.042, 0.023, 24, "#f0b92e", 0.32, 0.45),
        paint=paint, face=lambda p: blended(blended(fur, dark, (p.z - 0.05) * 16), pale, max((-0.005 - p.z) * 34, (-0.13 - p.y) * 5 if abs(p.x) > 0.018 else 0)),
        ear={"at": (0.055, -0.01, 0.075), "way": (0.32, 0.05, 1), "open": (0.35, -1, 0), "long": 0.115, "wide": 0.04, "color": dark, "inner": "#b89a90",
             "profile": ((-0.1, 1.0), (0.2, 0.98), (0.5, 0.75), (0.8, 0.36), (1, 0.03))},
        tail=[(0.5, 0.74, 0.03), (0.57, 0.66, 0.05), (0.64, 0.54, 0.06), (0.69, 0.42, 0.055), (0.72, 0.3, 0.01)],
        tail_paint=lambda p: blended(fur, dark, (0.5 - p.z) * 6), nose=(0.024, 0.017, 0.018),
        foot="paw", foot_color="#26231f", fangs=0.038, extras=ruff, head_extras=cheeks, seed=3,
    )  # fmt: skip
    rig_obj = beast.build("wolf")
    pant = lambda i: {"jaw": (16 if i % 2 else 10, 0, 0), "tongue": (-6 if i % 2 else -2, 0, 0)}  # noqa: E731
    keys = [(i / 16, beast.pose(neck=(6 + 10 * wave(i / 16), 18 * wave(i / 16), 0), head=(0, 12 * wave(i / 16, 0.08), 0), chest=wave(i / 8),
                                tail=(0, 0, 14 * wave(i / 8)), tip=(0, 0, 16 * wave(i / 8, -0.1)), lids=60 if i == 11 else 0,
                                ear_L=(0, 0, 22 if i == 5 else 0), ear_R=(26 if i == 12 else 0, 0, 0), **pant(i))) for i in range(16)]  # fmt: skip
    animate(rig_obj, "idle", 90, keys, loop=True)
    add_gaits(rig_obj, beast, stride=1.5, trot=True)
    add_bite(rig_obj, beast)
    add_death(rig_obj, beast)


# ---- Bear ----


def bear():
    fur, dark, tan = "#7d5535", "#553927", "#bd9162"

    def paint(p):
        tone = blended(fur, "#a3754c", (p.z - 1.2 + 0.25 * patchy(p, 0.25)) * 3.2)
        return blended(tone, dark, (0.72 - p.z) * 2.6 + 0.25 * patchy(p, 0.2, 5) - 0.1)

    trunk = [(0.93, 1.0, 0.1, 0.12), (0.87, 0.99, 0.27, 0.28), (0.7, 0.98, 0.37, 0.38), (0.35, 0.94, 0.42, 0.42), (0.0, 0.94, 0.42, 0.43),
             (-0.3, 1.03, 0.4, 0.48), (-0.5, 1.08, 0.36, 0.47), (-0.66, 1.08, 0.26, 0.36), (-0.75, 1.08, 0.1, 0.16)]  # fmt: skip

    def coat(_beast, skin, rng):
        share = lambda y: mix("body", "chest", 0.55 - y * 1.6)  # noqa: E731
        shag(skin, trunk[1:8], rng, 300, (0, 0.75, -0.65), 0.15, 0.05, paint, share, (0, 130))
        shag(skin, trunk[2:7], rng, 40, (0, 0.4, -0.9), 0.15, 0.05, paint, share, (130, 180))
        shag(skin, [(-0.55, 1.13, 0.3, 0.35), (-0.92, 1.19, 0.22, 0.24)], rng, 50, (0, 0.7, -0.65), 0.16, 0.045, paint, lambda y: mix("chest", "neck", (-0.5 - y) / 0.25), (0, 170))

    def scruff(_beast, skin, rng):
        for x in (1, -1):
            for i in range(8):
                a = 0.7 + 0.28 * i
                out = Vector((x * math.sin(a), -0.1, math.cos(a))).normalized()
                tuft(skin, Vector((x * 0.19 * math.sin(a), -0.02, 0.02 + 0.17 * math.cos(a))), out * 0.7 + Vector((0, 0.8, -0.3)), Vector((0, -1, 0)) + out,
                     rng.uniform(0.11, 0.17), 0.04, fur, {"head": 1})  # fmt: skip
            skin.tube([(x * 0.03, -0.195, 0.11), (x * 0.085, -0.195, 0.14), (x * 0.14, -0.14, 0.14)], [0.018, 0.026, 0.01], dark, {"head": 1}, 6)

    beast = Beast(
        trunk=trunk,
        neck=[(-0.48, 1.12, 0.3, 0.36), (-0.7, 1.15, 0.26, 0.3), (-0.86, 1.18, 0.21, 0.23), (-0.95, 1.19, 0.15, 0.16)],
        pivot=(-0.88, 1.18), droop=14, head_size=1.08,
        head=[(-0.1, 0.0, 0.12, 0.12), (-0.03, 0.02, 0.185, 0.17), (0.08, 0.03, 0.2, 0.175), (0.17, 0.005, 0.15, 0.125), (0.25, -0.03, 0.095, 0.08),
              (0.35, -0.04, 0.082, 0.064), (0.395, -0.042, 0.055, 0.045)],
        jaw=[(0.03, -0.1, 0.11, 0.045), (0.15, -0.115, 0.088, 0.036), (0.27, -0.115, 0.066, 0.026), (0.35, -0.112, 0.042, 0.018)],
        front=Leg(0.27, [(-0.42, 0.98), (-0.34, 0.66), (-0.4, 0.33), (-0.4, 0.13), (-0.55, 0)], 0.185, 1.25),
        hind=Leg(0.25, [(0.62, 0.95), (0.5, 0.6), (0.7, 0.32), (0.67, 0.13), (0.5, 0)], 0.19, 1.2),
        eye=Eye(0.082, 0.155, 0.075, 0.029, 26, "#6b3a16", 0.5, 0.4),
        paint=paint, face=lambda p: blended(blended(fur, "#a3754c", (p.z - 0.06) * 7), tan, (-0.19 - p.y) * 12),
        ear={"at": (0.13, -0.01, 0.15), "way": (0.55, 0.1, 1), "open": (0.2, -1, 0), "long": 0.115, "wide": 0.07, "color": fur, "inner": "#a8806a",
             "profile": ((-0.2, 0.85), (0.15, 1.0), (0.5, 1.0), (0.8, 0.75), (1, 0.3))},
        tail=[(0.88, 1.14, 0.06), (0.96, 1.12, 0.075), (1.02, 1.06, 0.06), (1.04, 1.0, 0.02)],
        nose=(0.045, 0.028, 0.032), foot="paw", foot_color="#d8cdb0", fangs=0.06, extras=coat, head_extras=scruff, seed=5,
    )  # fmt: skip
    rig_obj = beast.build("bear")
    # Sniffs the ground, then the air.
    keys = []
    for i in range(16):
        t = i / 16
        low = max(0, wave(t))
        high = max(0, -wave(t))
        keys.append((t, beast.pose(chest=3 * low, neck=(34 * low - 18 * high, 12 * wave(t * 2), 0), head=(10 * low - 16 * high + (4 if i % 2 else 0), 0, 0),
                                   jaw=(10 if i % 4 == 1 else 2, 0, 0), lids=56 if i == 14 else 0, tail=(0, 0, 12 * wave(t * 3)),
                                   ear_L=(0, 0, 18 if i == 4 else 0), ear_R=(0, 0, -18 if i == 10 else 0))))  # fmt: skip
    animate(rig_obj, "idle", 120, keys, loop=True)
    add_gaits(rig_obj, beast, stride=1.3, heavy=1.6)
    wild = {"jaw": (46, 0, 0), "lids": -14, "ear_L": (30, 0, 0), "ear_R": (30, 0, 0)}
    loose = {"FL": None, "FR": None}
    animate(rig_obj, "attack", 30, [
        (0, beast.pose()),
        (0.14, beast.pose(body=-20, up=0.1, feet=loose, neck=(8, 0, 0), leg_FL=(-20, 0, 0), leg_FR=(-20, 0, 0), foot_FL=(30, 0, 0), foot_FR=(30, 0, 0), **wild)),
        (0.3, beast.pose(body=-56, chest=-6, up=0.4, ahead=-0.28, feet=loose, neck=(34, 0, 0), head=(6, 0, 0), leg_FL=(-60, 0, 26), leg_FR=(-104, 0, -26),
                         shin_FL=(-20, 0, 0), shin_FR=(-26, 0, 0), toe_FL=(-30, 0, 0), toe_FR=(-30, 0, 0), **wild)),
        (0.45, beast.pose(body=-10, up=0.04, ahead=0.12, feet=loose, neck=(16, 0, 0), head=(-6, 0, 0), leg_FL=(-26, 0, 4), leg_FR=(-44, 0, 10), **wild)),
        (0.52, beast.pose(body=5, up=-0.08, ahead=0.12, feet={"FL": (0.2, 0, 0), "FR": (0.26, 0, 0)}, neck=(22, 0, 0), jaw=(20, 0, 0))),
        (0.7, beast.pose(ahead=0.06, neck=(10, -14, 0), head=(0, 0, -16), jaw=(30, 0, 0))),
        (1, beast.pose()),
    ])  # fmt: skip
    add_death(rig_obj, beast)


# ---- Rabbit ----


def rabbit():
    fur, back, pale = "#a88c68", "#7d6448", "#efe6d2"

    def paint(p):
        tone = blended(fur, back, (p.z - 0.2 + 0.05 * patchy(p, 0.04)) * 14)
        return blended(tone, pale, (0.11 - p.z) * 16 if abs(p.x) < 0.05 else (0.03 - p.z) * 20)

    def fluff(_beast, skin, rng):
        for i in range(22):
            a, b = rng.uniform(0, 2 * math.pi), rng.uniform(-0.6, 1.4)
            out = Vector((math.cos(a) * math.cos(b), max(-0.2, math.sin(a) * math.cos(b)), math.sin(b))).normalized()
            tuft(skin, Vector((0, 0.215, 0.19)) + out * 0.03, out + Vector((0, 0.4, 0.2)), Vector((out.z, 0, -out.x)).normalized(), 0.035, 0.014, "#fbf7ee", {"tail": 1})

    def whiskers(_beast, skin, _rng):
        on = {"head": 1}
        for x in (1, -1):
            skin.ball((x * 0.013, -0.092, -0.014), (0.016, 0.014, 0.013), pale, on, 7, 4)
            for i in range(3):
                z = -0.01 - 0.005 * i
                skin.tube([(x * 0.02, -0.095, z), (x * 0.075, -0.085, z + 0.012 - 0.012 * i)], [0.0012, 0.0006], "#f4f0e6", on, 3)
        # Teeth to be proud of.
        for x in (1, -1):
            skin.loft([((x * 0.0062, -0.098, z), (0.0056, 0, 0), (0, 0.003, 0), on) for z in (-0.018, -0.04)], "#fbf5de", 4, smooth=False)

    beast = Beast(
        trunk=[(0.2, 0.15, 0.025, 0.03), (0.18, 0.155, 0.06, 0.07), (0.12, 0.165, 0.085, 0.098), (0.05, 0.168, 0.085, 0.1), (-0.02, 0.165, 0.074, 0.088),
               (-0.08, 0.168, 0.06, 0.072), (-0.12, 0.18, 0.04, 0.05), (-0.135, 0.185, 0.015, 0.02)],
        neck=[(-0.06, 0.19, 0.055, 0.065), (-0.1, 0.225, 0.046, 0.052), (-0.13, 0.255, 0.034, 0.036)],
        pivot=(-0.12, 0.26), droop=14, head_size=1.35,
        head=[(-0.045, 0.0, 0.026, 0.026), (-0.02, 0.008, 0.046, 0.044), (0.02, 0.01, 0.054, 0.05), (0.06, 0.0, 0.043, 0.04), (0.088, -0.004, 0.03, 0.028), (0.1, -0.005, 0.016, 0.015)],
        jaw=[(0.01, -0.032, 0.03, 0.013), (0.05, -0.034, 0.026, 0.011), (0.085, -0.027, 0.018, 0.008)],
        front=Leg(0.04, [(-0.07, 0.145), (-0.055, 0.1), (-0.07, 0.055), (-0.075, 0.02), (-0.105, 0)], 0.026, 0.95),
        hind=Leg(0.062, [(0.1, 0.16), (0.03, 0.11), (0.135, 0.06), (0.05, 0.022), (-0.01, 0)], 0.042, 0.72),
        eye=Eye(0.044, 0.03, 0.016, 0.018, 64, "#3a1f12", 0.7, 0.12),
        paint=paint, face=lambda p: blended(blended(fur, back, (p.z - 0.02) * 26), pale, (-0.016 - p.z) * 50),
        ear={"at": (0.02, -0.015, 0.045), "way": (0.2, 0.28, 1), "open": (0.4, -1, 0), "long": 0.17, "wide": 0.024, "color": fur, "inner": "#e8b4a8",
             "profile": ((-0.08, 0.6), (0.15, 0.7), (0.45, 1.0), (0.75, 0.9), (0.93, 0.5), (1, 0.06))},
        tail=[(0.19, 0.18, 0.02), (0.21, 0.19, 0.034), (0.235, 0.2, 0.03), (0.25, 0.205, 0.006)], tail_paint=lambda _p: "#fbf7ee",
        nose=(0.009, 0.006, 0.007), nose_color="#d98a8a", foot="paw", foot_color="#5a4a3a", extras=fluff, head_extras=whiskers, seed=6,
    )  # fmt: skip
    rig_obj = beast.build("rabbit")
    keys = [(0, beast.pose())]
    for i in range(1, 8):  # nibbles
        keys.append((i * 0.055, beast.pose(neck=(30, 0, 0), head=(14 if i % 2 else 10, 0, 0), jaw=(12 if i % 2 else 0, 0, 0), ear_L=(-8, 0, 0), ear_R=(-8, 0, 0))))
    up = {"feet": {"FL": None, "FR": None}, "leg_FL": (-10, 0, 0), "leg_FR": (-10, 0, 0), "foot_FL": (50, 0, 0), "foot_FR": (50, 0, 0)}
    for i in range(7):  # sits up and listens
        ears = {"ear_L": (0, 50 * wave(i / 6), 0), "ear_R": (0, -40 * wave(i / 4), 0)}
        keys.append((0.5 + i * 0.06, beast.pose(body=-42, up=0.045, neck=(30, 16 * wave(i / 6), 0), head=(8 if i % 2 else 5, 0, 0), jaw=(5 if i % 2 else 0, 0, 0), **up, **ears)))
    animate(rig_obj, "idle", 120, keys, loop=True)
    add_gaits(rig_obj, beast, stride=0.6, hop=True)
    add_death(rig_obj, beast)


# ---- Snake ----


def snake():
    sand, brown, edge, belly = "#c2a468", "#5d4226", "#efe0b0", "#e8dcb4"
    joints = {
        "body": (None, (0, 0, 0.05)), "rattle": ("body", (0.02, 0.04, 0.12)), "neck": ("body", (0, -0.2, 0.1)), "bend": ("neck", (0, -0.24, 0.24)),
        "head": ("bend", (0, -0.3, 0.38)), "jaw": ("head", (0, -0.32, 0.372)), "tongue": ("jaw", (0, -0.44, 0.38)), "lids": ("head", (0, -0.4, 0.4)),
    }  # fmt: skip
    skin = Skin(joints)

    def lie(path, radii, weights):
        """A pipe with a pattern of diamonds along its back, seen from above or behind."""
        path = [Vector(p) for p in path]
        rows, marks, way_there = [], [], 0
        for i, (at, radius) in enumerate(zip(path, radii)):
            way = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
            if i:
                way_there += (at - path[i - 1]).length
            up = Vector((0, 0, 1)) if abs(way.z) < 0.75 else Vector((0, 1, 0))
            up = (up - way * up.dot(way)).normalized()
            side = way.cross(up)
            row = [skin.point(at + (up * math.cos(a) * 0.9 + side * math.sin(a)) * radius, weights[i]) for a in (2 * math.pi * j / 12 for j in range(12))]
            rows.append(row)
            marks.append(way_there)
        colors = {}
        for row, mark in zip(rows, marks):
            for j, vert in enumerate(row):
                off = min(j, 12 - j) / 6  # 0 on the back, 1 on the belly
                diamond = abs((mark / 0.13) % 1 - 0.5) * 2 + off * 1.7
                colors[vert] = belly if off > 0.7 else brown if diamond < 0.72 else edge if diamond < 1.0 else sand
        skin.grid(rows, colors, caps=(True, True))

    coil, sizes = [], []
    for i in range(112):
        t = i / 111
        a = 0.6 + t * 5.1 * math.pi
        r = 0.075 + 0.2 * t
        coil.append((r * math.cos(a), r * math.sin(a), 0.135 * (1 - t) ** 0.8 + 0.048))
        sizes.append(0.022 + 0.03 * min(1, t * 2.2))
    end = Vector(coil[-1])
    # From the end of the coil up to the head.
    neck = [end, end.lerp(Vector((0.05, -0.24, 0.06)), 0.6), Vector((0.03, -0.25, 0.1)), Vector((0.0, -0.21, 0.17)), Vector((0, -0.2, 0.24)),
            Vector((0, -0.225, 0.31)), Vector((0, -0.27, 0.365)), Vector((0, -0.32, 0.385))]  # fmt: skip
    path, radii, weights = [], [], []
    for i in range(22):
        f = i / 21 * (len(neck) - 1)
        j = min(int(f), len(neck) - 2)
        at = neck[j].lerp(neck[j + 1], f - j)
        path.append(at)
        radii.append(0.052 - 0.02 * i / 21)
        weights.append({"body": 1} if f < 2 else mix("body", "neck", f - 2) if f < 3 else mix("neck", "bend", f - 3.6) if f < 5 else mix("bend", "head", f - 5.4))
    lie(coil + path[1:], sizes + radii[1:], [{"body": 1}] * len(coil) + weights[1:])
    on, chin = {"head": 1}, {"jaw": 1}
    top = Painted(lambda p: brown if abs(abs(p.x) - 0.045) < 0.012 and p.y > -0.42 else blended(sand, "#8f7440", (p.z - 0.4) * 30))
    skin.loft([((0, y, z), (w, 0, 0), (0, 0, h), on) for y, z, w, h in ((-0.285, 0.388, 0.025, 0.02), (-0.32, 0.392, 0.05, 0.026), (-0.355, 0.394, 0.068, 0.03),
              (-0.4, 0.395, 0.058, 0.03), (-0.45, 0.39, 0.042, 0.022), (-0.485, 0.386, 0.028, 0.014))], top, 12, square=0.85)  # fmt: skip
    skin.loft([((0, y, z), (w, 0, 0), (0, 0, h), chin) for y, z, w, h in ((-0.32, 0.366, 0.045, 0.01), (-0.36, 0.363, 0.06, 0.012), (-0.42, 0.364, 0.045, 0.01),
              (-0.475, 0.368, 0.025, 0.006))], belly, 10)  # fmt: skip
    skin.loft([((0, y, 0.375), (w, 0, 0), (0, 0, 0.004), chin) for y, w in ((-0.33, 0.035), (-0.38, 0.048), (-0.46, 0.022))], "#a83a44", 8)
    for x in (1, -1):
        skin.tube([(x * 0.026, -0.445, 0.38), (x * 0.026, -0.455, 0.352), (x * 0.025, -0.44, 0.332)], [0.006, 0.004, 0.0005], "#f8f2dc", on, 5)
        at = Vector((x * 0.047, -0.405, 0.41))
        skin.ball(at, (0.017, 0.017, 0.017), "#e6b422", on, 9, 6)
        skin.ball(at + Vector((x * 0.0095, -0.0085, 0.001)), (0.004, 0.008, 0.013), "#0a0808", on, 6, 4)
        skin.tube([(x * 0.03, -0.43, 0.42), (x * 0.052, -0.405, 0.428), (x * 0.062, -0.375, 0.42)], [0.006, 0.0095, 0.004], brown, on, 6)
        skin.ball((x * 0.012, -0.484, 0.39), (0.004, 0.004, 0.004), "#120c08", on, 5, 3)
        skin.tube([(x * 0.002, -0.44, 0.38), (x * 0.002, -0.53, 0.382), (x * 0.014, -0.56, 0.386)], [0.004, 0.0035, 0.001], "#1f1012", {"tongue": 1}, 4)
    tail = Vector((0.03, 0.045, 0.15))
    for i in range(8):
        size = 0.026 - 0.0018 * i
        skin.ball(tail + Vector((0.006 * i, 0.004 * i, 0.021 * i)), (size, size, 0.014), "#d8c48c" if i % 2 else "#a88a54", {"rattle": 1}, 8, 4)
    rig_obj = rig(skin.build("snake", 1), joints)

    # The tongue is inside until it is wanted.
    inside = (0, 180, 0)

    def rear(t, **more):
        sway = 14 * wave(t)
        flick = round(t * 24) % 6 < 2
        return {"neck": (4 * wave(t, 0.2), sway, 0), "bend": (0, sway * 0.4, 0), "head": (4 * wave(2 * t), -sway * 0.6, 0),
                "tongue": (12 * wave(8 * t), 0, 0) if flick else inside, "rattle": (0, 0, 20 if round(t * 24) % 2 else -20), **more}  # fmt: skip

    animate(rig_obj, "idle", 72, [(i / 24, rear(i / 24)) for i in range(24)], loop=True)
    animate(rig_obj, "attack", 24, [
        (0, rear(0)),
        (0.25, {"neck": (-30, 0, 0), "bend": (-20, 0, 0), "head": (46, 0, 0), "jaw": (20, 0, 0), "tongue": inside}),
        (0.45, {"neck": (62, 0, 0), "bend": (24, 0, 0), "head": (-84, 0, 0), "jaw": (76, 0, 0), "tongue": inside}),
        (0.6, {"neck": (54, 0, 0), "bend": (20, 0, 0), "head": (-60, 0, 0), "jaw": (10, 0, 0), "tongue": inside}),
        (1, rear(0)),
    ])  # fmt: skip
    limp = {"neck": (74, 18, 0), "bend": (34, 24, 0), "head": (-96, 40, 160), "jaw": (52, 0, 0), "tongue": (10, 0, 0), "rattle": (70, 0, 30)}
    animate(rig_obj, "dead", 22, [(0, rear(0)), (0.3, {**limp, "neck": (-40, 0, 0), "head": (-30, 0, 0)}), (0.7, limp), (1, limp)])


for make in (bison, deer, wolf, bear, rabbit, ox, snake):
    reset()
    make()
    save(make.__name__)
