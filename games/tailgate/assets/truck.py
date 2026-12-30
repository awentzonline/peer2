"""Builds truck.glb: a square old pickup on big tyres, in parts that can bend and come off.

Drawn in the coordinates of `TRUCK` and `WHEEL` in rules/tuning.ts, with the front at -y: a test compares them.
Wheel and steering wheel turn around their own origin. PAINT is replaced by the colour of each truck.
"""
import math
import os
import random
import sys

from modeling import Model, export, reset, sheet, slab
from shrink import shrink

OUT = sys.argv[sys.argv.index("--") + 1]
PAINT, PRIMER, DARK, CHROME = "#ff00ff", "#a8987c", "#1b1a1c", "#b4b8be"
INSIDE, SEAT, LAMP, TAIL, RUST = "#3a342e", "#7a4a34", "#fff1bd", "#c92a1e", "#6a3f28"
W = 0.95
FRONT, REAR, BOTTOM, WAIST, ROOF = 2.6, -2.88, -0.35, 0.5, 1.22
CAB, BACK, FLOOR = 0.95, -0.62, 0.05
AXLES, ARCH, HUB = (1.72, -1.72), 0.58, -0.4
rng = random.Random(7)


def at(ahead, side, up):
    """From how the rules see it; `side` is to the left."""
    return (side, -ahead, up)


def edges(ahead):
    """Lower and upper edge of the side at this point."""
    low = BOTTOM
    for axle in AXLES:
        d = abs(ahead - axle) / ARCH
        if d < 1:
            low = max(low, HUB + ARCH * math.sqrt(1 - d * d))
    return low, WAIST - (0.03 * max(0, ahead - 2) if ahead > 0 else 0)


def side(m, s, start, end, color, count):
    """A stretch of bodywork with a crease along it and flared arches."""
    rows = []
    for i in range(count + 1):
        x = start + (end - start) * i / count
        low, high = edges(x)
        flare = max(0, 1 - min(abs(x - axle) for axle in AXLES) / 0.72) * 0.07
        row = []
        for t, out in ((0, 0.0), (0.3, 0.0), (0.55, 0.02), (0.62, 0.045), (0.7, 0.02), (1, -0.03)):
            row.append(at(x, s * (W + out + flare * (1 - t)), low + (high - low) * t))
        rows.append(row)
    sheet(m, rows, color)
    # The lip of the arches and the lower edge, folded inwards.
    sheet(m, [[row[0], (row[0][0] - s * 0.12, row[0][1], row[0][2] + 0.01)] for row in rows], DARK)


def bar(m, path, half, color):
    """A square tube with points in between."""
    rows = []
    for i, p in enumerate(path):
        a, b = path[max(0, i - 1)], path[min(len(path) - 1, i + 1)]
        way = max(range(3), key=lambda k: abs(b[k] - a[k]))
        one, two = [k for k in range(3) if k != way]
        ring = []
        for u, v in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
            q = list(p)
            q[one] += u * half
            q[two] += v * half
            ring.append(tuple(q))
        rows.append(ring)
    sheet(m, rows, color, closed=True)


def line(a, b, steps=5):
    return [tuple(p + (q - p) * i / steps for p, q in zip(a, b)) for i in range(steps + 1)]


