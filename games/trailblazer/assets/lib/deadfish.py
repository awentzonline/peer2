"""Fish that did not like the water either: they float where it is bad. The shapes swim along -y, with
their back up, before `fish` rolls them over."""

import math

import innards
from innards import ON, lumpy, smooth
from mathutils import Matrix, Vector, noise
from modeling import srgb
from skin import Skin, curve

BACK, SIDE, BELLY = "#4c5a3c", "#9aa58c", "#ece4c4"
FIN, FIN_DARK, GILL, ROT = "#b08a5c", "#5e5038", "#a8483e", "#6f7a3a"
FLESH, RAW, BONE = "#c4685a", "#8f2a24", "#eee4c8"
# How far back, the middle's height, half of the height and half of the width.
BODY = [(-0.25, 0.0, 0.024, 0.021), (-0.225, 0.0, 0.039, 0.033), (-0.18, 0.002, 0.056, 0.043), (-0.12, 0.002, 0.071, 0.05), (-0.04, -0.002, 0.078, 0.053),
        (0.03, 0.0, 0.067, 0.045), (0.09, 0.003, 0.046, 0.029), (0.14, 0.004, 0.029, 0.015), (0.18, 0.004, 0.023, 0.008)]  # fmt: skip
SIDES = 18


def lerp(a, b, t):
    return Vector(a).lerp(Vector(b), min(1, max(0, t)))


def scales(at):
    """The colour of the skin at a point: dark back, pale belly, gills, scales, and what has gone off."""
    x, y, z = at
    up = z / 0.075 + 0.25 * noise.noise(Vector(at) * 22)
    back, side, belly = (srgb(c)[:3] for c in (BACK, SIDE, BELLY))
    color = lerp(side, back, (up - 0.1) / 0.5) if up > 0.1 else lerp(side, belly, (0.0 - up) / 0.45)
    if y > -0.15:
        row = 1 if (round(y / 0.0125) + round(math.atan2(z, abs(x) + 1e-6) * 5)) % 2 else -1
        color = color * (1 + 0.09 * row)
        if noise.noise(Vector((x * 30, y * 30, z * 30 + 9))) > 0.3 and up > 0:
            color = lerp(color, srgb(BACK)[:3], 0.7)
    # The edge of the gill cover, open and red.
    edge = y + 0.142 - 0.35 * z * z / 0.07
    color = lerp(color, srgb(GILL)[:3], 0.95 * math.exp(-((edge / 0.008) ** 2)) * (1 if abs(z) < 0.045 else 0.2))
    rot = noise.noise(Vector(at) * 13 + Vector((3, 1, 5)))
    return lerp(color, srgb(ROT)[:3], (rot - 0.22) * 3.2 * 0.75)


def trunk(skin, start, end, swollen):
    """The body from `start` to `end`. Where it is cut, meat shows."""
    count = max(4, round((end - start) / 0.0155))
    rows, first = [], len(skin.mesh.verts)
    for i in range(count + 1):
        y = start + (end - start) * i / count
        middle, high, wide = curve(BODY, y)
        full = 1 + swollen * math.exp(-(((y + 0.035) / 0.08) ** 2))
        rows.append(((0, y, middle), (wide * (1 + (full - 1) * 1.3), 0, 0), (0, 0, high * full), ON))
    skin.loft(rows, SIDE, SIDES, caps=(start > -0.25, end < 0.18))
    skin.mesh.verts.ensure_lookup_table()
    for vert in skin.mesh.verts[first:]:
        color = scales(vert.co)
        for loop in vert.link_loops:
            loop[skin.color] = (*color, 1.0)


def wound(skin, y):
    """Something had a bite here."""
    middle, high, wide = curve(BODY, y)
    first = len(skin.mesh.verts)
    skin.ball((0, y, middle), (wide * 1.02, 0.018, high * 1.0), RAW, ON, 14, 6)
    skin.ball((0, y, middle + high * 0.35), (wide * 0.7, 0.026, high * 0.45), FLESH, ON, 10, 5)
    lumpy(skin, 0.02, 45, first)


def fin(skin, base, tips):
    """Skin between spines, torn at the edge. `base` and `tips` are points, as many of both."""
    rows = [[skin.point(p, ON) for p in base], [skin.point(Vector(a).lerp(Vector(b), 0.6), ON) for a, b in zip(base, tips)], [skin.point(p, ON) for p in tips]]
    skin.grid(rows, lambda row, i: FIN_DARK if row and i % 2 else FIN, closed=False, smooth=False)


def fan(start, end, reach, count, torn=0.35):
    """Points for a `fin`: from `start` to `end`, sticking out by `reach`, a function from 0 to 1."""
    base = [Vector(start).lerp(Vector(end), i / (count - 1)) for i in range(count)]
    tips = [p + Vector(reach(i / (count - 1))) * (1 - (torn * innards.rng.random() if i % 2 else 0)) for i, p in enumerate(base)]
    return base, tips


def eye(skin, side, size=0.021):
    x = side * (curve(BODY, -0.19)[2] + 0.002)
    skin.ball((x * 0.9, -0.192, 0.018), (size * 0.75, size * 1.25, size * 1.25), "#8d8a5e", ON, 10, 6)
    skin.ball((x * 1.12, -0.193, 0.019), (size, size, size), "#f1eedb", ON, 12, 8)
    skin.ball((x * 1.12 + side * size * 0.72, -0.195, 0.022), (size * 0.42, size * 0.5, size * 0.5), "#17150f", ON, 9, 5)


