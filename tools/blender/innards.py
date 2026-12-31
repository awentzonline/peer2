"""What is inside of people, animals and others, for when it does not stay there. The engine's `Gore`
throws it around, and picks one of those that only differ in their number: chunk, chunk_2, chunk_3.
`make` writes a file with all parts. Long intestines are not here: they are soft, see `Ropes`."""

import math
import random

from mathutils import Vector, noise
from modeling import export, reset, srgb
from shrink import shrink
from skin import Skin, blend, shade

RED = {
    "meat": "#a81c1a", "raw": "#cf4038", "fresh": "#bd2c26", "dark": "#7a100f", "fat": "#efcb98", "bone": "#efe4c8", "gut": "#d98a82", "gut_dark": "#a84c50",
    "brain": "#dd9c9c", "brain_dark": "#a85a64", "iris": "#4f7f96", "white": "#f4efe2", "liver": "#6b1a18", "lung": "#d47f7c", "stomach": "#cf8a72", "kidney": "#8a2a24",
    "vein": "#5a4a8a", "marrow": "#8a2018", "tongue": "#cf5a62",
}  # fmt: skip
"""Of everybody on this planet."""
GREEN = {
    "meat": "#3f9a3a", "raw": "#7ad84a", "fresh": "#58b83e", "dark": "#2a6a2c", "fat": "#d6e8a0", "bone": "#dfeadb", "gut": "#9ad08a", "gut_dark": "#5f9f66",
    "brain": "#c79ae0", "brain_dark": "#9a6ac0", "iris": "#2c1440", "white": "#17141f", "liver": "#1f5a3c", "lung": "#a8d88a", "stomach": "#b8c25a", "kidney": "#4a3a7a",
    "vein": "#7a4ab0", "marrow": "#5a9a2a", "tongue": "#8a5ac0",
}  # fmt: skip
flesh = dict(RED)
ON = {"hips": 1}  # a bone that does not exist: these have no skeleton
rng = random.Random()


def part(name, draw):
    """Every part has its origin in the middle, as things that tumble need it."""
    skin = Skin(ON)
    draw(skin)
    if draw is not stump:
        points = [vert.co for vert in skin.mesh.verts]
        middle = Vector([(min(p[i] for p in points) + max(p[i] for p in points)) / 2 for i in range(3)])
        for vert in skin.mesh.verts:
            vert.co -= middle
    size = max(vert.co.length for vert in skin.mesh.verts)
    skin.weather(0.42, 0.45 * size, dusty=0)
    skin.build(name, 1)


def lumpy(skin, amount, often, first=0):
    """Nothing in there is round. Moves all points from number `first` on."""
    skin.mesh.verts.ensure_lookup_table()
    away = Vector([rng.uniform(-50, 50) for _ in range(3)])
    for vert in skin.mesh.verts[first:]:
        vert.co += noise.noise_vector(vert.co * often + away) * amount


def marble(skin, color, often, share=0.5, sharp=4.0, first=0):
    """Veins and streaks of another colour, of points from number `first` on."""
    skin.mesh.verts.ensure_lookup_table()
    away = Vector([rng.uniform(-50, 50) for _ in range(3)])
    other = Vector(srgb(color)[:3])
    for vert in skin.mesh.verts[first:]:
        t = min(1, max(0, (noise.noise(vert.co * often + away) - 0.12) * sharp)) * share
        for loop in vert.link_loops:
            loop[skin.color] = (*Vector(loop[skin.color][:3]).lerp(other, t), 1.0)


def smooth(points, steps):
    """A curve through all points."""
    points = [Vector(p) for p in points]
    path = []
    for i in range(len(points) - 1):
        a, b, c, d = points[max(i - 1, 0)], points[i], points[i + 1], points[min(i + 2, len(points) - 1)]
        for k in range(steps):
            t = k / steps
            path.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t**3))
    return [*path, points[-1]]


def knob(skin, at, size):
    skin.ball(at, (size, size, size), flesh["bone"], ON, 8, 5)