def shell():
    m = Model("shell")
    for s in (1, -1):
        side(m, s, FRONT, CAB, PAINT, 18)
        side(m, s, BACK - 0.05, REAR, PAINT, 24)
        side(m, s, BACK + 0.12, BACK - 0.03, PAINT, 2)
        m.box((0.1, 1.5, 0.12), at(0.2, s * (W - 0.08), BOTTOM + 0.06), DARK, bevel=0)
        m.box((0.07, 1.4, 0.05), at(0.2, s * (W + 0.05), BOTTOM - 0.04), CHROME, bevel=0)  # to step on
        for axle in AXLES:
            m.box((0.45, 1.2, 0.05), at(axle, s * (W - 0.24), HUB + ARCH + 0.02), DARK, bevel=0)
            m.box((0.05, 1.2, 0.6), at(axle, s * (W - 0.46), -0.12), DARK, bevel=0)
            m.box((0.34, 0.03, 0.3), at(axle - 0.64, s * (W - 0.14), -0.52), DARK, bevel=0)  # mud flaps
        # Posts and the frame of the roof.
        bar(m, line(at(CAB, s * (W - 0.05), WAIST - 0.03), at(0.5, s * 0.8, ROOF - 0.05)), 0.035, PAINT)
        bar(m, line(at(BACK + 0.06, s * (W - 0.05), WAIST - 0.03), at(BACK + 0.12, s * 0.8, ROOF - 0.05)), 0.05, PAINT)
        bar(m, line(at(0.5, s * 0.8, ROOF - 0.04), at(BACK + 0.12, s * 0.8, ROOF - 0.04)), 0.035, PAINT)
        # Inner walls of the bed and the rail on top.
        slab(m, [at(BACK - 0.08, s * 0.84, FLOOR), at(REAR, s * 0.84, FLOOR), at(REAR, s * 0.86, WAIST), at(BACK - 0.08, s * 0.86, WAIST)], 0.03, INSIDE, 10, 3)
        bar(m, line(at(BACK - 0.06, s * 0.89, WAIST + 0.01), at(REAR, s * 0.89, WAIST + 0.01), 10), 0.05, PAINT)
        # Behind the cab: a stack each.
        m.tube(0.055, 1.35, at(BACK - 0.16, s * 0.76, 0.95), CHROME, sides=10)
        m.tube(0.075, 0.6, at(BACK - 0.16, s * 0.76, 0.72), "#8f9299", sides=10)
        m.tube(0.06, 0.12, at(BACK - 0.18, s * 0.76, 1.66), DARK, turn=(25, 0, 0), sides=10)
    slab(m, [at(0.52, 0.82, ROOF), at(0.52, -0.82, ROOF), at(BACK + 0.08, -0.82, ROOF), at(BACK + 0.08, 0.82, ROOF)], 0.06, PAINT, 8, 8, 0.04)
    slab(m, [at(BACK, -W + 0.06, FLOOR), at(BACK, W - 0.06, FLOOR), at(BACK, W - 0.06, WAIST + 0.05), at(BACK, -W + 0.06, WAIST + 0.05)], 0.06, PAINT, 8, 4)
    # The floor of the bed, of planks, and what lies about there.
    for i in range(7):
        m.box((0.235, 2.2, 0.05), at((BACK + REAR) / 2, -0.72 + i * 0.24, FLOOR - 0.03), ("#7d6a4e", "#6f5d44", "#86735a")[i % 3], bevel=0)
    for i in range(9):  # empty cans
        x, y = rng.uniform(-0.75, 0.75), rng.uniform(-2.75, -0.8)
        m.tube(0.033, 0.12, at(y, x, FLOOR + 0.035), rng.choice(["#c23a2e", "#d8d9dc", "#3f6fb0"]), turn=(90, 0, rng.uniform(0, 180)), sides=8)
    m.box((0.42, 0.3, 0.3), at(-0.86, 0.02, FLOOR + 0.16), "#c23a2e", bevel=0.02)  # the cooler
    m.box((0.44, 0.32, 0.07), at(-0.86, 0.02, FLOOR + 0.34), "#ece8de", bevel=0.02)
    # Below: frame, tank, axles.
    for s in (1, -1):
        m.box((0.1, 5.1, 0.12), at(-0.15, s * 0.4, BOTTOM - 0.02), DARK, bevel=0)
    m.box((1.7, 1.55, 0.06), at(0.15, 0, BOTTOM + 0.03), DARK, bevel=0)
    m.box((0.7, 0.9, 0.42), at(1.6, 0, 0.06), "#5d6067", bevel=0.04)
    m.tube(0.26, 0.14, at(1.6, 0, 0.36), "#b5542b", sides=12)
    for s in (1, -1):
        m.box((0.12, 0.8, 0.13), at(1.6, s * 0.36, 0.22), "#8a8d93", bevel=0)
    m.box((1.72, 0.05, 0.75), at(CAB, 0, 0.1), DARK, bevel=0)
    # A nose with round lamps and a grille that has seen a lot.
    slab(m, [at(FRONT, W - 0.02, BOTTOM + 0.1), at(FRONT, -W + 0.02, BOTTOM + 0.1), at(FRONT, -W + 0.02, 0.46), at(FRONT, W - 0.02, 0.46)], 0.05, PAINT, 10, 5)
    m.box((1.62, 0.05, 0.36), at(FRONT + 0.045, 0, 0.2), DARK, bevel=0)
    for i in range(9):
        if i != 6:
            m.box((0.035, 0.05, 0.32), at(FRONT + 0.075, -0.44 + i * 0.11, 0.2), CHROME, bevel=0)
    for s in (1, -1):
        m.tube(0.15, 0.06, at(FRONT + 0.05, s * 0.66, 0.2), CHROME, turn=(90, 0, 0), sides=14)
        m.tube(0.12, 0.08, at(FRONT + 0.06, s * 0.66, 0.2), LAMP, turn=(90, 0, 0), sides=14)
        m.box((0.13, 0.06, 0.34), at(REAR - 0.005, s * 0.86, 0.22), TAIL, bevel=0)
    # Inside: bench, dashboard.
    m.box((1.6, 0.55, 0.16), at(-0.2, 0, -0.08), SEAT)
    m.box((1.6, 0.14, 0.7), at(-0.48, 0, 0.26), SEAT, turn=(-8, 0, 0))
    m.box((1.66, 0.3, 0.22), at(0.78, 0, 0.36), INSIDE, bevel=0.03)
    for x in (0.2, 0.42):
        m.tube(0.05, 0.02, at(0.62, x, 0.4), "#e9e2cc", turn=(90, 0, 0), sides=12)
    for y in (0.16, -0.14):  # fuzzy dice
        m.box((0.07, 0.07, 0.07), at(0.45, 0.04, 0.92 + y * 0.3), "#ece8de", turn=(20, 30, 10), bevel=0.01)
    m.box((0.05, 0.02, 0.3), at(0.46, 0.04, 1.08), DARK, bevel=0)
    # An antenna.
    m.tube(0.008, 1.15, at(0.85, -0.86, 1.05), DARK, turn=(-12, 0, 0), sides=4)
    m.build()

    glass = Model("glass")
    slab(glass, [at(0.93, 0.84, WAIST), at(0.93, -0.84, WAIST), at(0.52, -0.76, ROOF - 0.06), at(0.52, 0.76, ROOF - 0.06)], 0.012, "#a8c4c8", 6, 4)
    glass.build()


