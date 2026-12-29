"""Builds props.glb and scenery.glb. The game picks models from them by name."""
import math
import os
import random
import sys

from modeling import Model, export, reset, sheet

OUT = sys.argv[sys.argv.index("--") + 1]
WOOD, DARK, PALE, IRON = "#8a6238", "#4f3621", "#b89468", "#5c6066"
CANVAS, STONE = "#ece2ca", "#8d877c"
random.seed(1848)


def wheel(name, radius):
    """Turns around the origin, along x."""
    m = Model(name)
    for i in range(14):
        a = (i + 0.5) / 14 * 2 * math.pi
        size = (0.09, radius * 0.47, 0.09)
        at = (0, math.sin(a) * radius, -math.cos(a) * radius)
        m.box(size, at, DARK, turn=(math.degrees(a), 0, 0), bevel=0)
        m.box((0.1, radius * 0.48, 0.02), [v * 1.07 for v in at], IRON, turn=(math.degrees(a), 0, 0), bevel=0)
    for i in range(6):
        m.box((0.05, 0.05, radius * 1.9), (0, 0, 0), WOOD, turn=(i * 30, 0, 0), bevel=0)
    m.tube(0.12, 0.2, (0, 0, 0), DARK, turn=(0, 90, 0), sides=8)
    m.build()