def splinters(skin, at, radius, long, up=1):
    """The end of a bone that has broken, with marrow in it."""
    x, y, z = at
    skin.ball((x, y, z), (radius * 0.7, radius * 0.7, radius * 0.4), flesh["marrow"], ON, 7, 3)
    for i in range(6):
        a = i / 6 * 2 * math.pi
        c, s = math.cos(a) * radius, math.sin(a) * radius
        tip = long * rng.uniform(0.35, 1)
        skin.tube([(x + c * 0.85, y + s * 0.85, z - up * radius * 0.6), (x + c * 0.95, y + s * 0.95, z + up * tip)], [radius * 0.48, radius * 0.06], flesh["bone"], ON, 4, smooth=False)


def stump(skin):
    # A cut through a limb with a radius of 1, that looks up: skin, fat, bundles of muscle, and bone.
    skin.ball((0, 0, -0.12), (1.02, 1.02, 0.42), flesh["dark"], ON, 16, 6)
    for i in range(16):
        a, b = i / 16 * 2 * math.pi, (i + 1) / 16 * 2 * math.pi
        skin.tube([(math.cos(a) * 0.93, math.sin(a) * 0.93, 0.14), (math.cos(b) * 0.93, math.sin(b) * 0.93, 0.14)], [0.1, 0.1], flesh["fat"], ON, 5, caps=(False, False))
    for i in range(7):
        a = i / 7 * 2 * math.pi + 0.3
        size = rng.uniform(0.26, 0.36)
        tone = [flesh["raw"], flesh["fresh"], flesh["meat"]][i % 3]
        skin.ball((math.cos(a) * 0.56, math.sin(a) * 0.56, 0.17), (size, size, 0.24 + 0.12 * rng.random()), tone, ON, 9, 5)
    skin.tube([(0, 0, 0), (0.02, 0, 0.6), (0.03, 0.02, 0.78)], [0.24, 0.22, 0.25], flesh["bone"], ON, 9)
    splinters(skin, (0.03, 0.02, 0.78), 0.24, 0.34)
    # What hangs out: veins and shreds.
    for i in range(6):
        a = i * 1.05 + 0.5
        x, y, long = math.cos(a), math.sin(a), rng.uniform(0.75, 1.2)
        tone = [flesh["meat"], flesh["vein"], flesh["raw"]][i % 3]
        skin.tube(smooth([(x * 0.6, y * 0.6, 0.1), (x * 0.85, y * 0.85, 0.42), (x * (0.95 + 0.3 * long), y * (0.95 + 0.3 * long), 0.25 - 0.3 * long)], 3), [0.09, 0.085, 0.08, 0.07, 0.06, 0.045, 0.03], tone, ON, 5)
    marble(skin, flesh["dark"], 4, 0.6)


def coil(knots, turns, tall):
    """Intestines that lie as they did inside: in loops, back and forth."""

    def draw(skin):
        points = []
        for i in range(knots):
            t = i / (knots - 1)
            a = t * turns * 2 * math.pi
            away = 0.055 + 0.105 * abs(math.sin(t * math.pi * 2.5 + 0.6))
            points.append((math.cos(a) * away * 1.25, math.sin(a) * away, tall * (t - 0.5) + 0.02 * math.sin(a * 2.3)))
        path = smooth(points, 3)
        # Folded like a string of short sausages.
        radii = [0.036 if i % 3 else 0.027 for i in range(len(path))]
        radii[0] = radii[-1] = 0.012
        skin.tube(path, radii, [flesh["gut"] if i % 3 else blend(flesh["gut"], flesh["gut_dark"], 0.6) for i in range(len(path))], ON, 8)
        lumpy(skin, 0.02, 9)
        marble(skin, flesh["gut_dark"], 16, 0.55)

    return draw


def eyeball(skin):
    colors = ["#0c0a0a", "#0c0a0a", flesh["iris"], shade(flesh["iris"], 0.6)]
    skin.ball((0, 0, 0), (0.05, 0.05, 0.05), lambda row, _c: colors[row] if row < 4 else flesh["white"], ON, 14, 14, front=True)
    first = len(skin.mesh.verts)
    skin.tube(smooth([(0, 0.044, 0), (0.012, 0.085, 0.012), (-0.01, 0.125, 0.0), (0.015, 0.16, -0.02)], 3), [0.017, 0.013, 0.011, 0.011, 0.01, 0.01, 0.009, 0.009, 0.008, 0.004], flesh["raw"], ON, 6)
    # Bloodshot, from behind.
    skin.mesh.verts.ensure_lookup_table()
    for vert in skin.mesh.verts[:first]:
        t = min(1, max(0, (vert.co.y - 0.005) / 0.05)) * (0.4 + noise.noise(vert.co * 60))
        for loop in vert.link_loops:
            loop[skin.color] = (*Vector(loop[skin.color][:3]).lerp(Vector(srgb(flesh["raw"])[:3]), max(0, t)), 1.0)


