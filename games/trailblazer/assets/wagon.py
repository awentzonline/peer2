"""Builds wagon.glb: the covered wagon in parts that the game puts together.

`wagon` is all that rests on the axles and tilts when a wheel is gone, `gear` the front axle with the
tongue and the yoke, which stay with the oxen. Wheels turn around the origin, along x, with their
outer side towards +x. The oxen go in front, at negative y. The size has to match `rules/solid.ts`.
"""

import math
import os
import random
import sys

import numpy as np
from craft import Craft, Patch, layered, smooth_noise, spots, warm, wood
from mathutils import Vector, noise
from modeling import export, reset
from shrink import shrink
from skin import shade

OUT = sys.argv[sys.argv.index("--") + 1]
HIGH, WIDE = 1600, 1024
OAK, ASH, OLD, DARK = "#a67d54", "#c4a276", "#8f7a62", "#6a4c34"
IRON, RUST, HEMP, CANVAS, LINING = "#53504e", "#6d5548", "#b59d74", "#efe6d2", "#b3a283"
# The game gives each wagon its own paint: see `wagon-view.ts`. This is only how light it is.
PAINT = "#ffffff"
MATERIALS = ["Wagon", "Paint"]
FRONT, REAR = -1.1, 1.05  # the axles
FRONT_RADIUS, REAR_RADIUS = 0.52, 0.68

planks = [Patch((HIGH, WIDE), 0, i * 54, WIDE, 54) for i in range(6)]
painted = [Patch((HIGH, WIDE), 0, 324 + i * 60, WIDE, 60) for i in range(3)]
iron = Patch((HIGH, WIDE), 0, 504, WIDE, 40)
white = Patch((HIGH, WIDE), 0, 548, 16, 16)
sacking = Patch((HIGH, WIDE), 24, 546, 1000, 32)
sail = Patch((HIGH, WIDE), 0, 580, WIDE, HIGH - 580)
PLAIN = white.at(0.5, 0.5)
dice = random.Random(1848)


def picture():
    rng = np.random.default_rng(1848)
    sheet = np.ones((HIGH, WIDE, 3))

    def put(patch, pixels):
        sheet[patch.low : patch.low + patch.high, patch.left : patch.left + patch.wide] = np.clip(pixels, 0, 1)

    for i, patch in enumerate(planks):
        put(patch, wood(patch.high, patch.wide, rng, knots=i % 4, cracks=0.5 + 0.1 * i) * 1.12)
    for patch in painted:
        high, wide = patch.high, patch.wide
        bare = wood(high, wide, rng, knots=2)
        # Worn away first along the edges of the boards, and in streaks along the grain.
        edge = np.abs(np.arange(high) / (high - 1) * 2 - 1)[:, None] ** 5
        worn = np.clip((layered(high, wide, 7, 90, rng, 5) + 0.3 * edge - 0.67) * 14, 0, 1)
        fine = np.clip((layered(high, wide, 2, 50, rng, 2) - 0.72) * 9, 0, 1)
        gray = 0.8 + 0.16 * bare.mean(axis=2) + 0.16 * (layered(high, wide, 40, 160, rng) - 0.5)
        coat = warm(gray, (1, 1, 1)) * (1 - 0.22 * fine[..., None])
        put(patch, coat * (1 - worn[..., None]) + bare * (1.12, 0.84, 0.66) * worn[..., None])
    rust = spots(iron.high, WIDE, 12, 18, rng, 0.35, 5)[..., None]
    gray = (0.78 + 0.35 * (layered(iron.high, WIDE, 4, 7, rng, 3) - 0.5))[..., None]
    put(iron, gray * ((1 - rust) * np.array((0.95, 0.97, 1.0)) + rust * np.array((0.98, 0.83, 0.72))))
    weave = 0.88 + 0.04 * np.sin(np.arange(WIDE) * 2.1)[None, :1000] * np.sin(np.arange(32) * 2.1)[:, None]
    put(sacking, warm(weave + 0.25 * (layered(32, 1000, 14, 20, rng) - 0.5), (0.95, 0.85, 0.7)))
    put(sail, canvas_paint(rng))
    return sheet


# ---- The canvas ----

HOOPS = [-1.52, -0.76, 0.0, 0.76, 1.52]
BETWEEN = 6  # rows of points from hoop to hoop
AROUND = 48
RAIL, TOP = 1.44, 2.72
TIES = [-1.3, -0.78, -0.26, 0.26, 0.78, 1.3]


def arch(a, grow=1.0):
    """Around a hoop, from 0 on the left side to 1 on the right: (x, z)."""
    c, s = math.cos(a * math.pi), math.sin(a * math.pi)
    return math.copysign(abs(c) ** 0.72, c) * 0.715 * grow, RAIL + (TOP - RAIL) * abs(s) ** 0.86 * grow


def hoop_lean(y, a):
    """The first and the last hoop lean outwards."""
    return y + 0.1 * math.sin(a * math.pi) * (y / HOOPS[-1]) ** 3