def props():
    reset()
    wagon = Model("wagon")  # without wheels; the oxen go in front, at negative y
    wagon.box((1.3, 3.3, 0.1), (0, 0, 0.95), WOOD, bevel=0)
    for x in (0.64, -0.64):
        wagon.box((0.07, 3.4, 0.55), (x, 0, 1.2), "#4d7285", bevel=0.01)
        wagon.box((0.09, 3.4, 0.06), (x, 0, 1.49), PALE, bevel=0)
    for y in (1.68, -1.68):
        wagon.box((1.3, 0.07, 0.6), (0, y, 1.22), "#4d7285", bevel=0.01)
    for y in (1.05, -1.1):
        wagon.box((1.75, 0.12, 0.12), (0, y, 0.68 if y > 0 else 0.55), DARK, bevel=0)
    wagon.box((0.1, 3.4, 0.1), (0, -3.1, 0.72), PALE, bevel=0)  # the tongue
    # The yoke lies on the necks of the oxen, with a bow around each.
    wagon.box((1.6, 0.13, 0.12), (0, -4.36, 1.54), WOOD)
    wagon.box((0.06, 0.06, 0.8), (0, -4.36, 1.12), PALE, bevel=0)
    for x in (0.52, -0.52):
        for side in (0.22, -0.22):
            wagon.box((0.035, 0.035, 0.62), (x + side, -4.36, 1.24), PALE, bevel=0)
        wagon.box((0.475, 0.035, 0.035), (x, -4.36, 0.93), PALE, bevel=0)
    wagon.box((1.0, 0.36, 0.06), (0, -1.25, 1.62), WOOD, bevel=0.01)
    rows = []
    for i in range(9):  # the bonnet, sagging between its hoops, open at both ends
        t = i / 8
        y = -1.75 + 3.5 * t
        flare = 1 + 0.1 * abs(2 * t - 1) ** 3
        sag = 0.045 if i % 2 else 0
        rows.append([
            (0.72 * math.cos(a) * flare, y + (2 * t - 1) * 0.22 * math.sin(a), 1.5 + (1.28 - sag) * math.sin(a) ** 0.8 * flare)
            for a in [j / 10 * math.pi for j in range(11)]
        ])  # fmt: skip
    sheet(wagon, rows, CANVAS)
    sheet(wagon, [[(x * 0.96, y, 1.5 + (z - 1.5) * 0.96) for x, y, z in reversed(row)] for row in rows], "#b8ab8c")
    wagon.tube(0.2, 0.5, (0.86, 0.35, 1.05), WOOD, sides=9)  # the water barrel
    for z in (0.9, 1.2):
        wagon.tube(0.21, 0.05, (0.86, 0.35, z), IRON, sides=9)
    wagon.build()
    wheel("wheel_front", 0.52)
    wheel("wheel_rear", 0.68)

    fire = Model("campfire")
    for i in range(9):
        a = i / 9 * 2 * math.pi
        size = random.uniform(0.2, 0.3)
        fire.box((size, size, size * 0.7), (0.62 * math.cos(a), 0.62 * math.sin(a), 0.08), STONE, turn=(0, 0, i * 47), bevel=0.05)
    for i in range(5):
        a = i / 5 * 2 * math.pi
        fire.tube(0.055, 0.8, (0.17 * math.cos(a), 0.17 * math.sin(a), 0.26), DARK, turn=(0, 48, math.degrees(a)), sides=6)
    fire.ball((0.5, 0.5, 0.2), (0, 0, 0.1), "#ffb347", glow=True)
    for x in (1, -1):
        fire.tube(0.03, 1.5, (x * 0.8, 0, 0.7), DARK, sides=5)
    fire.tube(0.03, 1.8, (0, 0, 1.4), DARK, turn=(0, 90, 0), sides=5)
    fire.tube(0.2, 0.26, (0, 0, 0.92), "#1d1e21", sides=9, taper=1.15)
    fire.tube(0.01, 0.4, (0, 0, 1.2), "#1d1e21", sides=4)
    fire.build()

    flag = Model("flag")
    flag.tube(0.035, 2.6, (0, 0, 1.3), PALE, sides=6)
    flag.box((0.03, 0.9, 0.5), (0, 0.46, 2.3), "#d8402e", bevel=0)
    flag.box((0.034, 0.9, 0.1), (0, 0.46, 2.3), CANVAS, bevel=0)
    for i in range(4):
        flag.box((0.24, 0.2, 0.16), (0.16 * math.cos(i * 1.6), 0.16 * math.sin(i * 1.6), 0.06), STONE, turn=(0, 0, i * 40), bevel=0.04)
    flag.build()

    for name, color, mark in (("sign_good", "#5b93b8", "drop"), ("sign_bad", "#1f1c1a", "skull")):
        sign = Model(name)
        sign.box((0.1, 0.1, 1.5), (0, 0.06, 0.75), DARK, bevel=0.01)
        sign.box((0.95, 0.07, 0.7), (0, 0, 1.45), PALE, turn=(0, 4, 0), bevel=0.01)
        if mark == "drop":
            sign.ball((0.32, 0.06, 0.32), (0, -0.04, 1.38), color)
            sign.tube(0.13, 0.26, (0, -0.04, 1.58), color, sides=6, taper=0.05)
        else:
            sign.ball((0.38, 0.06, 0.34), (0, -0.04, 1.5), color)
            sign.box((0.2, 0.05, 0.16), (0, -0.04, 1.32), color, bevel=0)
            for x in (0.085, -0.085):
                sign.box((0.09, 0.03, 0.09), (x, -0.075, 1.5), PALE, bevel=0)
        sign.build()

    crate = Model("crate")
    crate.box((0.7, 0.5, 0.45), (0, 0, 0.24), WOOD, bevel=0.01)
    for z in (0.08, 0.4):
        crate.box((0.74, 0.54, 0.08), (0, 0, z), PALE, bevel=0)
    crate.build()
    medicine = Model("medicine")
    medicine.box((0.6, 0.36, 0.4), (0, 0, 0.2), "#e8e0cf", bevel=0.03)
    medicine.box((0.26, 0.38, 0.09), (0, 0, 0.22), "#b8291e", bevel=0)
    medicine.box((0.09, 0.38, 0.26), (0, 0, 0.22), "#b8291e", bevel=0)
    medicine.build()

    grave = Model("grave")
    grave.box((0.8, 1.7, 0.22), (0, -0.7, 0.06), "#6b4d32", bevel=0.09)
    grave.box((0.1, 0.07, 1.1), (0, 0.2, 0.5), PALE, turn=(3, -4, 0), bevel=0.01)
    grave.box((0.6, 0.07, 0.1), (0.02, 0.18, 0.78), PALE, turn=(3, -7, 0), bevel=0.01)
    grave.build()
    remains = Model("remains")
    remains.box((1.0, 1.6, 0.02), (0, 0, 0.02), "#5a1712", turn=(0, 0, 20), bevel=0)
    for i in range(5):
        for x in (1, -1):
            remains.tube(0.022, 0.34, (x * 0.13, -0.2 + i * 0.1, 0.12), "#e3d9c0", turn=(0, x * 38, 0), sides=4, taper=0.6)
    remains.tube(0.03, 0.8, (0, 0, 0.05), "#e3d9c0", turn=(90, 0, 0), sides=5)
    remains.ball((0.2, 0.24, 0.2), (0.06, 0.5, 0.1), "#e8dfc8")
    remains.build()

    rifle = Model("rifle")  # the grip is at the origin, the barrel points up, the lock to -y
    rifle.tube(0.02, 0.85, (0, 0.0, 0.62), "#3a3d42", sides=6)
    rifle.box((0.045, 0.06, 0.5), (0, 0.025, 0.4), WOOD, bevel=0.01)
    rifle.box((0.05, 0.09, 0.22), (0, 0.01, 0.08), "#77706a", bevel=0.01)
    rifle.box((0.05, 0.11, 0.34), (0, 0.055, -0.2), WOOD, turn=(-10, 0, 0), bevel=0.015, taper=0.7)
    rifle.build()
    knife = Model("knife")
    knife.box((0.03, 0.045, 0.12), (0, 0, 0), DARK, bevel=0)
    knife.box((0.012, 0.05, 0.24), (0, 0, 0.18), "#c4c9ce", bevel=0, taper=0.4)
    knife.build()
    meat = Model("meat")  # on somebody's back
    meat.box((0.42, 0.24, 0.5), (0, 0, 0), "#8c2f26", bevel=0.08)
    meat.box((0.44, 0.1, 0.1), (0, 0.04, 0.12), "#e3c9a8", bevel=0.02)
    meat.tube(0.025, 0.7, (0, 0.13, 0), "#c8b48a", turn=(0, 40, 0), sides=5)
    meat.build()
    export(os.path.join(OUT, "props.glb"))


