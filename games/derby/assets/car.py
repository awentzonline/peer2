"""Builds car.glb: an old sedan, stripped for the derby, in parts that can come off.

The origin is the centre of mass, 0.74 m above the ground, as in rules/tuning.ts. All parts are
drawn in the coordinates of the car, except the wheel and the steering wheel, which turn around
their own origin. PAINT is replaced by the colour of each car.
"""
import math
import os
import sys

from modeling import Model, export, reset, sheet, slab

OUT = sys.argv[sys.argv.index("--") + 1]
PAINT, INSIDE, DARK, CHROME = "#ff00ff", "#33302e", "#17171a", "#a9adb3"
RUST, SEAT, SKIN, LAMP, TAIL = "#5b3a28", "#5a2e25", "#c98f68", "#fff1bd", "#c92a1e"
W, L = 0.93, 2.22  # half the width and length
FLOOR, WAIST, ROOF = -0.3, 0.42, 0.93


def side_profile(y):
    """Lower and upper edge of the side at this point; the front is at negative y."""
    top = WAIST - 0.05 * abs(y / L) ** 2
    bottom = FLOOR
    for wheel in (-1.38, 1.38):  # wheel arches
        d = abs(y - wheel) / 0.5
        if d < 1:
            bottom = max(bottom, -0.4 + 0.52 * math.sqrt(1 - d * d))
    return bottom, top


def beam(model, a, b, half, color, steps=5):
    """A bar that can bend."""
    rows = []
    for i in range(steps + 1):
        x, y, z = (p + (q - p) * i / steps for p, q in zip(a, b))
        rows.append([(x - half, y - half, z), (x + half, y - half, z), (x + half, y + half, z), (x - half, y + half, z)])
        if abs(b[1] - a[1]) > 1:  # along the car: a ring standing upright
            rows[-1] = [(x - half, y, z - half), (x + half, y, z - half), (x + half, y, z + half), (x - half, y, z + half)]
    sheet(model, rows, color, closed=True)


def shell():
    m = Model("shell")
    ys = [-L + 2 * L * i / 34 for i in range(35)]
    for s in (1, -1):
        rows = []
        for y in ys:
            low, high = side_profile(y)
            tuck = 0.05 * abs(y / L) ** 6
            at = [0, 0.35, 0.7, 1]
            bulge = [-0.05, 0.0, 0.0, -0.05]
            rows.append([(s * (W + b - tuck), y, low + (high - low) * t) for t, b in zip(at, bulge)])
        # The doors cover the middle: behind them, the side is a dark sill.
        front = [r for r, y in zip(rows, ys) if y <= -0.7]
        back = [r for r, y in zip(rows, ys) if y >= 0.72]
        sheet(m, front, PAINT)
        sheet(m, back, PAINT)
        m.box((0.08, 1.5, 0.16), (s * (W - 0.07), 0, FLOOR + 0.08), DARK, bevel=0)
        for y in (-1.38, 1.38):  # wheel wells
            m.box((0.3, 0.95, 0.06), (s * (W - 0.22), y, 0.17), DARK, bevel=0)
            m.box((0.05, 0.95, 0.5), (s * (W - 0.36), y, -0.08), DARK, bevel=0)
        # Pillars and window frames.
        for y0, y1 in ((-0.94, -0.5), (0.68, 0.62), (1.5, 1.04)):
            beam(m, (s * (W - 0.07), y0, WAIST - 0.04), (s * 0.7, y1, ROOF - 0.03), 0.035, PAINT)
        beam(m, (s * 0.69, -0.52, ROOF - 0.03), (s * 0.69, 1.06, ROOF - 0.04), 0.035, PAINT)
    # Nose and tail between the lamps.
    slab(m, [(-W + 0.03, -L, -0.22), (W - 0.03, -L, -0.22), (W - 0.03, -L, 0.35), (-W + 0.03, -L, 0.35)], 0.05, DARK, 8, 3)
    slab(m, [(W - 0.03, L, -0.22), (-W + 0.03, L, -0.22), (-W + 0.03, L, 0.36), (W - 0.03, L, 0.36)], 0.05, PAINT, 8, 3)
    for i in range(7):
        m.box((1.0, 0.03, 0.03), (0, -L - 0.02, -0.1 + i * 0.06), CHROME, bevel=0)
    for s in (1, -1):
        m.tube(0.125, 0.06, (s * 0.7, -L - 0.02, 0.12), LAMP, turn=(90, 0, 0), sides=12)
        m.box((0.3, 0.04, 0.13), (s * 0.7, L + 0.01, 0.18), TAIL, bevel=0)
    slab(m, [(-0.68, -0.5, ROOF), (0.68, -0.5, ROOF), (0.68, 1.05, ROOF - 0.02), (-0.68, 1.05, ROOF - 0.02)], 0.05, PAINT, 6, 6, 0.05)
    # Under the panels: engine and an empty boot.
    m.box((1.75, 4.2, 0.07), (0, 0, FLOOR), DARK, bevel=0)
    m.box((0.62, 0.8, 0.36), (0, -1.42, 0.02), "#5d6067", bevel=0.04)
    m.tube(0.24, 0.12, (0, -1.42, 0.25), "#b5542b", sides=12)
    for s in (1, -1):
        m.box((0.1, 0.7, 0.12), (s * 0.36, -1.42, 0.16), "#8a8d93", bevel=0)
        m.tube(0.05, 0.9, (s * 0.45, 1.0, FLOOR - 0.02), RUST, turn=(90, 0, 0), sides=6)
    m.box((1.5, 0.05, 0.55), (0, -0.93, 0.05), DARK, bevel=0)
    m.box((1.5, 0.05, 0.6), (0, 1.42, 0.06), DARK, bevel=0)
    m.box((0.6, 0.45, 0.3), (0, 1.8, -0.1), "#a03324", bevel=0.03)  # fuel can
    # Inside: dashboard, seat, cage, driver.
    m.box((1.55, 0.3, 0.2), (0, -0.78, 0.3), INSIDE, bevel=0.03)
    m.box((0.5, 0.04, 0.13), (0.38, -0.62, 0.34), DARK, bevel=0)
    for x in (0.28, 0.48):
        m.tube(0.05, 0.02, (x, -0.595, 0.34), "#e9e2cc", turn=(90, 0, 0), sides=12)
    m.box((0.55, 0.5, 0.14), (0.38, 0.12, -0.14), SEAT)
    m.box((0.55, 0.13, 0.62), (0.38, 0.4, 0.14), SEAT, turn=(-10, 0, 0))
    for s in (1, -1):
        m.tube(0.03, 1.12, (s * 0.64, 0.6, 0.3), CHROME, sides=6)
    m.tube(0.03, 1.28, (0, 0.6, 0.84), CHROME, turn=(0, 90, 0), sides=6)
    m.tube(0.025, 1.6, (0, 0.6, 0.3), CHROME, turn=(0, 52, 0), sides=6)
    m.build()

    d = Model("driver")
    d.box((0.42, 0.26, 0.5), (0.38, 0.2, 0.18), "#d9d4c7", bevel=0.06)
    for s in (1, -1):
        d.box((0.11, 0.46, 0.11), (0.38 + s * 0.2, -0.1, 0.26), "#d9d4c7", turn=(12, 0, s * -9))
        d.ball((0.12, 0.12, 0.12), (0.38 + s * 0.15, -0.36, 0.31), DARK)
    d.ball((0.27, 0.3, 0.3), (0.38, 0.16, 0.6), "#e8e6df", detail=2)
    d.box((0.21, 0.06, 0.1), (0.38, 0.03, 0.6), DARK, bevel=0.02)
    d.build()