def shreds(skin, spots):
    """Some meat is still on it."""
    first = len(skin.mesh.verts)
    for at, size in spots:
        skin.ball(at, size, flesh["meat"], ON, 8, 5)
    lumpy(skin, 0.018, 30, first)
    marble(skin, flesh["raw"], 40, 0.8, first=first)


def bone(skin):
    skin.tube([(0, 0, -0.14), (0, 0, -0.07), (0, 0, 0.07), (0, 0, 0.14)], [0.026, 0.019, 0.019, 0.026], flesh["bone"], ON, 9)
    for z in (-0.15, 0.15):
        for x in (-0.021, 0.021):
            knob(skin, (x, 0, z), 0.031)
    shreds(skin, [((0.008, 0.006, -0.09), (0.028, 0.026, 0.045)), ((-0.006, 0, 0.11), (0.025, 0.027, 0.02))])


def broken_bone(skin):
    skin.tube([(0, 0, -0.14), (0, 0, -0.06), (0.004, 0, 0.05)], [0.026, 0.02, 0.022], flesh["bone"], ON, 9)
    for x in (-0.021, 0.021):
        knob(skin, (x, 0, -0.15), 0.031)
    splinters(skin, (0.004, 0, 0.05), 0.021, 0.07)
    shreds(skin, [((0.004, 0.004, -0.03), (0.029, 0.027, 0.05))])


def curved_rib(skin, side, z, long):
    points = [(0, 0.1, z), (side * 0.09, 0.105, z + 0.012), (side * 0.15, 0.03, z), (side * 0.14, -0.06, z - 0.02), (side * 0.06, -0.12, z - 0.035)][:long]
    path = smooth(points, 3)
    skin.tube(path, [0.0135 + 0.004 * math.sin(i / len(path) * math.pi) for i in range(len(path))], flesh["bone"], ON, 6)


def vertebra(skin, at, size):
    x, y, z = at
    skin.ball(at, (0.034 * size, 0.03 * size, 0.022 * size), flesh["bone"], ON, 9, 5)
    skin.tube([(x, y, z), (x, y + 0.07 * size, z - 0.018 * size)], [0.014 * size, 0.006 * size], flesh["bone"], ON, 5)
    for side in (1, -1):
        skin.tube([(x, y + 0.012, z), (x + side * 0.06 * size, y + 0.03 * size, z)], [0.013 * size, 0.007 * size], flesh["bone"], ON, 5)


def ribs(skin):
    for i in range(6):
        vertebra(skin, (0, 0.1 + 0.01 * math.sin(i), -0.2 + i * 0.075), 0.95)
    for i in range(5):
        curved_rib(skin, 1, -0.17 + i * 0.076, 5 if i % 3 else 4)
        curved_rib(skin, -1, -0.17 + i * 0.076, 4 if i % 2 else 5)
    shreds(skin, [((0.05, 0.075, -0.05), (0.07, 0.025, 0.09)), ((-0.1, 0.05, 0.06), (0.045, 0.05, 0.06)), ((0.135, -0.01, 0.05), (0.02, 0.05, 0.045))])


def half_ribs(skin):
    for i in range(4):
        vertebra(skin, (0, 0.1, -0.12 + i * 0.076), 0.95)
        curved_rib(skin, 1, -0.12 + i * 0.076, 5 if i % 2 else 4)
    curved_rib(skin, -1, -0.045, 2)
    shreds(skin, [((0.11, 0.07, 0), (0.055, 0.03, 0.12)), ((0.14, -0.02, -0.05), (0.02, 0.05, 0.05))])


def rib(skin):
    curved_rib(skin, 1, 0, 5)
    shreds(skin, [((0.12, 0.075, 0), (0.035, 0.026, 0.02))])