def canvas_rows():
    rows = []
    # Beyond the last hoops a cord draws it together: a bit in front, nearly shut behind.
    front = [(-0.23, 0.82), (-0.2, 0.88), (-0.15, 0.94), (-0.08, 0.985)]
    back = [(0.09, 0.985), (0.17, 0.92), (0.235, 0.8), (0.265, 0.67), (0.255, 0.53)]
    stations = [(HOOPS[0] + out, size, 0) for out, size in front]
    for low, high in zip(HOOPS, HOOPS[1:]):
        for i in range(BETWEEN):
            t = i / BETWEEN
            stations.append((low + (high - low) * t, 1, 4 * t * (1 - t)))
    stations.append((HOOPS[-1], 1, 0))
    stations += [(HOOPS[-1] + out, size, 0) for out, size in back]
    for y, size, slack in stations:
        row = []
        for i in range(AROUND + 1):
            a = i / AROUND
            up = math.sin(a * math.pi)
            x, z = arch(a)
            # It sags where it is flat, and is pulled in at the sides.
            hang = slack * (0.052 * up**4 + 0.03) * (1 + 0.5 * noise.noise(Vector((y * 2, a * 3, 4))))
            pull = (1 - 1.1 * hang) if slack else 1
            x, z = x * pull, z - hang * up
            middle = 1.93
            fold = 0
            if size < 1:
                x, z = x * size, middle + (z - middle) * size
                fold = (1 - size) ** 0.7 * 0.055 * math.sin(a * math.pi * 16 + 0.8 * noise.noise(Vector((a * 9, 1, 2))))
            # Creases run from the ropes up over the hoops.
            low = 1 - up
            crease = 0.013 * noise.noise(Vector((y * 7 + 5 * a, a * 5, 1))) + 0.006 * noise.noise(Vector((y * 17, a * 11, 3)))
            tie = min(abs(y - t) for t in TIES)
            crease += low**3 * 0.02 * math.cos(min(tie, 0.26) / 0.26 * math.pi)
            away = Vector((x, 0, (z - middle) * 0.8)).normalized()
            point = Vector((x, hoop_lean(min(1.6, max(-1.6, y)), a) + (y - min(1.6, max(-1.6, y))), z)) - away * (crease + fold)
            if up < 0.35 and size == 1:
                # The hem is drawn down over the boards where it is tied.
                point.z -= (1 - up / 0.35) * (0.02 + 0.075 * max(0, 1 - tie / 0.24) ** 1.5)
            row.append(point)
        rows.append(row)
    return rows


def canvas_paint(rng):
    high, wide = sail.high, sail.wide
    count = len(canvas_rows()) - 1
    across = np.arange(wide) / wide * count  # in rows of points
    around = np.arange(high)[:, None] / high
    height = np.sin(around * np.pi)
    rows, columns = np.mgrid[0:high, 0:wide]
    gray = 0.94 + 0.1 * (layered(high, wide, 150, 120, rng) - 0.5) + 0.05 * (layered(high, wide, 5, 5, rng, 3) - 0.5)
    gray += 0.008 * np.sin(rows * 2.2) + 0.008 * np.sin(columns * 2.2)
    dirt = np.zeros((high, wide))
    for i, _ in enumerate(HOOPS):  # rubbed dark over the hoops
        at = 4 + i * BETWEEN
        rubbed = np.exp(-(((across - at) / 0.13) ** 2)) + 0.4 * np.exp(-(((across - at) / 0.5) ** 2))
        dirt += 0.32 * rubbed[None, :] * (0.4 + smooth_noise(high, wide, 60, 12, rng))
    # Rain has washed the dust down in streaks; most of it stays at the hem.
    streaks = layered(high, wide, 380, 9, rng, 3)
    dirt += np.clip(streaks - 0.52, 0, 1) * 1.7 * (1 - height) ** 0.6
    dirt += 0.75 * np.exp(-height / 0.16) * (0.35 + layered(high, wide, 40, 60, rng))
    dirt += 0.3 * spots(high, wide, 110, 80, rng, 0.12, 4) + 0.22 * spots(high, wide, 26, 22, rng, 0.05, 6)
    dirt = np.clip(dirt * 0.72, 0, 0.8)[..., None]
    cloth = gray[..., None] * ((1 - dirt) + dirt * np.array((0.62, 0.51, 0.38)))
    # Widths of cloth, sewn together.
    for seam in np.arange(5.6, count - 3, 4.45):
        x = int(seam / count * wide)
        cloth[:, x : x + 7] *= 0.95
        cloth[:, [x, x + 7]] *= 0.72
        cloth[::7, x + 2] *= 0.6
        cloth[1::7, x + 2] *= 0.6
    patch(cloth, 260, 170, 90, 74, (0.95, 0.9, 0.82))
    patch(cloth, 610, 640, 70, 100, (0.8, 0.84, 0.9))
    patch(cloth, 700, 220, 64, 60, (0.84, 0.78, 0.72))
    patch(cloth, 380, 800, 110, 70, (0.97, 0.93, 0.86))
    return cloth