def lost_eye(skin, side):
    """It hangs out on what it saw with."""
    x = side * curve(BODY, -0.19)[2]
    skin.ball((x * 0.92, -0.192, 0.018), (0.012, 0.022, 0.022), RAW, ON, 10, 6)
    path = smooth([(x, -0.192, 0.018), (x + side * 0.022, -0.2, 0.03), (x + side * 0.016, -0.215, 0.062), (x + side * 0.012, -0.21, 0.085)], 3)
    skin.tube(path, [0.0045] * len(path), FLESH, ON, 5)
    at = Vector((x + side * 0.013, -0.212, 0.1))
    skin.ball(at, (0.022, 0.022, 0.022), "#f1eedb", ON, 12, 8)
    skin.ball(at + Vector((side * 0.017, -0.004, 0.004)), (0.009, 0.0105, 0.0105), "#17150f", ON, 9, 5)


def head(skin):
    """The mouth: thick lips around a black hole, and a tongue that hangs out."""
    lips = [(0.021 * math.cos(a), -0.252 - 0.004 * math.cos(2 * a), 0.026 * math.sin(a)) for a in (i / 12 * 2 * math.pi for i in range(13))]
    skin.tube(lips, [0.0068] * 13, "#c39a86", ON, 6, caps=(False, False))
    skin.ball((0, -0.249, 0), (0.019, 0.004, 0.023), "#2a1210", ON, 12, 5)
    skin.tube(smooth([(0, -0.246, -0.008), (0.004, -0.27, -0.012), (0.012, -0.287, -0.028)], 3), [0.008, 0.009, 0.0095, 0.0095, 0.009, 0.0085, 0.006], "#c9606a", ON, 7, flat=0.5)


def fins(skin, whole=True):
    base, tips = fan((0, 0.176, 0.026), (0, 0.176, -0.018), lambda t: (0.006 * math.sin(t * 9), 0.05 + 0.075 * abs(2 * t - 1) ** 1.3, 0.085 * (1 - 2 * t)), 11, 0.25)
    fin(skin, base, tips)
    for side in (1, -1):
        base, tips = fan((side * 0.05, -0.118, -0.012), (side * 0.05, -0.105, -0.036), lambda t, s=side: (s * (0.062 - 0.02 * t), 0.05 - 0.01 * t, -0.012 - 0.03 * t), 7)
        fin(skin, base, tips)
    if whole:
        fin(skin, *fan((0, -0.09, 0.07), (0, 0.075, 0.05), lambda t: (0.008 * math.sin(t * 7), 0.03, 0.052 * math.sin(math.pi * (0.2 + 0.72 * t))), 13))
        fin(skin, *fan((0, 0.05, -0.052), (0, 0.115, -0.03), lambda t: (0, 0.028, -0.04 * (1 - 0.5 * t)), 7))


def bones(skin, start, end):
    """What is left between head and tail."""
    path = [(0, start + (end - start) * i / 8, 0.004) for i in range(9)]
    skin.tube(path, [0.0085 if i % 2 else 0.0065 for i in range(9)], BONE, ON, 7)
    count = 7
    for i in range(count):
        y = start + (end - start) * (i + 0.6) / count
        high = curve(BODY, y)[1] * (0.95 if i != 2 else 0.5)
        for up in (1, -1):
            skin.tube(smooth([(0, y, 0.004), (0.004, y + 0.012, up * high * 0.55), (0, y + 0.032, up * high)], 2), [0.0052, 0.0048, 0.004, 0.003, 0.0015], BONE, ON, 5)
    first = len(skin.mesh.verts)
    skin.ball((0.002, start + 0.045, 0.012), (0.011, 0.02, 0.014), FLESH, ON, 8, 5)
    skin.ball((0, end - 0.035, -0.004), (0.01, 0.022, 0.012), RAW, ON, 8, 5)
    lumpy(skin, 0.012, 60, first)


def fish(name, roll, bend=0.0, swollen=0.0, eaten=False, lift=0.0, popped=0):
    """`roll` in degrees: 180 is belly up. `bend` moves head and tail to one side; `popped` is the side
    of the eye that came out."""
    skin = Skin(ON)
    if eaten:
        trunk(skin, -0.25, -0.115, 0)
        trunk(skin, 0.115, 0.18, 0)
        wound(skin, -0.115)
        wound(skin, 0.115)
        bones(skin, -0.115, 0.115)
    else:
        trunk(skin, -0.25, 0.18, swollen)
    head(skin)
    fins(skin, not eaten)
    for side in (1, -1):
        if side == popped:
            lost_eye(skin, side)
        else:
            eye(skin, side)
    turn = Matrix.Rotation(math.radians(roll), 3, "Y")
    for vert in skin.mesh.verts:
        vert.co.x += bend * (vert.co.y / 0.25) ** 2
        vert.co = turn @ vert.co + Vector((0, 0, lift))
    skin.weather(0.5, 0.05, dusty=0)
    skin.build(name, 1)


def everything():
    innards.rng.seed(12)
    fish("deadfish", 172, bend=0.02, swollen=0.32, lift=0.012)
    fish("deadfish_2", 82, bend=0.035, swollen=0.12, lift=0.028, popped=-1)
    fish("deadfish_3", 97, bend=0.02, eaten=True, lift=0.02)