def spine(skin):
    for i in range(9):
        z = -0.24 + i * 0.058
        vertebra(skin, (0.022 * math.sin(i * 0.8), 0.045 * math.sin(i * 0.42), z), 0.8 + 0.045 * i)
        if i:
            last = (0.022 * math.sin((i - 0.5) * 0.8), 0.045 * math.sin((i - 0.5) * 0.42), z - 0.029)
            skin.ball(last, (0.03, 0.026, 0.012), flesh["meat"], ON, 8, 3)
    shreds(skin, [((0.02, 0.05, 0.02), (0.035, 0.03, 0.05))])
    skin.tube(smooth([(0, -0.01, -0.24), (0.015, 0.01, -0.29), (-0.012, -0.01, -0.34)], 3), [0.01, 0.009, 0.008, 0.007, 0.006, 0.005, 0.003], flesh["fat"], ON, 5)


def brain(skin):
    # Folds: deep where a wave of the noise crosses zero.
    for x in (0.036, -0.036):
        skin.ball((x, 0, 0), (0.044, 0.078, 0.054), flesh["brain"], ON, 20, 14)
    skin.mesh.verts.ensure_lookup_table()
    skin.mesh.normal_update()
    dark = Vector(srgb(flesh["brain_dark"])[:3])
    for vert in skin.mesh.verts:
        fold = math.exp(-((noise.noise(vert.co * 34 + Vector((0, 0, 7))) / 0.13) ** 2))
        for loop in vert.link_loops:
            loop[skin.color] = (*Vector(loop[skin.color][:3]).lerp(dark, 0.9 * fold), 1.0)
        vert.co -= vert.co.normalized() * 0.009 * fold
    skin.ball((0, 0.052, -0.038), (0.036, 0.026, 0.02), flesh["brain_dark"], ON, 9, 5)
    skin.tube([(0, 0.035, -0.035), (0, 0.055, -0.085)], [0.016, 0.009], flesh["fat"], ON, 7)


def chunk(wide, long, tall):
    def draw(skin):
        skin.ball((0, 0, 0), (wide, long, tall), flesh["meat"], ON, 12, 8)
        lumpy(skin, 0.055, 13)
        marble(skin, flesh["raw"], 22, 0.9)
        marble(skin, flesh["dark"], 18, 0.8)
        first = len(skin.mesh.verts)
        skin.ball((wide * 0.25, 0, tall * 0.55), (wide * 0.7, long * 0.75, tall * 0.42), flesh["fat"], ON, 10, 4)
        lumpy(skin, 0.04, 16, first)
        marble(skin, flesh["raw"], 30, 0.7, first=first)

    return draw


def boned_chunk(skin):
    chunk(0.06, 0.055, 0.05)(skin)
    skin.tube([(0, 0, -0.085), (0.006, 0, 0.07)], [0.018, 0.016], flesh["bone"], ON, 8)
    splinters(skin, (0.006, 0, 0.07), 0.016, 0.045)


def steak(skin):
    # Straight out of a cartoon.
    first = len(skin.mesh.verts)
    skin.ball((0, 0, 0), (0.148, 0.108, 0.036), flesh["raw"], ON, 18, 8)
    marble(skin, flesh["fat"], 24, 0.75, 6, first)
    marble(skin, flesh["meat"], 12, 0.7, first=first)
    skin.ball((0, 0, -0.002), (0.165, 0.125, 0.027), flesh["fat"], ON, 18, 6)
    lumpy(skin, 0.03, 7)
    skin.tube([(0.03, 0, -0.044), (0.03, 0, 0.044)], [0.03, 0.03], flesh["bone"], ON, 10)
    skin.tube([(0.03, 0, -0.046), (0.03, 0, 0.046)], [0.015, 0.015], flesh["marrow"], ON, 8)


def drumstick(skin):
    rows = [(-0.13, 0.012), (-0.12, 0.05), (-0.08, 0.074), (-0.03, 0.07), (0.03, 0.047), (0.075, 0.028), (0.09, 0.016)]
    skin.tube([(0, 0, z) for z, _ in rows], [r for _, r in rows], [flesh["raw"], flesh["raw"], flesh["meat"], flesh["raw"], flesh["fresh"], flesh["fat"], flesh["fat"]], ON, 12)
    lumpy(skin, 0.02, 12)
    marble(skin, flesh["fat"], 20, 0.7)
    skin.tube([(0, 0, 0.06), (0, 0, 0.16)], [0.015, 0.014], flesh["bone"], ON, 8)
    for x in (-0.015, 0.015):
        knob(skin, (x, 0, 0.17), 0.021)