def tree(name, trunk, height, crowns):
    m = Model(name)
    m.tube(0.17, height, (0, 0, height / 2), trunk, sides=6, taper=0.6)
    for kind, size, at, color in crowns:
        if kind == "cone":
            m.tube(size[0], size[1], at, color, sides=7, taper=0.05)
        else:
            m.ball(size, at, color)
    m.build()


def rock(name, color, blocks):
    m = Model(name)
    for size, at, turn in blocks:
        m.box(size, at, color, turn=turn, bevel=min(size) * 0.22, taper=0.72)
    m.build()


def scenery():
    reset()
    green = ("#5f7f3a", "#6d8f42", "#567535")
    tree("oak", "#5b4530", 2.6, [("ball", (2.6, 2.4, 1.9), (0, 0, 3.4), green[0]), ("ball", (1.8, 1.9, 1.5), (0.9, 0.3, 2.9), green[1]),
                                ("ball", (1.7, 1.7, 1.4), (-0.8, -0.4, 3.0), green[2]), ("ball", (1.5, 1.5, 1.3), (0.1, 0.2, 4.3), green[1])])  # fmt: skip
    for name, low, high in (("pine", "#2f5138", "#3d6746"), ("snowpine", "#3a5a4a", "#e8eef2")):
        tree(name, "#4a3626", 2.0, [("cone", (1.55, 1.9), (0, 0, 2.0), low), ("cone", (1.25, 1.8), (0, 0, 3.1), low if name == "pine" else high),
                                    ("cone", (0.92, 1.6), (0, 0, 4.2), high), ("cone", (0.55, 1.3), (0, 0, 5.2), high)])  # fmt: skip
    tree("fir", "#4f3b2a", 4.0, [("cone", (1.9, 2.8), (0, 0, 3.2), "#234a34"), ("cone", (1.6, 2.7), (0, 0, 5.0), "#2b5a3e"),
                                 ("cone", (1.2, 2.5), (0, 0, 6.8), "#2f6444"), ("cone", (0.7, 2.2), (0, 0, 8.6), "#387250")])  # fmt: skip
    dead = Model("deadtree")
    dead.tube(0.16, 2.4, (0, 0, 1.2), "#8a7a68", sides=6, taper=0.5)
    for i, (z, tilt, length) in enumerate(((1.3, 50, 1.1), (1.7, 42, 0.9), (2.1, 35, 0.9), (2.3, 60, 0.7))):
        a = math.radians(i * 125)
        r = math.sin(math.radians(tilt)) * length / 2
        at = (r * math.cos(a), r * math.sin(a), z + math.cos(math.radians(tilt)) * length / 2)
        dead.tube(0.06, length, at, "#8a7a68", turn=(0, tilt, math.degrees(a)), sides=5, taper=0.3)
    dead.build()
    sage = Model("sage")
    for i in range(6):
        a = i * 1.05
        sage.ball((0.5, 0.5, 0.42), (0.26 * math.cos(a), 0.26 * math.sin(a), 0.2 + (i % 2) * 0.1), ("#8a9472", "#9aa37e", "#7b8565")[i % 3])
    sage.build()
    grass = Model("grass")
    for i in range(9):
        a = i * 2.4
        r = 0.05 + 0.022 * i
        grass.box((0.055, 0.012, random.uniform(0.35, 0.62)), (r * math.cos(a), r * math.sin(a), 0.2), "#ffffff",
                  turn=(random.uniform(-24, 24), random.uniform(-24, 24), math.degrees(a)), taper=0.1, bevel=0)  # fmt: skip
    grass.build()
    cattail = Model("cattail")
    reeds = random.Random(7)  # of its own, or everything after this would change
    for i in range(5):
        a = i * 2.4
        r = 0.04 + 0.05 * i
        x, y, height, lean = r * math.cos(a), r * math.sin(a), 1.15 + 0.13 * ((i * 3) % 5), 3 + i * 2
        turn = (0, lean, math.degrees(a))
        up = lambda z: (x + math.sin(math.radians(lean)) * z * math.cos(a), y + math.sin(math.radians(lean)) * z * math.sin(a), z)
        cattail.tube(0.013, height, up(height / 2), "#6f8a3c", turn=turn, sides=4)
        if i < 3:
            cattail.tube(0.042, 0.26, up(height - 0.08), "#5a3820", turn=turn, sides=7, taper=0.85)
    for i in range(9):  # leaves
        a = i * 2.4 + 0.7
        r = 0.05 + 0.02 * i
        cattail.box((0.05, 0.012, reeds.uniform(0.75, 1.2)), (r * math.cos(a), r * math.sin(a), 0.45), ("#64853a", "#789a48")[i % 2],
                    turn=(reeds.uniform(-15, 15), reeds.uniform(-15, 15), math.degrees(a)), taper=0.12, bevel=0)  # fmt: skip
    cattail.build()
    lily = Model("lily")
    for i, (x, y, r) in enumerate(((0, 0, 0.3), (0.5, 0.18, 0.22), (0.1, 0.52, 0.25), (-0.42, 0.28, 0.17))):
        lily.tube(r, 0.025, (x, y, 0.012), ("#4f8038", "#5d9142", "#477533")[i % 3], sides=11, taper=0.94)
        a = i * 1.9  # the notch: a dark wedge, as deep as the leaf
        at = (x + math.cos(a) * r * 0.62, y + math.sin(a) * r * 0.62, 0.02)
        lily.box((r * 0.8, r * 0.16, 0.014), at, "#2c4f2a", turn=(0, 0, math.degrees(a)), bevel=0)
    for ring, (count, tilt, color) in enumerate(((7, 62, "#f3d3e0"), (5, 32, "#fbeef3"))):
        for i in range(count):
            a = i / count * 2 * math.pi + ring * 0.4
            reach = 0.075 - ring * 0.03
            lily.ball((0.06, 0.035, 0.15), (reach * math.cos(a), reach * math.sin(a), 0.08 + ring * 0.03), color, turn=(0, tilt, math.degrees(a)))
    lily.ball((0.05, 0.05, 0.05), (0, 0, 0.11), "#e8b83a")
    lily.build()
    fish = Model("deadfish")  # belly up, one eye popped
    fish.ball((0.15, 0.46, 0.15), (0, 0, 0.0), "#7f8c86", detail=2)
    fish.ball((0.125, 0.4, 0.1), (0, -0.01, 0.045), "#e9e4d2", detail=2)
    fish.box((0.035, 0.17, 0.2), (0, 0.28, 0.01), "#6d7a75", turn=(0, 74, 0), bevel=0)
    for x in (1, -1):
        fish.box((0.12, 0.07, 0.015), (x * 0.1, -0.05, 0.04), "#94a09a", turn=(0, x * -24, 0), bevel=0)
        fish.ball((0.055, 0.055, 0.055), (x * 0.065, -0.165, 0.02), "#f4f1e6")
        fish.ball((0.026, 0.026, 0.026), (x * 0.09, -0.175, 0.03), "#1c1a18")
    fish.build()
    cactus = Model("cactus")
    cactus.tube(0.2, 1.9, (0, 0, 0.95), "#5f7d4a", sides=8, taper=0.85)
    for x, z in ((1, 1.0), (-1, 0.75)):
        cactus.tube(0.12, 0.5, (x * 0.35, 0, z), "#5f7d4a", turn=(0, 90, 0), sides=7)
        cactus.tube(0.12, 0.7, (x * 0.56, 0, z + 0.3), "#69894f", sides=7, taper=0.8)
    cactus.build()
    rock("rock_grey", "#8a8a88", [((1.4, 1.1, 1.0), (0, 0, 0.4), (4, 8, 20)), ((0.8, 0.9, 0.7), (0.75, 0.3, 0.25), (10, -6, 50))])
    rock("rock_red", "#b5764c", [((1.5, 1.2, 1.1), (0, 0, 0.45), (6, -5, 10)), ((0.9, 0.8, 1.6), (-0.7, 0.3, 0.6), (-5, 7, 60))])
    bones = Model("bones")
    for i in range(6):
        for x in (1, -1):
            bones.tube(0.035, 0.75, (x * 0.28, -0.4 + i * 0.2, 0.3), "#e6dcc6", turn=(0, x * -26, 0), sides=5, taper=0.5)
    bones.tube(0.05, 1.6, (0, 0.1, 0.06), "#d8cdb4", turn=(90, 0, 0), sides=5)
    bones.box((0.28, 0.5, 0.22), (0.1, -0.95, 0.14), "#e6dcc6", turn=(0, 0, 14), taper=0.8)
    for x in (1, -1):
        bones.tube(0.04, 0.34, (0.12 + x * 0.26, -0.78, 0.22), "#c9bc9e", turn=(0, x * 70, 0), sides=5, taper=0.2)
    bones.build()

    house = Model("house")
    house.box((5, 4, 2.7), (0, 0, 1.35), "#b98a5c", bevel=0)
    for i in range(6):
        house.box((5.06, 4.06, 0.04), (0, 0, 0.3 + i * 0.45), "#94693f", bevel=0)
    for side in (1, -1):
        house.box((5.6, 2.75, 0.14), (0, side * 1.15, 3.35), "#6b4a38", turn=(-side * 32, 0, 0), bevel=0)
    for x in (2.44, -2.44):
        for i in range(6):
            t = (i + 0.5) / 6
            house.box((0.12, 4 * (1 - t), 0.23), (x, 0, 2.7 + 1.3 * t), "#a97c50", bevel=0)
    house.box((1, 0.1, 1.9), (0, -2.02, 0.95), DARK, bevel=0)
    for x in (1.55, -1.55):
        house.box((0.8, 0.1, 0.8), (x, -2.02, 1.5), "#e6dcc4", bevel=0)
        house.box((0.64, 0.12, 0.64), (x, -2.02, 1.5), "#ffb347", glow=True, bevel=0)
    house.box((0.7, 0.7, 1.8), (1.6, 0.6, 3.9), STONE, bevel=0.03)
    house.build()

    fort = Model("fort")  # 20 m square, gate towards +y, where the trail is
    def palisade(x, y):
        height = 3 + random.uniform(-0.12, 0.12)
        fort.tube(0.21, height, (x, y, height / 2), random.choice((WOOD, "#7d5932", "#966c40")), sides=6)
        fort.tube(0.21, 0.3, (x, y, height + 0.14), PALE, sides=6, taper=0.05)
    for i in range(48):
        at = -9.8 + i * 0.417
        palisade(at, -9.8)
        palisade(-9.8, at)
        palisade(9.8, at)
        if abs(at) > 2:
            palisade(at, 9.8)
    for x, y in ((9.5, 9.5), (-9.5, -9.5)):
        fort.box((3.4, 3.4, 4.6), (x, y, 2.3), "#7d5932", bevel=0.03)
        fort.box((4, 4, 1.4), (x, y, 5), WOOD, bevel=0.03)
        fort.tube(3, 1.6, (x, y, 6.5), "#5a4030", sides=4, taper=0.05, turn=(0, 0, 45))
    fort.box((5, 0.3, 0.5), (0, 9.8, 4), DARK, bevel=0.02)
    for x in (2.2, -2.2):
        fort.box((0.4, 0.4, 4.2), (x, 9.8, 2.1), DARK, bevel=0.02)
    fort.box((8, 5, 2.8), (-3, -5, 1.4), PALE, bevel=0.02)
    fort.box((8.6, 5.6, 0.3), (-3, -5, 2.95), "#5a4030", bevel=0.02)
    fort.tube(0.06, 9, (4, 3, 4.5), PALE, sides=6)
    fort.box((0.04, 2.2, 1.2), (4, 4.15, 8.2), "#b83a2e", bevel=0)
    fort.box((0.05, 0.9, 0.6), (4, 3.5, 8.5), "#2f4a78", bevel=0)
    fort.build()

    chimney = Model("chimney_rock")
    chimney.tube(26, 13, (0, 0, 6), "#b98f63", sides=11, taper=0.42)
    chimney.tube(11, 6, (0, 0, 14), "#c49a6c", sides=9, taper=0.42)
    chimney.box((4.6, 4, 15), (0, 0, 23), "#cda679", bevel=0.8, taper=0.7)
    chimney.box((3.0, 2.8, 4), (0.2, 0, 31.5), "#d6b185", bevel=0.6, taper=0.6)
    chimney.build()
    mesa = Model("mesa")
    for r, z, h, c, t in ((17, 3, 7, "#a5643c", 0.8), (13, 8, 6, "#b87548", 0.93), (11.8, 12.5, 3.4, "#c9875a", 0.95), (11.4, 14.6, 1, "#a5643c", 1)):
        mesa.tube(r, h, (0, 0, z), c, sides=10, taper=t)
    mesa.build()
    peak = Model("peak")
    peak.tube(34, 34, (0, 0, 14), "#6f737c", sides=8, taper=0.38)
    peak.tube(13.2, 20, (0, 0, 40.9), "#eef2f6", sides=8, taper=0.04)
    peak.build()
    arch = Model("arch")  # across the end of the trail
    for x in (4.5, -4.5):
        arch.box((0.7, 0.7, 6), (x, 0, 3), WOOD, bevel=0.06)
    arch.box((11, 0.5, 1.4), (0, 0, 5.6), PALE, bevel=0.05)
    arch.box((11.3, 0.3, 0.2), (0, 0, 6.4), "#3f7a52", bevel=0)
    arch.box((11.3, 0.3, 0.2), (0, 0, 4.8), "#3f7a52", bevel=0)
    arch.build()
    export(os.path.join(OUT, "scenery.glb"))


props()
scenery()