def patch(cloth, x, y, wide, high, tint):
    """A mended hole."""
    part = cloth[y : y + high, x : x + wide]
    part *= np.array(tint)
    for edge in (part[:2], part[-2:], part[:, :2], part[:, -2:]):
        edge *= 0.7
    # Big stitches, by somebody in a hurry.
    for i in range(6, wide - 6, 11):
        cloth[y - 4 : y + 6, x + i : x + i + 2] *= 0.45
        cloth[y + high - 6 : y + high + 4, x + i : x + i + 2] *= 0.45
    for i in range(6, high - 6, 11):
        cloth[y + i : y + i + 2, x - 4 : x + 6] *= 0.45
        cloth[y + i : y + i + 2, x + wide - 6 : x + wide + 4] *= 0.45


# ---- Parts ----


def craft(seed):
    return Craft(MATERIALS, PLAIN, seed)


def board(m, a, b, wide, thick, color=OAK, up=(0, 0, 1), pieces=1, wear=0.0, paint=False, **more):
    tone = shade(color, dice.uniform(0.86, 1.1)) if not paint else shade("#f0f0f0", dice.uniform(0.86, 1.06))
    m.use("Paint" if paint else "Wagon")
    m.beam([a, b], wide, thick, tone, dice.choice(painted if paint else planks), up, pieces=pieces, wear=wear, **more)
    m.use("Wagon")


def strap(m, path, wide, thick=0.008, up=(0, 0, 1), color=IRON):
    m.beam(path, wide, thick, color, iron, up, chamfer=0.002)


def bolt(m, at, way, size=0.013):
    way = Vector(way)
    at = Vector(at)
    m.turned(at - way * 0.004, at + way * 0.009, [(0, size), (0.6, size), (1, size * 0.55)], IRON, iron, 5, (False, True))


def ring(m, at, radius, thick, way, color=IRON, sides=12):
    way = Vector(way).normalized()
    side = way.cross(Vector((0.3, 0.2, 1))).normalized()
    other = way.cross(side)
    path = [Vector(at) + (side * math.cos(a) + other * math.sin(a)) * radius for a in (i / sides * 2 * math.pi for i in range(sides + 1))]
    m.rope(path, thick, color, 4)


def chain(m, a, b, sag=0.0, color=IRON):
    """Every other link stands upright."""
    a, b = Vector(a), Vector(b)
    count = max(2, round((b - a).length / 0.052))
    at = lambda t: a.lerp(b, t) - Vector((0, 0, sag * 4 * t * (1 - t)))  # noqa: E731
    for i in range(count):
        low, high = at(i / count), at((i + 1) / count)
        way = (high - low) * 0.68
        side = way.cross(Vector((0, 0, 1) if i % 2 else (1, 0.2, 0))).normalized() * 0.014
        middle = (low + high) / 2
        m.rope([middle - way, middle + side, middle + way, middle - side, middle - way], 0.005, color, 3)


