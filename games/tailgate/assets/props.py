"""Builds props.glb, what somebody holds or shoots, and scenery.glb, the county. The game picks
models from them by name."""
import math
import os
import random
import sys

import nature
from modeling import Model, export, reset, sheet
from shrink import shrink

OUT = sys.argv[sys.argv.index("--") + 1]
WOOD, DARK, STEEL, PALE = "#8a5a32", "#26262a", "#4a4d54", "#b89468"
rng = random.Random(1971)


def save(name):
    path = os.path.join(OUT, name)
    export(path)
    shrink(path)


def weapons():
    """The grip is at the origin, the barrel points up, and what is above the barrel is at -y."""
    reset()
    m = Model("rifle")
    m.tube(0.019, 0.85, (0, 0.0, 0.62), STEEL, sides=7)
    m.box((0.045, 0.06, 0.46), (0, 0.025, 0.38), WOOD, bevel=0.01)
    m.box((0.05, 0.09, 0.24), (0, 0.01, 0.08), DARK, bevel=0.01)
    m.box((0.05, 0.11, 0.34), (0, 0.055, -0.2), WOOD, turn=(-10, 0, 0), bevel=0.015, taper=0.7)
    m.tube(0.026, 0.3, (0, -0.075, 0.14), DARK, sides=9)  # a scope
    for z in (-0.02, 0.3):
        m.tube(0.034, 0.05, (0, -0.075, z), DARK, sides=9)
    m.box((0.02, 0.05, 0.02), (0, -0.04, 0.1), DARK, bevel=0)
    m.build()

    m = Model("ak")
    m.tube(0.016, 0.5, (0, 0.0, 0.62), STEEL, sides=7)
    m.tube(0.024, 0.07, (0, 0.0, 0.86), DARK, sides=8)
    m.tube(0.014, 0.3, (0, -0.036, 0.5), STEEL, sides=6)
    m.box((0.018, 0.08, 0.03), (0, -0.035, 0.76), DARK, bevel=0)
    m.box((0.06, 0.07, 0.24), (0, 0.0, 0.38), "#a4592a", bevel=0.012)
    m.box((0.055, 0.1, 0.32), (0, 0.005, 0.11), STEEL, bevel=0.012)
    m.box((0.045, 0.04, 0.26), (0, -0.055, 0.1), DARK, bevel=0.015)
    m.box((0.02, 0.05, 0.03), (0, -0.075, 0.26), DARK, bevel=0)
    # The magazine is what everybody knows it by.
    for i, (y, z, turn) in enumerate(((0.1, 0.17, 4), (0.165, 0.185, 14), (0.23, 0.21, 25), (0.29, 0.245, 36))):
        m.box((0.042, 0.082, 0.1 - i * 0.004), (0, y, z), "#c07a2c" if i % 2 else "#b36d24", turn=(turn, 0, 0), bevel=0.006)
    m.box((0.04, 0.13, 0.05), (0, 0.09, -0.01), "#a4592a", turn=(-18, 0, 0), bevel=0.01)
    m.box((0.05, 0.1, 0.3), (0, 0.035, -0.19), "#a4592a", turn=(-8, 0, 0), bevel=0.015, taper=0.75)
    m.build()

    m = Model("revolver")  # as long as a forearm, or it would not show from the road
    m.box((0.042, 0.15, 0.065), (0, 0.045, -0.01), WOOD, turn=(-16, 0, 0), bevel=0.015, taper=1.25)
    m.box((0.044, 0.1, 0.2), (0, -0.055, 0.07), "#c4c8d0", bevel=0.01)
    m.tube(0.052, 0.12, (0, -0.055, 0.09), "#9a9fa9", sides=6)
    m.tube(0.026, 0.34, (0, -0.075, 0.33), "#c4c8d0", sides=9)
    m.box((0.022, 0.035, 0.32), (0, -0.045, 0.32), "#9a9fa9", bevel=0.005)
    m.tube(0.017, 0.01, (0, -0.075, 0.502), "#050505", sides=8)
    m.box((0.012, 0.035, 0.03), (0, -0.11, 0.47), "#c23a2e", bevel=0)
    m.box((0.018, 0.05, 0.03), (0, -0.115, -0.035), DARK, turn=(30, 0, 0), bevel=0)
    m.box((0.014, 0.012, 0.09), (0, 0.035, 0.09), "#9a9fa9", bevel=0)
    m.build()

    m = Model("shotgun")
    for x in (0.02, -0.02):
        m.tube(0.022, 0.62, (x, -0.005, 0.5), STEEL, sides=8)
        m.tube(0.017, 0.01, (x, -0.005, 0.812), "#050505", sides=8)
    m.box((0.075, 0.055, 0.32), (0, 0.035, 0.36), WOOD, bevel=0.015)
    m.box((0.07, 0.1, 0.2), (0, 0.01, 0.1), "#8f9299", bevel=0.012)
    m.box((0.05, 0.12, 0.34), (0, 0.055, -0.18), WOOD, turn=(-12, 0, 0), bevel=0.015, taper=0.7)
    m.box((0.055, 0.02, 0.1), (0, 0.04, -0.08), "#8a8c92", turn=(-12, 0, 0), bevel=0)  # tape
    m.build()

    m = Model("launcher")  # a length of drain pipe, and somebody's idea
    m.tube(0.085, 1.3, (0, -0.13, 0.12), "#5d6b46", sides=12)
    m.tube(0.105, 0.12, (0, -0.13, 0.74), "#46513a", sides=12)
    m.tube(0.12, 0.2, (0, -0.13, -0.58), "#46513a", sides=12, taper=0.72)
    m.tube(0.074, 0.01, (0, -0.13, 0.805), "#0a0a0a", sides=12)
    for z in (-0.3, 0.02, 0.44):
        m.tube(0.09, 0.05, (0, -0.13, z), "#8a8c92", sides=12)
    m.box((0.04, 0.12, 0.05), (0, 0.0, 0.0), DARK, bevel=0.008)
    m.box((0.04, 0.13, 0.05), (0, 0.0, 0.24), DARK, bevel=0.008)
    m.box((0.03, 0.1, 0.12), (0.06, -0.24, 0.2), "#c9a24a", bevel=0.008)
    m.build()

    m = Model("rocket")  # flies upwards; also sticks out of the launcher
    m.tube(0.05, 0.42, (0, 0, 0), "#c23a2e", sides=10)
    m.tube(0.072, 0.2, (0, 0, 0.3), "#d8d9dc", sides=10, taper=0.05)
    m.tube(0.052, 0.05, (0, 0, 0.1), "#d8d9dc", sides=10)
    for i in range(3):
        a = i * 2 * math.pi / 3
        m.box((0.13, 0.012, 0.16), (0.08 * math.cos(a), 0.08 * math.sin(a), -0.15), "#d8d9dc", turn=(0, 0, math.degrees(a)), bevel=0)
    m.build()

    m = Model("raygun")
    m.box((0.035, 0.12, 0.05), (0, 0.02, 0.0), DARK, turn=(-14, 0, 0), bevel=0.01)
    m.ball((0.1, 0.1, 0.17), (0, -0.05, 0.07), "#b9c0cc", detail=2)
    m.tube(0.02, 0.24, (0, -0.05, 0.22), "#6b4a9c", sides=8)
    for i in range(3):
        m.tube(0.05 - i * 0.009, 0.014, (0, -0.05, 0.18 + i * 0.05), "#b9c0cc", sides=12)
    m.ball((0.05, 0.05, 0.05), (0, -0.05, 0.35), "#ffffff", glow=True)
    m.build()
    save("props.glb")