def panels():
    hood = Model("hood")
    slab(hood, [at(FRONT, -W + 0.04, 0.485), at(FRONT, W - 0.04, 0.485), at(CAB + 0.02, W - 0.04, 0.53), at(CAB + 0.02, -W + 0.04, 0.53)], 0.04, PAINT, 10, 9, 0.05)
    slab(hood, [at(2.1, -0.24, 0.6), at(2.1, 0.24, 0.6), at(1.3, 0.24, 0.63), at(1.3, -0.24, 0.63)], 0.1, DARK, 4, 4)
    # Horns, of a bull that lost.
    for s in (1, -1):
        for i in range(7):
            a, b = i / 7, (i + 1) / 7
            p = lambda t: at(FRONT - 0.16, s * (0.08 + 0.62 * math.sin(t * 1.5)), 0.6 + 0.34 * t**2.2)  # noqa: E731
            q, r = p(a), p(b)
            rows = [[(c[0], c[1] + math.cos(k) * w, c[2] + math.sin(k) * w) for k in (0, 1.57, 3.14, 4.71)] for c, w in ((q, 0.055 * (1 - a) + 0.012), (r, 0.055 * (1 - b) + 0.012))]
            sheet(hood, rows, "#e6dcc4" if i < 5 else "#4a3f36", closed=True)
    hood.box((0.24, 0.12, 0.1), at(FRONT - 0.16, 0, 0.6), "#6b4a2b", bevel=0.02)
    hood.build()

    for name, s, color in (("doorNear", -1, PRIMER), ("doorFar", 1, PAINT)):
        door = Model(name)
        side(door, s, CAB - 0.01, BACK + 0.13, color, 9)
        slab(door, [at(CAB - 0.05, s * (W - 0.06), BOTTOM + 0.05), at(BACK + 0.15, s * (W - 0.06), BOTTOM + 0.05), at(BACK + 0.15, s * (W - 0.08), WAIST), at(CAB - 0.05, s * (W - 0.08), WAIST)], 0.03, INSIDE, 5, 3)
        door.box((0.03, 0.17, 0.035), at(-0.3, s * (W + 0.03), 0.3), CHROME, bevel=0)
        door.box((0.16, 0.03, 0.18), at(0.72, s * (W + 0.12), 0.64), CHROME, bevel=0.01)
        door.box((0.13, 0.012, 0.15), at(0.7, s * (W + 0.12), 0.64), "#9fb4bd", bevel=0)
        door.build()

    gate = Model("tailgate")
    slab(gate, [at(REAR - 0.04, 0.8, FLOOR), at(REAR - 0.04, -0.8, FLOOR), at(REAR - 0.04, -0.8, WAIST), at(REAR - 0.04, 0.8, WAIST)], 0.06, PAINT, 8, 4)
    gate.box((0.3, 0.02, 0.07), at(REAR - 0.1, 0, 0.4), CHROME, bevel=0)
    gate.box((0.36, 0.012, 0.13), at(REAR - 0.1, 0.5, 0.18), "#ece8de", bevel=0)
    gate.build()

    for name, x, s in (("bumperFront", FRONT + 0.1, 1), ("bumperRear", REAR - 0.02, -1)):
        bumper = Model(name)
        rows = []
        for i in range(13):
            y = -1.02 + 2.04 * i / 12
            back = 0.12 * (abs(y) / 1.02) ** 4 * s
            rows.append([at(x - back + a, y, -0.24 + b) for a, b in ((0.05, 0.11), (-0.05, 0.11), (-0.05, -0.11), (0.05, -0.11))])
        sheet(bumper, rows, CHROME, closed=True)
        if s > 0:  # a bull bar
            for y in (-0.42, 0.42):
                bar(bumper, line(at(x + 0.05, y, -0.3), at(x + 0.05, y, 0.42)), 0.03, DARK)
            for z in (0.1, 0.42):
                bar(bumper, line(at(x + 0.05, -0.62, z), at(x + 0.05, 0.62, z), 8), 0.03, DARK)
        else:
            bumper.box((0.42, 0.02, 0.16), at(x - 0.06, -0.55, -0.24), "#ece8de", bevel=0)
            for y in (0.0,):  # a hitch with two reasons to look at it
                bumper.box((0.09, 0.2, 0.09), at(x - 0.1, y, -0.38), DARK, bevel=0)
                for z in (0.04, -0.04):
                    bumper.ball((0.09, 0.09, 0.13), at(x - 0.16, y + z, -0.5), CHROME, detail=2)
        bumper.build()

    lights = Model("lightbar")
    y0 = BACK - 0.12
    for s in (1, -1):
        bar(lights, line(at(y0, s * 0.62, WAIST - 0.1), at(y0, s * 0.62, ROOF + 0.12), 6), 0.035, DARK)
    bar(lights, line(at(y0, 0.65, ROOF + 0.12), at(y0, -0.65, ROOF + 0.12), 8), 0.035, DARK)
    for i in range(4):
        x = -0.48 + i * 0.32
        lights.tube(0.11, 0.1, at(y0 + 0.02, x, ROOF + 0.26), DARK, turn=(90, 0, 0), sides=12)
        lights.tube(0.09, 0.03, at(y0 + 0.08, x, ROOF + 0.26), LAMP, turn=(90, 0, 0), sides=12)
    lights.build()

    tail = Model("coontail")  # hangs from its origin
    for i in range(7):
        r = (0.03, 0.05, 0.062, 0.066, 0.06, 0.045, 0.02)[i]
        tail.tube(r, 0.075, (0, 0, -0.04 - i * 0.068), "#7d6d58" if i % 2 else "#2c2520", sides=8, taper=0.86)
    tail.build()