def wheel(name, radius, spokes, broken=False):
    m = craft(len(name) + spokes)
    count = 3 * spokes  # corners of the rim
    rim, deep = radius - 0.014, 0.078
    gone = range(4, 15) if broken else ()  # of the corners

    def at(corner, r, x):
        a = corner / count * 2 * math.pi
        # A wheel that broke is no longer round.
        r *= 1 + (0.03 * math.sin(2 * a + 1) if broken else 0)
        return (x, math.sin(a) * r, math.cos(a) * r)

    def out(corner, sign=1):
        a = corner / count * 2 * math.pi
        return (0, math.sin(a) * sign, math.cos(a) * sign)

    def hoop(low, high, half, color, patch, long, hidden, missing=()):
        """A ring with a rectangular section, and a little of its corners taken off."""
        c = 0.005
        corners = ((high, c - half, 1), (high - c, -half, 0), (low + c, -half, 0),
                   (low, c - half, -1), (low, half - c, -1), (low + c, half, 0), (high - c, half, 0), (high, half - c, 1))  # fmt: skip
        lines = []
        for i in range(count + 1):
            u = (i * long) % 2
            line = []
            for k, (r, x, sign) in enumerate(corners):
                normal = out(i, sign) if sign else (math.copysign(1, x), 0, 0)
                line.append(m.spot(at(i, r, x), patch.at(1 - abs(u - 1), (k % 4) / 3 * 0.8 + 0.1), normal))
            lines.append(line)
        whole = [i for i in range(count) if i not in missing]
        for i in whole:
            for k in range(8):
                if k == hidden:
                    continue
                n = (k + 1) % 8
                m.face([lines[i][k], lines[i][n], lines[i + 1][n], lines[i + 1][k]], color)
        for i in whole:
            if missing and i + 1 in missing:
                m.face(lines[i + 1], shade(ASH, 1.1))
            if missing and i - 1 in missing:
                m.face(lines[i], shade(ASH, 1.1))

    hoop(rim - deep, rim, 0.034, OAK, planks[2], 0.13, 7, gone)
    hoop(rim + 0.0005, radius, 0.037, IRON, iron, 0.05, None if broken else 3)
    # The joints of the rim, one between every other pair of spokes, with a rivet at each side.
    for i in range(0, count, 6):
        if i in gone:
            continue
        a = (i + 1.5) / count * 2 * math.pi
        way = Vector((0, math.sin(a), math.cos(a)))
        m.beam([way * (rim - deep - 0.001), way * (rim - 0.002)], 0.0695, 0.004, "#2c2018", planks[0], (0, math.cos(a), -math.sin(a)), chamfer=0.0005)
        for shift in (-0.05, 0.05):
            b = a + shift / radius
            bolt(m, (0.034, math.sin(b) * (rim - 0.036), math.cos(b) * (rim - 0.036)), (1, 0, 0), 0.008)
    hub = 0.088 if radius > 0.6 else 0.08
    for i in range(spokes):
        a = (3 * i) / count * 2 * math.pi
        way = Vector((0, math.sin(a), math.cos(a)))
        end = rim - deep + 0.012
        if 3 * i in gone or 3 * i + 1 in gone or 3 * i - 1 in gone:
            end = dice.uniform(0.2, 0.36) * radius / 0.68
        # They lean outwards, towards the rim.
        start = -0.025
        lean = lambda r: Vector((start * (1 - r / rim), 0, 0))  # noqa: E731
        points = [way * r + lean(r) for r in (hub * 0.8, hub + (end - hub) * 0.35, end)]
        broke = end < rim - deep
        m.beam(points, 0.046, 0.036, shade(ASH if i % 3 else OAK, dice.uniform(0.9, 1.06)), planks[i % 6], (1, 0, 0), chamfer=0.012,
               taper=[1.1, 0.95, 0.4 if broke else 0.82])  # fmt: skip
    # The hub, turned on a lathe, with iron bands, and the box where the axle comes through.
    m.turned((-0.12, 0, 0), (0.15, 0, 0), [(0, hub * 0.8), (0.12, hub * 0.92), (0.26, hub), (0.4, hub * 1.1), (0.6, hub * 1.08), (0.72, hub * 0.92), (0.9, hub * 0.74), (1, hub * 0.68)],
             OAK, planks[4], 14)  # fmt: skip
    for x, r in ((-0.105, 0.9), (-0.048, 1.09), (0.052, 1.1), (0.125, 0.8)):
        m.turned((x - 0.013, 0, 0), (x + 0.013, 0, 0), [(0, hub * r), (0.05, hub * r + 0.007), (0.95, hub * r + 0.007), (1, hub * r)], IRON, iron, 14, (False, False))
    m.turned((0.145, 0, 0), (0.185, 0, 0), [(0, 0.036), (0.8, 0.036), (1, 0.028)], IRON, iron, 6)
    m.age(dark=0.42, reach=0.12, dusty=radius * 1.05, soil=0.42, around=(0, 0, 0))
    m.build(name, PIXELS)


def axle(m, y, z, half=0.8):
    board(m, (-half + 0.06, y, z), (half - 0.06, y, z), 0.12, 0.13, OAK, pieces=3)
    for x in (1, -1):
        m.turned((x * (half - 0.08), y, z), (x * (half + 0.24), y, z), [(0, 0.052), (0.3, 0.046), (1, 0.03)], IRON, iron, 8)