def roof(m, wide, long, low, high, over, color, rows=6):
    """Two slopes, with their ridge along y."""
    for s in (1, -1):
        for i in range(rows):
            t = (i + 0.5) / rows
            x, z = s * (wide / 2 + over) * (1 - t), low + (high - low) * t - over * 0.4 * (1 - t)
            slope = math.degrees(math.atan2(high - low, wide / 2))
            m.box(((wide / 2 + over) / rows * 1.35, long + 2 * over, 0.07), (x, 0, z), color[i % len(color)], turn=(0, s * slope, 0), bevel=0)


def gable(m, wide, y, low, high, color):
    for i in range(8):
        t = (i + 0.5) / 8
        m.box((wide * (1 - t), 0.12, (high - low) / 8 + 0.01), (0, y, low + (high - low) * t), color[i % len(color)], bevel=0)


def buildings():
    red, white = ("#9a3426", "#8a2d21", "#a53c2c"), "#e9e2d2"
    m = Model("barn")  # everything looks at -y, where the road is
    m.box((8, 11, 4.2), (0, 0, 2.1), red[0], bevel=0)
    for i in range(20):
        x = -3.8 + i * 0.4
        m.box((0.36, 0.08, 4.2), (x, -5.52, 2.1), red[i % 3], bevel=0)
    for i in range(27):
        for s in (1, -1):
            m.box((0.08, 0.36, 4.2), (s * 4.02, -5.3 + i * 0.41, 2.1), red[(i * 2) % 3], bevel=0)
    gable(m, 8, -5.5, 4.2, 7.4, red)
    gable(m, 8, 5.5, 4.2, 7.4, red)
    roof(m, 8, 11, 4.2, 7.4, 0.5, ("#6d6a66", "#7a5a48", "#65625f"))
    m.box((3.4, 0.14, 3.3), (0, -5.58, 1.65), "#5a1f17", bevel=0)
    for x in (-1.72, 0, 1.72):
        m.box((0.16, 0.2, 3.4), (x, -5.62, 1.7), white, bevel=0)
    for z in (0.08, 3.36):
        m.box((3.6, 0.2, 0.16), (0, -5.62, z), white, bevel=0)
    for x in (-0.86, 0.86):
        for turn in (27, -27):
            m.box((0.13, 0.2, 3.55), (x, -5.62, 1.7), white, turn=(0, turn, 0), bevel=0)
    m.box((1.2, 0.2, 1.2), (0, -5.6, 5.3), white, bevel=0)
    m.box((0.95, 0.24, 0.95), (0, -5.6, 5.3), DARK, bevel=0)
    m.build()

    m = Model("trailer")
    m.box((9, 3, 2.3), (0, 0, 1.75), "#d9d3bf", bevel=0.08)
    m.box((9.04, 3.04, 0.45), (0, 0, 1.2), "#7fa3a0", bevel=0)
    m.box((9.2, 3.2, 0.14), (0, 0, 2.95), "#b3aea0", bevel=0.03)
    m.box((8.8, 2.8, 0.6), (0, 0, 0.3), "#6d675c", bevel=0)
    for x in (-3.1, 1.6, 3.3):
        m.box((1.1, 0.1, 0.8), (x, -1.52, 2.05), "#f4f1e6", bevel=0)
        m.box((0.95, 0.14, 0.65), (x, -1.52, 2.05), "#ffb347", glow=True, bevel=0)
    m.box((0.95, 0.12, 1.9), (-0.7, -1.52, 1.65), "#a8322a", bevel=0)
    m.box((2.4, 1.5, 0.14), (-0.7, -2.2, 0.62), PALE, bevel=0)
    for i in range(3):
        m.box((1.2, 0.3, 0.12), (-0.7, -3.05 - i * 0.28, 0.46 - i * 0.16), PALE, bevel=0)
    for x in (-1.8, 0.4):
        m.box((0.08, 0.08, 2.2), (x, -2.88, 1.5), PALE, bevel=0)
    m.box((2.7, 1.8, 0.08), (-0.7, -2.2, 2.66), "#7a8a6a", turn=(8, 0, 0), bevel=0)
    m.tube(0.75, 0.06, (3.6, -0.4, 3.75), "#cfd3d8", turn=(58, 0, 24), sides=16)  # a dish
    m.tube(0.05, 0.9, (3.6, 0, 3.35), STEEL, sides=6)
    # A flamingo, because of course.
    for x in (2.5, 3.1):
        m.tube(0.015, 0.6, (x, -2.6, 0.3), STEEL, sides=4)
        m.ball((0.2, 0.42, 0.24), (x, -2.6, 0.7), "#ee7fa8", detail=2)
        m.tube(0.035, 0.42, (x, -2.82, 0.95), "#ee7fa8", turn=(16, 0, 0), sides=6)
        m.ball((0.1, 0.17, 0.1), (x, -2.93, 1.17), "#ee7fa8")
    m.build()

    m = Model("silo")
    m.tube(1.7, 9, (0, 0, 4.5), "#b9bcc0", sides=20)
    for i in range(9):
        m.tube(1.74, 0.09, (0, 0, 0.6 + i), "#8f9399", sides=20)
    m.tube(1.75, 1.3, (0, 0, 9.6), "#9a9ea5", sides=20, taper=0.12)
    m.build()

    m = Model("watertower")
    for i in range(4):
        a = math.pi / 4 + i * math.pi / 2
        m.tube(0.13, 9.2, (2.0 * math.cos(a), 2.0 * math.sin(a), 4.5), "#8d9298", turn=(math.sin(a) * 5, -math.cos(a) * 5, 0), sides=7)
    for z in (3, 6):
        r = 2.45 - z * 0.09
        for i in range(4):
            a = i * math.pi / 2
            m.box((r * 1.41, 0.08, 0.08), (r * 0.71 * math.cos(a), r * 0.71 * math.sin(a), z), "#8d9298", turn=(0, 0, math.degrees(a) + 90), bevel=0)
    m.tube(0.28, 9, (0, 0, 4.5), "#9aa0a6", sides=10)
    m.tube(2.4, 2.7, (0, 0, 10.4), "#cfd8d6", sides=22)
    m.tube(2.43, 0.7, (0, 0, 10.4), "#a8322a", sides=22)
    m.tube(2.55, 1.2, (0, 0, 12.3), "#b9c4c2", sides=22, taper=0.08)
    m.tube(2.7, 0.1, (0, 0, 9.0), "#8d9298", sides=22)
    m.ball((4.7, 4.7, 1.8), (0, 0, 9.05), "#b9c4c2", detail=2)
    m.build()

    m = Model("outhouse")
    m.box((1.3, 1.3, 2.2), (0, 0, 1.1), "#7d6244", bevel=0)
    for i in range(5):
        m.box((0.23, 0.06, 2.1), (-0.5 + i * 0.25, -0.67, 1.1), ("#8f7250", "#86694a", "#987a58")[i % 3], bevel=0)
    m.box((1.7, 1.8, 0.08), (0, 0, 2.32), "#5d5a57", turn=(9, 0, 0), bevel=0)
    m.tube(0.13, 0.04, (0, -0.71, 1.7), "#17130f", turn=(90, 0, 0), sides=14)
    m.build()

    m = Model("pole")
    m.tube(0.13, 8.4, (0, 0, 4.2), "#5f4c3a", sides=7, taper=0.75)
    m.box((0.12, 2.3, 0.14), (0, 0, 7.7), "#5f4c3a", bevel=0)
    for y in (-1, -0.4, 0.4, 1):
        m.tube(0.045, 0.14, (0, y, 7.83), "#8fb0a8", sides=6)
    m.build()

    m = Model("fence")  # 4 m, to be repeated along x
    for x in (-2, 0):
        m.box((0.12, 0.12, 1.25), (x, 0, 0.6), rng.choice(("#8a7860", "#7d6b54")), turn=(rng.uniform(-3, 3), rng.uniform(-3, 3), 0), bevel=0)
    for i, z in enumerate((0.35, 0.7, 1.05)):
        m.box((4.05, 0.05, 0.13), (0, -0.07, z), ("#97856b", "#8a7860", "#a08e74")[i], turn=(0, rng.uniform(-1, 1), 0), bevel=0)
    m.build()

    m = Model("billboard")  # what is on it is drawn by the game
    for x in (-2.4, 2.4):
        m.box((0.2, 0.2, 5.2), (x, 0.12, 2.6), "#6f5a42", bevel=0)
    m.box((6.6, 0.14, 3.1), (0, 0, 4), "#5a4a38", bevel=0)
    m.build()

    m = Model("hay")
    m.tube(0.8, 1.25, (0, 0, 0.78), "#c9a850", turn=(0, 90, 0), sides=18)
    for x in (-0.64, 0.64):
        for r in (0.72, 0.5, 0.28):
            m.tube(r, 0.02, (x * (1.0 + (0.72 - r) * 0.03), 0, 0.78), ("#b8963f", "#d6b862", "#b8963f")[int(r * 3) % 3], turn=(0, 90, 0), sides=16)
    m.build()

    m = Model("corn")
    for i in range(5):
        x, y = (i - 2) * 0.32 + rng.uniform(-0.06, 0.06), rng.uniform(-0.15, 0.15)
        high = rng.uniform(1.7, 2.2)
        m.tube(0.022, high, (x, y, high / 2), "#6f8a3c", sides=4)
        m.tube(0.03, 0.3, (x, y, high + 0.1), "#c9ad5a", sides=4, taper=0.3)
        for k in range(6):
            a = k * 2.4 + i
            m.box((0.07, 0.012, 0.75), (x + 0.2 * math.cos(a), y + 0.2 * math.sin(a), 0.5 + k * 0.23), ("#5d7f34", "#78994a", "#4f7030")[k % 3],
                  turn=(0, 48, math.degrees(a)), taper=0.15, bevel=0)  # fmt: skip
        m.ball((0.08, 0.08, 0.24), (x + 0.05, y - 0.05, high * 0.55), "#d9b84a")
    m.build()

    m = Model("barricade")  # where the road is closed
    for y in (-1.4, 1.4):
        m.box((0.7, 0.1, 0.1), (0, y, 0.05), DARK, bevel=0)
        m.box((0.1, 0.1, 1.5), (0, y, 0.75), STEEL, bevel=0)
    for z in (0.65, 1.2):
        for i in range(8):
            m.box((0.05, 0.42, 0.28), (-0.07, -1.45 + i * 0.415, z), "#e8622a" if i % 2 else "#f0ece0", bevel=0)
    m.build()

    m = Model("mailbox")
    m.box((0.1, 0.1, 1.1), (0, 0, 0.55), PALE, bevel=0)
    m.box((0.24, 0.5, 0.2), (0, 0, 1.2), "#a9adb3", bevel=0.02)
    m.tube(0.12, 0.5, (0, 0, 1.3), "#a9adb3", turn=(90, 0, 0), sides=10)
    m.box((0.02, 0.05, 0.22), (0.14, 0.1, 1.42), "#c23a2e", bevel=0)
    m.build()

    m = Model("junk")  # it will run again one day
    m.box((1.7, 4.2, 0.55), (0, 0, 0.6), "#7a5038", bevel=0.08)
    m.box((1.5, 2.0, 0.5), (0, 0.2, 1.1), "#6a4430", bevel=0.12, taper=0.8)
    m.box((1.42, 1.6, 0.3), (0, 0.2, 1.12), "#221f1e", bevel=0.05, taper=0.86)
    for x in (-0.7, 0.7):
        for y in (-1.3, 1.35):
            m.box((0.4, 0.42, 0.34), (x, y, 0.17), "#8f8a82", bevel=0.01)  # on blocks
    m.box((1.5, 1.1, 0.05), (0, -1.75, 1.15), "#7a5038", turn=(-48, 0, 0), bevel=0)
    m.build()


def scenery():
    reset()
    nature.oak()
    nature.bush()
    nature.conifer("pine", 8.2, 2.0, 11, "#22402a", "#5d8a4e", bare=0.2, seed=2)
    nature.deadtree()
    nature.grass()
    nature.flowers()
    lumps = [((0, 0, 0.32), (0.85, 0.7, 0.62)), ((0.85, 0.35, 0.15), (0.45, 0.5, 0.38)), ((-0.6, 0.6, 0.06), (0.32, 0.28, 0.24))]
    nature.rock("rock", "#4b4a49", "#adaba6", lumps, 1)
    buildings()
    save("scenery.glb")


weapons()
scenery()