def wheels():
    wheel = Model("wheel")
    wheel.tube(0.44, 0.34, (0, 0, 0), "#232224", turn=(0, 90, 0), sides=22)
    wheel.tube(0.37, 0.36, (0, 0, 0), "#1c1b1d", turn=(0, 90, 0), sides=22)
    for i in range(16):  # tread, which also makes the turning visible
        a = i / 16 * 2 * math.pi
        for s in (1, -1):
            b = a + s * 0.1
            wheel.box((0.17, 0.085, 0.05), (s * 0.09, 0.44 * math.sin(b), 0.44 * math.cos(b)), "#171618", turn=(-math.degrees(b), 0, 0), bevel=0)
    wheel.tube(0.24, 0.35, (0, 0, 0), CHROME, turn=(0, 90, 0), sides=14)
    wheel.tube(0.19, 0.362, (0, 0, 0), "#4a4b50", turn=(0, 90, 0), sides=14)
    for i in range(6):
        a = i / 6 * 2 * math.pi
        wheel.box((0.372, 0.07, 0.17), (0, 0.11 * math.sin(a), 0.11 * math.cos(a)), CHROME, turn=(-math.degrees(a), 0, 0), bevel=0)
    wheel.tube(0.06, 0.4, (0, 0, 0), RUST, turn=(0, 90, 0), sides=8)
    wheel.build()
    axle = Model("axle")
    axle.tube(0.05, 1.5, (0, 0, 0), DARK, turn=(0, 90, 0), sides=8)
    axle.ball((0.3, 0.3, 0.26), (0.1, 0, 0), DARK, detail=2)
    axle.build()
    steering = Model("steering")
    for i in range(14):
        a = i / 14 * 2 * math.pi
        steering.box((0.09, 0.025, 0.028), (0.19 * math.cos(a), 0, 0.19 * math.sin(a)), DARK, turn=(0, -math.degrees(a) + 90, 0), bevel=0)
    steering.box((0.36, 0.02, 0.04), (0, 0, 0), CHROME, bevel=0)
    steering.build()


reset()
shell()
panels()
wheels()
path = os.path.join(OUT, "truck.glb")
export(path)
shrink(path)