def body():
    m = craft(3)
    # The bed: beams, planks across them, and three boards on each side.
    for x in (0.4, -0.4):
        board(m, (x, -1.68, 0.88), (x, 1.68, 0.88), 0.08, 0.11, OLD, pieces=3)
    for y in (-1.5, -0.78, 0.0, 0.78, 1.5):
        board(m, (-0.715, y, 0.945), (0.715, y, 0.945), 0.07, 0.05, OAK, pieces=3)
    for i in range(6):
        x = -0.54 + i * 0.216
        board(m, (x, -1.65, 0.985), (x, 1.65 + dice.uniform(-0.02, 0.02), 0.985), 0.21, 0.028, OLD, pieces=3, wear=0.004)
    for x in (1, -1):
        for i in range(3):
            ends = [1.67 + dice.uniform(-0.012, 0.012) for _ in range(2)]
            z = 1.065 + i * 0.158
            board(m, (x * 0.64, -ends[0], z), (x * 0.64, ends[1], z), 0.152, 0.03, up=(x, 0, 0), pieces=7, wear=0.004, paint=True)
        board(m, (x * 0.64, -1.69, 1.497), (x * 0.64, 1.69, 1.497), 0.05, 0.028, ASH, pieces=4, wear=0.003)
        for y in HOOPS:
            y *= 0.965
            board(m, (x * 0.673, y, 0.955), (x * 0.673, y, 1.47), 0.062, 0.036, OAK, up=(x, 0, 0))
            for z in (1.02, 1.18, 1.32):
                bolt(m, (x * 0.691, y, z), (x, 0, 0))
        strap(m, [(x * 0.66, -1.6, 0.995), (x * 0.66, 1.6, 0.995)], 0.03, 0.008, (x, 0, 0))
        for y in (-1.665, 1.665):
            for z in (1.06, 1.38):  # irons around the corners
                side = math.copysign(1, y)
                strap(m, [(x * 0.659, y - side * 0.18, z), (x * 0.659, y + side * 0.024, z)], 0.035, 0.007, (x, 0, 0))
    for y in (-1.665, 1.665):
        side = math.copysign(1, y)
        for i in range(3):
            z = 1.065 + i * 0.158
            board(m, (-0.622, y, z), (0.622, y, z), 0.152, 0.03, up=(0, side, 0), pieces=3, wear=0.004, paint=True)
        for x in (0.42, -0.42):
            board(m, (x, y + side * 0.03, 0.98), (x, y + side * 0.03, 1.5), 0.07, 0.032, OAK, up=(0, side, 0), pieces=3)
            for z in (1.06, 1.22, 1.4):
                bolt(m, (x, y + side * 0.046, z), (0, side, 0))
    # The hoops, which show inside and below the hem.
    for y in HOOPS:
        path = []
        for i in range(13):
            a = i / 12
            x, z = arch(a, 0.952)
            path.append((x, hoop_lean(y * 0.985, a), z - 0.004))
        bow(m, path)
    m.cloth(canvas_rows(), CANVAS, sail, lambda p: Vector((0, max(-1.2, min(1.2, p.y)), 1.75)), LINING)
    for x in (1, -1):  # tied down to hooks in the sides
        for y in TIES:
            top = 1.375 + 0.015 * dice.random()
            m.rope([(x * 0.722, y - 0.03, top), (x * 0.712, y + 0.0, 1.27), (x * 0.688, y + 0.02, 1.2)], 0.008, HEMP)
            m.rope([(x * 0.722, y + 0.035, top), (x * 0.712, y + 0.025, 1.27), (x * 0.688, y + 0.02, 1.2)], 0.008, HEMP)
            m.rope([(x * 0.69, y + 0.02, 1.21), (x * 0.7, y + 0.03, 1.15), (x * 0.695, y + 0.022, 1.09)], 0.007, HEMP)
            bolt(m, (x * 0.662, y + 0.02, 1.2), (x, 0, 0), 0.018)
    # Below: what holds the rear axle, and the pole that ties it to the front.
    axle(m, REAR, REAR_RADIUS)
    board(m, (-0.62, REAR, 0.79), (0.62, REAR, 0.79), 0.11, 0.09, OLD, pieces=3)
    board(m, (0, FRONT, 0.655), (0, REAR + 0.32, 0.7), 0.09, 0.08, OAK, pieces=5)
    for x in (1, -1):
        board(m, (x * 0.42, REAR + 0.1, 0.69), (x * 0.05, REAR - 0.75, 0.68), 0.06, 0.06, OLD, pieces=3)
        strap(m, [(x * 0.52, REAR - 0.068, 0.86), (x * 0.52, REAR - 0.068, 0.61)], 0.035, 0.008, (0, -1, 0))
        strap(m, [(x * 0.52, REAR + 0.068, 0.86), (x * 0.52, REAR + 0.068, 0.61)], 0.035, 0.008, (0, 1, 0))
    brake(m)
    luggage(m)
    m.age(dark=0.3, reach=0.55, dusty=1.15, soil=0.42)
    m.build("wagon", PIXELS)