def heart(skin):
    rows = [(-0.075, 0.008), (-0.06, 0.026), (-0.03, 0.044), (0.005, 0.054), (0.035, 0.05), (0.052, 0.03)]
    skin.tube([(0.012 * (0.05 - z) * 10, 0, z) for z, _ in rows], [r for _, r in rows], flesh["meat"], ON, 13, flat=0.85)
    lumpy(skin, 0.014, 22)
    marble(skin, flesh["fat"], 20, 0.75)
    marble(skin, flesh["dark"], 14, 0.7)
    pipes = [([(0.014, 0, 0.035), (0.016, 0.004, 0.085), (-0.014, 0.004, 0.108), (-0.036, 0.004, 0.09)], 0.017, flesh["raw"]),
             ([(-0.02, 0.01, 0.03), (-0.024, 0.012, 0.078)], 0.014, flesh["vein"]), ([(0.034, 0.008, 0.025), (0.052, 0.012, 0.066)], 0.012, flesh["raw"])]  # fmt: skip
    for points, radius, color in pipes:
        path = smooth(points, 3)
        skin.tube(path, [radius] * (len(path) - 1) + [radius * 1.2], color, ON, 8)
        # They are hollow.
        end, way = path[-1], (path[-1] - path[-2]).normalized()
        skin.tube([end, end + way * 0.0015], [radius * 0.8, radius * 0.8], flesh["dark"], ON, 8)


def liver(skin):
    skin.ball((0.03, 0, 0), (0.12, 0.075, 0.042), flesh["liver"], ON, 16, 8)
    skin.ball((-0.09, 0.012, 0.004), (0.075, 0.055, 0.03), flesh["liver"], ON, 13, 7)
    lumpy(skin, 0.035, 9)
    marble(skin, shade(flesh["liver"], 1.6), 16, 0.6)
    skin.ball((-0.015, -0.055, -0.018), (0.02, 0.034, 0.017), "#5f7a2c", ON, 9, 5)


def stomach(skin):
    rows = [((-0.07, 0, 0.13), 0.014), ((-0.065, 0, 0.09), 0.018), ((-0.045, 0, 0.055), 0.05), ((-0.012, 0, 0.0), 0.069), ((0.04, 0, -0.045), 0.058), ((0.092, 0, -0.045), 0.036), ((0.125, 0, -0.012), 0.02), ((0.13, 0, 0.03), 0.015)]
    path = smooth([p for p, _ in rows], 2)
    radii = [v.x for v in smooth([(r, 0, 0) for _, r in rows], 2)]
    skin.tube(path, radii, flesh["stomach"], ON, 13)
    lumpy(skin, 0.016, 14)
    marble(skin, flesh["raw"], 16, 0.7)
    marble(skin, flesh["fat"], 11, 0.6)


def lung(skin):
    rows = [(-0.12, 0.02), (-0.105, 0.055), (-0.05, 0.068), (0.02, 0.06), (0.08, 0.042), (0.115, 0.018)]
    skin.tube([(0, 0, z) for z, _ in rows], [r for _, r in rows], flesh["lung"], ON, 14, flat=0.68)
    # A cut between its lobes.
    for vert in skin.mesh.verts:
        near = math.exp(-(((vert.co.z + 0.01 + vert.co.x * 0.7) / 0.011) ** 2))
        vert.co.x *= 1 - 0.18 * near
        vert.co.y *= 1 - 0.18 * near
    lumpy(skin, 0.018, 16)
    marble(skin, flesh["gut_dark"], 30, 0.7)
    skin.tube(smooth([(-0.035, 0, 0.03), (-0.075, 0, 0.055), (-0.085, 0, 0.105)], 4), [0.013 if i % 2 else 0.016 for i in range(9)], flesh["fat"], ON, 7)