def panels():
    hood = Model("hood")
    slab(hood, [(-0.84, -2.2, 0.36), (0.84, -2.2, 0.36), (0.86, -0.93, 0.43), (-0.86, -0.93, 0.43)], 0.04, PAINT, 8, 7, 0.05)
    hood.build()
    trunk = Model("trunk")
    slab(trunk, [(-0.85, 1.42, 0.43), (0.85, 1.42, 0.43), (0.83, 2.21, 0.38), (-0.83, 2.21, 0.38)], 0.04, PAINT, 8, 5, 0.03)
    trunk.build()
    for name, s in (("doorLeft", 1), ("doorRight", -1)):
        door = Model(name)
        x = s * W
        near, far = (-0.7, 0.72) if s > 0 else (0.72, -0.7)
        slab(door, [(x, near, FLOOR + 0.1), (x, far, FLOOR + 0.1), (x - s * 0.05, far, WAIST), (x - s * 0.05, near, WAIST)], 0.06, PAINT, 6, 4, 0.02)
        door.box((0.03, 0.16, 0.03), (s * (W + 0.02), 0.5, 0.28), CHROME, bevel=0)
        door.build()
    for name, s in (("bumperFront", -1), ("bumperRear", 1)):
        bumper = Model(name)
        y = s * (L + 0.1)
        rows = []
        for i in range(13):
            x = -0.98 + 1.96 * i / 12
            back = 0.14 * (abs(x) / 0.98) ** 4 * -s
            ring = [(0.05, 0.09), (-0.05, 0.09), (-0.05, -0.09), (0.05, -0.09)]
            rows.append([(x, y + back + a, -0.12 + b) for a, b in ring])
        sheet(bumper, rows, CHROME, closed=True)
        for x in (-0.5, 0.5):
            bumper.box((0.08, 0.16, 0.08), (x, y - s * 0.08, -0.12), DARK, bevel=0)
        bumper.build()


def wheels():
    wheel = Model("wheel")
    wheel.tube(0.36, 0.24, (0, 0, 0), "#1f1f21", turn=(0, 90, 0), sides=18)
    wheel.tube(0.22, 0.25, (0, 0, 0), CHROME, turn=(0, 90, 0), sides=12)
    wheel.tube(0.08, 0.28, (0, 0, 0), DARK, turn=(0, 90, 0), sides=8)
    for i in range(9):  # tread, which also makes the turning visible
        a = i / 9 * 2 * math.pi
        wheel.box((0.25, 0.05, 0.03), (0, 0.355 * math.sin(a), 0.355 * math.cos(a)), "#101011", turn=(-math.degrees(a), 0, 0), bevel=0)
    for i in range(5):
        a = i / 5 * 2 * math.pi
        wheel.box((0.262, 0.05, 0.05), (0, 0.15 * math.sin(a), 0.15 * math.cos(a)), DARK, bevel=0)
    wheel.build()
    hub = Model("hub")
    hub.tube(0.13, 0.12, (0, 0, 0), RUST, turn=(0, 90, 0), sides=8)
    hub.build()
    steering = Model("steering")
    for i in range(14):
        a = i / 14 * 2 * math.pi
        steering.box((0.09, 0.025, 0.028), (0.19 * math.cos(a), 0, 0.19 * math.sin(a)), DARK, turn=(0, -math.degrees(a) + 90, 0), bevel=0)
    steering.box((0.36, 0.02, 0.04), (0, 0, 0), CHROME, bevel=0)
    steering.box((0.04, 0.02, 0.19), (0, 0, -0.09), CHROME, bevel=0)
    steering.tube(0.045, 0.04, (0, 0, 0), DARK, turn=(90, 0, 0), sides=10)
    steering.build()


reset()
shell()
panels()
wheels()
export(os.path.join(OUT, "car.glb"))