def bow(m, path):
    """Bent ash: flat, with its width along the wagon."""
    middle = Vector((0, 0, 1.9))
    for a, b in ((0, 6), (6, 12)):
        part = [Vector(p) for p in path[a : b + 1]]
        away = (part[len(part) // 2] - middle).normalized()
        m.beam(part, 0.048, 0.014, ASH, planks[1], away, chamfer=0.003)


def brake(m):
    y = REAR - REAR_RADIUS - 0.075
    board(m, (-0.83, y, 0.8), (0.83, y, 0.8), 0.07, 0.07, OAK, pieces=3)
    for x in (1, -1):
        board(m, (x * 0.88, y + 0.03, 0.72), (x * 0.88, y + 0.045, 0.88), 0.09, 0.07, DARK, up=(0, 1, 0))
    strap(m, [(-0.73, y, 0.8), (-0.755, y - 0.12, 1.2), (-0.8, y - 0.26, 1.62)], 0.032, 0.014, (1, 0, 0))
    m.turned((-0.785, y - 0.22, 1.52), (-0.81, y - 0.295, 1.72), [(0, 0.018), (0.5, 0.024), (1, 0.018)], ASH, planks[3], 7)


def cask(m, at, radius, high, color=OAK):
    x, y, z = at
    bulge = [(0, 0.86), (0.04, 0.88), (0.25, 0.97), (0.5, 1), (0.75, 0.97), (0.96, 0.88), (1, 0.86)]
    m.turned((x, y, z), (x, y, z + high), [(t, r * radius) for t, r in bulge], color, planks[5], 18, (True, False))
    m.turned((x, y, z + high - 0.03), (x, y, z + high - 0.012), [(0, radius * 0.86), (1, radius * 0.86)], shade(color, 0.85), planks[3], 18, (False, True))
    for i in range(18):  # the gaps between the staves
        a = (i + 0.5) / 18 * 2 * math.pi
        way = Vector((math.cos(a), math.sin(a), 0))
        m.rope([Vector((x, y, z + high * t)) + way * radius * (r * math.cos(math.pi / 18) - 0.0015) for t, r in bulge[1:-1]], 0.003, "#38281b", 3)
    for t, r in ((0.09, 0.915), (0.3, 0.985), (0.7, 0.985), (0.91, 0.915)):
        low = z + high * t
        m.turned((x, y, low - 0.016), (x, y, low + 0.016), [(0, radius * r), (0.05, radius * r + 0.006), (0.95, radius * r + 0.006), (1, radius * r)], RUST, iron, 18, (False, False))


def sack(m, at, size, turn=0.0, color="#c9b48c", seed=0):
    """A full sack, lying, tied at one end."""
    x, y, z = at
    wide, long, high = size
    c, s = math.cos(turn), math.sin(turn)
    rows = []
    for j in range(9):
        t = j / 8
        swell = math.sin(min(1, 0.06 + t * 1.02) * math.pi) ** 0.45 if t < 0.93 else 0.45
        row = []
        for i in range(12):
            a = i / 12 * 2 * math.pi
            lump = 1 + 0.09 * noise.noise(Vector((math.cos(a) * 1.7, t * 4, math.sin(a) * 1.7 + seed * 7)))
            p, q = math.cos(a), math.sin(a)
            p = math.copysign(abs(p) ** 0.8, p) * wide / 2 * swell * lump
            q = math.copysign(abs(q) ** 0.8, q) * high / 2 * swell * lump
            r = (t - 0.5) * long
            row.append(m.spot((x + p * c - r * s, y + p * s + r * c, z + high / 2 + q), sacking.at(0.2 + t * 0.12 * long / 0.5, 1 - abs(i / 6 - 1))))
        rows.append(row)
    m.grid(rows, color, caps=(True, True))


def lamp(m, at):
    x, y, z = at
    m.turned((x, y, z), (x, y, z + 0.05), [(0, 0.055), (0.7, 0.055), (1, 0.04)], IRON, iron, 10)
    m.turned((x, y, z + 0.05), (x, y, z + 0.17), [(0, 0.036), (0.45, 0.05), (1, 0.034)], "#cfc193", white, 10, (False, False))
    m.turned((x, y, z + 0.165), (x, y, z + 0.24), [(0, 0.05), (0.4, 0.04), (0.6, 0.026), (1, 0.03)], IRON, iron, 10)
    for side in (1, -1):
        m.rope([(x + side * 0.05, y, z + 0.03), (x + side * 0.062, y, z + 0.12), (x + side * 0.045, y, z + 0.21)], 0.005, IRON)
    m.rope([(x + 0.045, y, z + 0.2), (x + 0.03, y, z + 0.29), (x, y, z + 0.32), (x - 0.03, y, z + 0.29), (x - 0.045, y, z + 0.2)], 0.004, IRON)


def pail(m, at, radius, high, color=DARK):
    x, y, z = at
    m.turned((x, y, z), (x, y, z + high), [(0, radius * 0.8), (1, radius)], color, planks[0], 12, (True, False))
    m.turned((x, y, z + high - 0.03), (x, y, z + high - 0.02), [(0, radius * 0.95), (1, radius * 0.95)], "#17120e", white, 12, (False, True))
    for t in (0.2, 0.8):
        r = radius * (0.8 + 0.2 * t)
        m.turned((x, y, z + high * t - 0.01), (x, y, z + high * t + 0.01), [(0, r), (0.05, r + 0.005), (0.95, r + 0.005), (1, r)], IRON, iron, 12, (False, False))
    m.rope([(x - radius, y, z + high), (x - radius * 0.6, y, z + high + 0.11), (x, y, z + high + 0.15), (x + radius * 0.6, y, z + high + 0.11), (x + radius, y, z + high)], 0.005, IRON)


def luggage(m):
    # Between the wheels: water on the left, on a shelf, and the tools on the right.
    board(m, (0.86, -0.4, 0.865), (0.86, 0.1, 0.865), 0.34, 0.03, OAK, pieces=2)
    for y in (-0.33, 0.03):
        strap(m, [(0.69, y, 1.0), (0.7, y, 0.845), (1.01, y, 0.845)], 0.03, 0.008, (0.7, 0, 0.7))
    cask(m, (0.875, -0.15, 0.88), 0.175, 0.47)
    m.rope([(0.66, -0.34, 1.13), *((0.875 + 0.181 * math.sin(a), -0.15 - 0.181 * math.cos(a), 1.12) for a in (i / 10 * math.pi for i in range(11))), (0.66, 0.04, 1.13)], 0.009, HEMP)
    board(m, (0.875, -0.23, 1.352), (0.875, -0.07, 1.352), 0.14, 0.016, ASH)
    chest = (-0.82, -0.17)
    for i, z in enumerate((0.9, 1.0, 1.1)):
        for x in (-0.95, -0.72):
            board(m, (x, chest[1] - 0.32, z), (x, chest[1] + 0.32, z), 0.096, 0.02, OLD if i % 2 else OAK, up=(math.copysign(1, x + 0.83), 0, 0), pieces=2)
        for y in (chest[1] - 0.31, chest[1] + 0.31):
            board(m, (-0.94, y, z), (-0.73, y, z), 0.096, 0.02, OAK, up=(0, math.copysign(1, y - chest[1]), 0))
    board(m, (-0.835, -0.5, 0.86), (-0.835, 0.16, 0.86), 0.24, 0.02, OLD)
    board(m, (-0.84, -0.51, 1.165), (-0.84, 0.17, 1.165), 0.29, 0.024, ASH, up=(-0.12, 0, 1), pieces=3)
    for y in (-0.38, 0.04):
        strap(m, [(-0.71, y, 1.188), (-0.97, y, 1.163), (-0.985, y, 1.08)], 0.03, 0.006, (-0.5, 0, 0.8))
    for i in range(4):  # a coil of rope on it
        ring(m, (-0.84, -0.2, 1.2 + i * 0.017), 0.1 - 0.006 * (i % 2), 0.011, (0.1, 0.04 * i, 1), HEMP, 14)
    # A shovel along the boards.
    m.turned((-0.725, 0.42, 1.34), (-0.725, 1.42, 1.3), [(0, 0.014), (1, 0.016)], ASH, planks[3], 7)
    m.turned((-0.725, 0.4, 1.27), (-0.725, 0.4, 1.41), [(0, 0.014), (1, 0.014)], ASH, planks[3], 6)
    m.beam([(-0.728, 1.36, 1.302), (-0.735, 1.5, 1.296), (-0.728, 1.64, 1.29)], 0.18, 0.012, IRON, iron, (-1, 0, 0), chamfer=0.003, taper=[0.5, 1, 0.75])
    for y in (0.62, 1.2):
        ring(m, (-0.715, y, 1.325), 0.026, 0.006, (0, 1, 0), HEMP, 8)
    # Behind: a trough for the oxen, the lamp, and tar for the axles.
    for y in (1.73, 1.89):
        board(m, (-0.5, y, 1.13), (0.5, y, 1.13), 0.17, 0.02, OLD, up=(0, 1, 0), pieces=3, wear=0.003)
    board(m, (-0.5, 1.81, 1.055), (0.5, 1.81, 1.055), 0.15, 0.02, OLD, pieces=3)
    for x in (0.5, -0.5):
        board(m, (x, 1.81, 1.05), (x, 1.81, 1.23), 0.18, 0.022, OAK, up=(1, 0, 0))
        chain(m, (x * 0.94, 1.895, 1.19), (x * 0.94, 1.7, 1.45))
    lamp(m, (0.6, 1.83, 1.3))
    strap(m, [(0.6, 1.66, 1.5), (0.6, 1.72, 1.63), (0.6, 1.85, 1.63)], 0.022, 0.01, (1, 0, 0))
    pail(m, (-0.32, REAR + 0.24, 0.42), 0.085, 0.17)
    m.rope([(-0.32, REAR + 0.24, 0.73), (-0.32, REAR + 0.2, 0.86)], 0.006, HEMP)
    # A kettle and a pan for the camp.
    m.turned((0.3, 1.27, 0.5), (0.3, 1.27, 0.68), [(0, 0.06), (0.15, 0.1), (0.5, 0.115), (0.9, 0.095), (1, 0.105)], "#2b2a2a", iron, 12)
    m.rope([(0.2, 1.27, 0.67), (0.24, 1.27, 0.77), (0.3, 1.27, 0.82), (0.36, 1.27, 0.77), (0.4, 1.27, 0.67)], 0.006, IRON)
    # The seat, with a blanket over it.
    for x in (0.5, -0.5):
        strap(m, [(x, -1.58, 1.5), (x, -1.42, 1.56), (x, -1.2, 1.6), (x, -1.0, 1.52)], 0.04, 0.01)
    board(m, (-0.61, -1.3, 1.625), (0.61, -1.3, 1.625), 0.3, 0.03, OAK, pieces=3)
    blanket = []
    for j in range(9):
        t = j / 8
        fall = max(0, abs(t - 0.45) - 0.27)
        y = -1.3 + max(-0.17, min(0.17, (t - 0.45) * 0.55))
        blanket.append([(-0.42 + i * 0.09, y + 0.01 * math.sin(i * 1.7 + j), 1.655 - fall * 0.85 + 0.006 * math.sin(i * 2.3)) for i in range(7)])
    tones = ["#8c3a2e", "#8c3a2e", "#d8c9a4", "#31465c", "#8c3a2e", "#31465c", "#d8c9a4", "#8c3a2e"]
    wrap = [[m.spot(p, sacking.at(0.4 + j * 0.02, i / 6)) for i, p in enumerate(row)] for j, row in enumerate(blanket)]
    m.grid(wrap, lambda row, _column: tones[row], closed=False)
    m.sheets.append(([v for row in wrap for v in row], Vector((0, 0, 1)), wrap[4]))
    # All they own.
    for i, (x, y, z, turn) in enumerate(((0.36, -0.75, 1.0, 0.1), (-0.3, -0.8, 1.0, -0.2), (0.05, -0.72, 1.24, 1.4), (0.36, 1.3, 1.0, 0.2), (0.33, 1.22, 1.23, 1.3))):
        sack(m, (x, y, z), (0.42, 0.62, 0.27), turn, ("#cbb78f", "#d8caa8", "#b9a47c")[i % 3], i)
    for z in (1.08, 1.24, 1.4):
        for x in (-0.55, -0.05):
            board(m, (x, 0.95, z), (x, 1.55, z), 0.15, 0.02, ASH, up=(math.copysign(1, x + 0.3), 0, 0))
        board(m, (-0.55, 1.55, z), (-0.05, 1.55, z), 0.15, 0.02, OAK, up=(0, 1, 0))
        board(m, (-0.55, 0.95, z), (-0.05, 0.95, z), 0.15, 0.02, OAK, up=(0, -1, 0))
    for i in range(3):
        board(m, (-0.47 + i * 0.17, 0.93, 1.485), (-0.47 + i * 0.17, 1.57, 1.485), 0.165, 0.02, ASH)
    m.turned((-0.5, 1.22, 1.58), (0.02, 1.3, 1.58), [(0, 0.07), (0.02, 0.085), (0.5, 0.09), (0.98, 0.085), (1, 0.07)], "#5d6b4c", sacking, 12)


YOKE = (-4.36, 1.415)  # on the necks, as they are in the clips of the ox


def gear():
    m = craft(5)
    axle(m, FRONT, FRONT_RADIUS)
    board(m, (-0.58, FRONT, 0.63), (0.58, FRONT, 0.63), 0.11, 0.09, OLD, pieces=3)
    board(m, (-0.62, FRONT, 0.745), (0.62, FRONT, 0.745), 0.12, 0.13, OAK, pieces=3)
    for x in (1, -1):
        board(m, (x * 0.4, FRONT + 0.4, 0.6), (x * 0.07, FRONT - 0.75, 0.62), 0.06, 0.07, OLD, pieces=3)
        for side in (1, -1):
            strap(m, [(x * 0.5, FRONT + side * 0.066, 0.8), (x * 0.5, FRONT + side * 0.066, 0.46)], 0.035, 0.008, (0, side, 0))
    # The tongue rises between the oxen to a ring in the yoke.
    end = Vector((0, -4.55, 1.03))
    m.beam([(0, FRONT - 0.15, 0.62), (0, -2.6, 0.72), (0, -3.6, 0.86), end], 0.1, 0.09, OAK, planks[1], pieces=3, taper=[1, 0.95, 0.8, 0.62])
    strap(m, [(0, -4.44, 1.01), (0, -4.57, 1.035)], 0.075, 0.075)
    ring(m, (0, YOKE[0], 1.225), 0.085, 0.013, (0, 1, 0.1), IRON, 14)
    ring(m, (0, YOKE[0], 1.1), 0.06, 0.011, (1, 0, 0), IRON, 12)
    # The yoke, carved to lie on two necks: (x, height of its middle, how thick).
    y, z = YOKE
    half = [(0, 0.012, 0.15), (0.1, 0.012, 0.145), (0.24, 0.0, 0.11), (0.36, 0.028, 0.1), (0.52, 0.05, 0.1), (0.68, 0.028, 0.1), (0.8, 0.0, 0.115), (0.87, 0.0, 0.1)]
    line = [(-x, up, thick) for x, up, thick in reversed(half[1:])] + half
    rows = []
    for x, up, thick in line:
        rows.append([
            m.spot((x, y + 0.062 * math.copysign(abs(math.cos(a)) ** 0.7, math.cos(a)), z + up + thick / 2 * math.copysign(abs(math.sin(a)) ** 0.7, math.sin(a))),
                   planks[3].at(0.2 + (x + 0.9) * 0.29, 1 - abs(i / 5 - 1)))
            for i, a in ((i, i / 10 * 2 * math.pi) for i in range(10))
        ])  # fmt: skip
    m.grid(rows, shade(OAK, 1.05), caps=(True, True))
    strap(m, [(0, y - 0.066, z + 0.085), (0, y - 0.066, z - 0.07)], 0.05, 0.008, (0, -1, 0))
    strap(m, [(0, y + 0.066, z + 0.085), (0, y + 0.066, z - 0.07)], 0.05, 0.008, (0, 1, 0))
    for middle in (0.52, -0.52):  # a bow of hickory around each neck
        path = [(middle + 0.215, y, z + 0.16)]
        for i in range(11):
            a = i / 10 * math.pi
            path.append((middle + 0.215 * math.cos(a), y, z - 0.4 - 0.2 * math.sin(a)))
        path.append((middle - 0.215, y, z + 0.16))
        m.tube(path, [0.018] * len(path), ASH, {}, 7)
        for x in (0.215, -0.215):
            m.turned((middle + x - 0.03, y, z + 0.105), (middle + x + 0.03, y, z + 0.105), [(0, 0.008), (1, 0.008)], DARK, planks[0], 5)
    m.age(dark=0.4, reach=0.3, dusty=1.0, soil=0.4)
    m.build("gear", PIXELS)


reset()
PIXELS = picture()
body()
gear()
wheel("wheel_front", FRONT_RADIUS, 12)
wheel("wheel_rear", REAR_RADIUS, 14)
wheel("wheel_broken", REAR_RADIUS, 14, broken=True)
export(os.path.join(OUT, "wagon.glb"))
shrink(os.path.join(OUT, "wagon.glb"))
