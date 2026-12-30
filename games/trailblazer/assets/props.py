"""Builds props.glb and scenery.glb. The game picks models from them by name."""
import math
import os
import random
import sys

import nature
from modeling import Model, export, reset

OUT = sys.argv[sys.argv.index("--") + 1]
WOOD, DARK, PALE = "#8a6238", "#4f3621", "#b89468"
CANVAS, STONE = "#ece2ca", "#8d877c"
random.seed(1848)


def props():
    reset()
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


def scenery():
    reset()
    nature.everything()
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
    bones = Model("bones")
    for i in range(6):
        for x in (1, -1):
            bones.tube(0.035, 0.75, (x * 0.28, -0.4 + i * 0.2, 0.3), "#e6dcc6", turn=(0, x * -26, 0), sides=5, taper=0.5)
    bones.tube(0.05, 1.6, (0, 0.1, 0.06), "#d8cdb4", turn=(90, 0, 0), sides=5)
    bones.box((0.28, 0.5, 0.22), (0.1, -0.95, 0.14), "#e6dcc6", turn=(0, 0, 14), taper=0.8)
    for x in (1, -1):
        bones.tube(0.04, 0.34, (0.12 + x * 0.26, -0.78, 0.22), "#c9bc9e", turn=(0, x * 70, 0), sides=5, taper=0.2)
    bones.build()

    house = Model("house")  # of logs, with a porch over the door
    logs = ("#c79a6a", "#b98a5a", "#cfa577")
    house.box((4.9, 3.9, 2.7), (0, 0, 1.35), "#8a6540", bevel=0)
    for i in range(9):
        z = 0.15 + i * 0.3
        for side in (1, -1):
            house.tube(0.16, 5.4, (0, side * 1.93, z), logs[i % 3], turn=(0, 90, 0), sides=7)
            house.tube(0.16, 4.4, (side * 2.43, 0, z + 0.03), logs[(i + 1) % 3], turn=(90, 0, 0), sides=7)
    for side in (1, -1):
        for i in range(6):  # shingles
            house.box((5.9, 0.52, 0.07), (0, side * (0.2 + i * 0.4), 4.12 - i * 0.25), ("#80604a", "#75563f", "#8b6a52")[i % 3], turn=(-side * 28, 0, 0), bevel=0)
    for x in (2.44, -2.44):
        for i in range(6):
            t = (i + 0.5) / 6
            house.box((0.14, 4 * (1 - t), 0.23), (x, 0, 2.7 + 1.3 * t), ("#c09465", "#b38655")[i % 2], bevel=0)
    house.box((1.2, 0.2, 2.1), (0, -2.05, 1.05), PALE, bevel=0)
    house.box((0.96, 0.24, 1.94), (0, -2.05, 0.97), "#6d4a2e", bevel=0)
    for x in (1.55, -1.55):
        house.box((0.96, 0.2, 0.96), (x, -2.05, 1.5), "#e6dcc4", bevel=0)
        house.box((0.72, 0.24, 0.72), (x, -2.05, 1.5), "#ffb347", glow=True, bevel=0)
        for offset in ((0.05, 0.74), (0.74, 0.05)):
            house.box((offset[0], 0.27, offset[1]), (x, -2.05, 1.5), "#e6dcc4", bevel=0)
    for x in (1.0, -1.0):
        house.tube(0.07, 2.35, (x, -3.2, 1.17), PALE, sides=6)
    house.box((2.5, 1.5, 0.08), (0, -2.65, 2.5), "#80604a", turn=(14, 0, 0), bevel=0)
    house.box((2.4, 1.3, 0.14), (0, -2.7, 0.05), "#a07b52", bevel=0)
    for i in range(7):
        size = 0.86 - 0.03 * i
        house.box((size, size, 0.5), (1.6 + 0.02 * (i % 2), 0.6, 2.2 + i * 0.46), ("#9b9488", "#8a8478", "#a59e91")[i % 3], turn=(0, 0, i * 5 % 7), bevel=0.05)
    house.build()

    fort = Model("fort")  # 20 m square, gate towards +y, where the trail is
    def palisade(x, y):
        height = 3 + random.uniform(-0.12, 0.12)
        fort.tube(0.21, height, (x, y, height / 2), random.choice(("#a87c4c", "#94693f", "#b78b5a")), sides=6)
        fort.tube(0.21, 0.3, (x, y, height + 0.14), PALE, sides=6, taper=0.05)
    for i in range(48):
        at = -9.8 + i * 0.417
        palisade(at, -9.8)
        palisade(-9.8, at)
        palisade(9.8, at)
        if abs(at) > 2:
            palisade(at, 9.8)
    for x, y in ((9.5, 9.5), (-9.5, -9.5)):
        fort.box((3.4, 3.4, 4.6), (x, y, 2.3), "#80603c", bevel=0.03)
        fort.box((4, 4, 1.4), (x, y, 5), "#9a7146", bevel=0.03)
        for i in range(11):  # logs, up to where the upper floor sticks out
            for side in (1, -1):
                tone = ("#a87c4c", "#9a7146", "#b78b5a")[i % 3]
                fort.tube(0.2, 3.7, (x, y + side * 1.6, 0.2 + i * 0.4), tone, turn=(0, 90, 0), sides=6)
                fort.tube(0.2, 3.7, (x + side * 1.6, y, 0.24 + i * 0.4), tone, turn=(90, 0, 0), sides=6)
        for side in (1, -1):  # loopholes
            for off in (-1, 0, 1):
                fort.box((0.5, 0.06, 0.16), (x + off * 1.15, y + side * 2, 5.1), "#241a12", bevel=0)
                fort.box((0.06, 0.5, 0.16), (x + side * 2, y + off * 1.15, 5.1), "#241a12", bevel=0)
        fort.tube(3, 1.6, (x, y, 6.5), "#7a5a45", sides=4, taper=0.05, turn=(0, 0, 45))
    fort.box((5, 0.3, 0.5), (0, 9.8, 4), "#7a5636", bevel=0.02)
    for x in (2.2, -2.2):
        fort.box((0.4, 0.4, 4.2), (x, 9.8, 2.1), "#7a5636", bevel=0.02)
    fort.box((8, 5, 2.8), (-3, -5, 1.4), PALE, bevel=0.02)
    fort.box((8.6, 5.6, 0.3), (-3, -5, 2.95), "#7a5a45", bevel=0.02)
    fort.tube(0.06, 9, (4, 3, 4.5), PALE, sides=6)
    fort.box((0.04, 2.2, 1.2), (4, 4.15, 8.2), "#b83a2e", bevel=0)
    fort.box((0.05, 0.9, 0.6), (4, 3.5, 8.5), "#2f4a78", bevel=0)
    fort.build()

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