def kidney(skin):
    path = smooth([(0.02, 0, -0.045), (-0.008, 0, -0.03), (-0.018, 0, 0), (-0.008, 0, 0.03), (0.02, 0, 0.045)], 2)
    skin.tube(path, [0.012, 0.026, 0.031, 0.031, 0.031, 0.031, 0.031, 0.026, 0.012], flesh["kidney"], ON, 11)
    marble(skin, flesh["raw"], 26, 0.5)
    skin.tube(smooth([(0.008, 0, 0), (0.035, 0, -0.012), (0.045, 0.005, -0.055)], 3), [0.009, 0.008, 0.007, 0.007, 0.006, 0.006, 0.004], flesh["fat"], ON, 6)


def one_tooth(skin, at, size, up=1):
    x, y, z = at
    skin.ball((x, y, z + 0.01 * size * up), (0.022 * size, 0.018 * size, 0.02 * size), "#efe6c8", ON, 8, 5)


def tooth(skin):
    one_tooth(skin, (0, 0, 0), 1)
    for x in (0.01, -0.01):
        skin.tube([(x, 0, 0), (x * 1.4, 0, -0.035)], [0.009, 0.003], "#e0d2a0", ON, 5)
    skin.ball((0, 0, -0.004), (0.02, 0.016, 0.006), flesh["raw"], ON, 7, 3)


def jaw(skin):
    # The lower one, with most of its teeth.
    curve = [(math.sin(a) * 0.062, 0.06 - math.cos(a) * 0.085, 0) for a in (math.radians(-100 + i * 20) for i in range(11))]
    skin.tube([(curve[0][0], curve[0][1] + 0.02, 0.055), *curve, (curve[-1][0], curve[-1][1] + 0.02, 0.055)], [0.012, *[0.016] * 11, 0.012], flesh["bone"], ON, 7)
    skin.tube([(x * 0.99, y, 0.013) for x, y, _ in curve[1:-1]], [0.0135] * 9, flesh["raw"], ON, 6)
    for i, (x, y, _) in enumerate(curve[1:-1]):
        if i != 5:
            one_tooth(skin, (x, y, 0.024), 0.62)
    shreds(skin, [((0.055, 0.075, 0.02), (0.02, 0.03, 0.03)), ((-0.03, -0.012, -0.012), (0.03, 0.018, 0.012))])


def tongue(skin):
    path = smooth([(0, -0.08, 0.012), (0, -0.04, 0.0), (0, 0.02, 0.012), (0, 0.075, 0)], 3)
    skin.tube(path, [0.012, 0.026, 0.032, 0.034, 0.034, 0.034, 0.033, 0.034, 0.036, 0.028], flesh["tongue"], ON, 11, flat=0.42)
    marble(skin, shade(flesh["tongue"], 1.25), 50, 0.6)
    shreds(skin, [((0, 0.08, 0), (0.032, 0.022, 0.02))])


def carrot(skin):
    # There is always carrot in it.
    skin.tube([(0, 0, -0.012), (0, 0, 0.012)], [0.026, 0.026], "#ee7a1c", ON, 9)
    skin.tube([(0, 0, -0.013), (0, 0, 0.013)], [0.012, 0.012], blend("#ee7a1c", "#f7c25a", 0.6), ON, 7)


PARTS = {
    "stump": stump, "guts": coil(17, 3.4, 0.09), "guts_2": coil(20, 2.6, 0.14), "guts_3": coil(14, 4.3, 0.06), "eyeball": eyeball,
    "bone": bone, "bone_2": broken_bone, "ribs": ribs, "ribs_2": half_ribs, "rib": rib, "spine": spine, "brain": brain,
    "chunk": chunk(0.075, 0.055, 0.042), "chunk_2": chunk(0.05, 0.095, 0.034), "chunk_3": chunk(0.06, 0.05, 0.055), "chunk_4": boned_chunk,
    "steak": steak, "drumstick": drumstick, "heart": heart, "liver": liver, "stomach": stomach, "lung": lung, "kidney": kidney,
    "tooth": tooth, "jaw": jaw, "tongue": tongue, "carrot": carrot,
}  # fmt: skip


def make(path, colors=RED):
    """`colors` is for those who are not red inside."""
    reset()
    rng.seed(4)
    flesh.update(colors)
    for name, draw in PARTS.items():
        part(name, draw)
    export(path)
    shrink(path)
