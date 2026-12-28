"""Builds weapons.glb and village.glb. The game picks models from them by name."""
import math
import os
import random
import sys

import bpy

sys.path.insert(0, os.path.dirname(__file__))
from modeling import Model, export, reset  # noqa: E402

OUT = sys.argv[sys.argv.index("--") + 1]
WOOD, DARK_WOOD, IRON, STONE = "#7a5632", "#4a3422", "#8b9299", "#77747c"
random.seed(4)


def weapons():
    """The grip is at the origin; the business end points up."""
    reset()
    fork = Model("pitchfork")
    fork.tube(0.028, 1.5, (0, 0, 0.25), WOOD, sides=6)
    fork.box((0.34, 0.04, 0.05), (0, 0, 1.0), IRON, bevel=0)
    for x in (-0.15, 0, 0.15):
        fork.tube(0.018, 0.42, (x, 0, 1.22), IRON, sides=5, taper=0.2)
    fork.build()

    club = Model("club")
    club.tube(0.045, 0.85, (0, 0, 0.3), DARK_WOOD, sides=7, taper=2.1)
    for i in range(5):
        a = i * 2.4
        club.tube(0.016, 0.24, (0.05 * math.cos(a), 0.05 * math.sin(a), 0.48 + i * 0.05), IRON,
                  turn=(90, 0, math.degrees(a)), sides=4)  # fmt: skip
    club.build()

    torch = Model("torch")
    torch.tube(0.032, 0.8, (0, 0, 0.22), WOOD, sides=6, taper=1.3)
    torch.tube(0.07, 0.2, (0, 0, 0.68), "#2a211b", sides=7)
    torch.ball((0.17, 0.17, 0.24), (0, 0, 0.8), "#ffb347", glow=True)
    torch.build()
    export(os.path.join(OUT, "weapons.glb"))


def house(name, width, depth, height, wall, roof):
    m = Model(name)
    m.box((width, depth, height), (0, 0, height / 2), wall, bevel=0)
    m.box((width + 0.1, depth + 0.1, 0.5), (0, 0, 0.25), STONE, bevel=0.02)
    front = -depth / 2
    for x in [-width / 2, -width / 6, width / 6, width / 2]:
        m.box((0.16, 0.12, height), (x, front, height / 2), DARK_WOOD, bevel=0)
    for z in (0.55, height * 0.55, height):
        m.box((width + 0.1, 0.12, 0.16), (0, front, z), DARK_WOOD, bevel=0)
    rise = width * 0.42
    slope = math.degrees(math.atan2(rise, depth / 2 + 0.4))
    length = math.hypot(rise, depth / 2 + 0.4)
    for side in (1, -1):
        m.box((width + 0.7, length + 0.1, 0.16), (0, side * (depth / 4 + 0.2), height + rise / 2),
              roof, turn=(-side * slope, 0, 0), bevel=0.02)  # fmt: skip
    for x in (-width / 2 + 0.06, width / 2 - 0.06):  # gables, as a stack of shrinking boards
        for i in range(8):
            t = (i + 0.5) / 8
            m.box((0.12, depth * (1 - t), rise / 8 + 0.01), (x, 0, height + rise * t), wall, bevel=0)
    m.box((0.95, 0.10, 1.75), (0, front - 0.03, 0.9), "#5b3a22", bevel=0.02)
    m.ball((0.09, 0.09, 0.09), (0.32, front - 0.1, 0.9), IRON)
    spots = [(-width / 3, 1.35), (width / 3, 1.35)]
    if height > 3.4:
        spots += [(-width / 3, height * 0.78), (0, height * 0.78), (width / 3, height * 0.78)]
    for x, z in spots:
        m.box((0.75, 0.06, 0.8), (x, front - 0.03, z), DARK_WOOD, bevel=0)
        m.box((0.6, 0.06, 0.65), (x, front - 0.05, z), "#ffb347", glow=random.random() < 0.75, bevel=0)
        m.box((0.05, 0.04, 0.65), (x, front - 0.09, z), DARK_WOOD, bevel=0)
        m.box((0.6, 0.04, 0.05), (x, front - 0.09, z), DARK_WOOD, bevel=0)
    m.box((0.5, 0.5, 1.6), (width * 0.3, depth * 0.15, height + rise * 0.9), STONE, bevel=0.03)
    return m.build()


def village():
    reset()
    house("house_a", 4.6, 3.6, 2.7, "#b9a98a", "#5a3b33")
    house("house_b", 5.4, 4.0, 4.4, "#a89c8c", "#3f4654")
    house("house_c", 3.8, 3.4, 2.5, "#9c8468", "#4d4a3a")

    chapel = Model("chapel")
    chapel.box((4.2, 6, 4), (0, 0, 2), "#8d8a90", bevel=0.05)
    for side in (1, -1):
        chapel.box((3.1, 6.4, 0.2), (side * 1.15, 0, 4.95), "#33363f", turn=(0, side * 42, 0), bevel=0)
    chapel.box((1.9, 1.9, 7), (0, -2.6, 3.5), "#97949b", bevel=0.05)
    chapel.tube(1.45, 3.4, (0, -2.6, 8.7), "#33363f", sides=4, taper=0.01, turn=(0, 0, 45))
    chapel.box((0.12, 0.12, 1.1), (0, -2.6, 10.7), IRON, bevel=0)
    chapel.box((0.6, 0.12, 0.12), (0, -2.6, 10.8), IRON, bevel=0)
    chapel.box((1.0, 0.1, 2.0), (0, -3.56, 1.0), "#4a2f1d", bevel=0.02)
    chapel.box((0.7, 0.1, 1.3), (0, -3.56, 4.6), "#ffb347", glow=True, bevel=0)
    chapel.build()

    mill = Model("windmill")
    mill.tube(2.3, 6.5, (0, 0, 3.25), "#a39a8b", sides=10, taper=0.62)
    mill.tube(1.6, 1.6, (0, 0, 7.2), "#4c3a30", sides=10, taper=0.1)
    mill.box((1.0, 0.2, 1.9), (0, -2.15, 0.95), "#4a2f1d", turn=(-7, 0, 0), bevel=0.02)
    mill.box((0.6, 0.2, 0.7), (0, -1.92, 3.6), "#ffb347", turn=(-7, 0, 0), glow=True, bevel=0)
    mill.build()
    sails = Model("windmill_sails")  # turns around the origin
    sails.tube(0.18, 0.8, (0, 0.2, 0), DARK_WOOD, turn=(90, 0, 0))
    for i in range(4):
        a = i * math.pi / 2 + 0.4
        along = (math.sin(a), math.cos(a))
        turn = (0, math.degrees(a), 0)
        sails.box((0.12, 0.1, 4), (along[0] * 2, -0.1, along[1] * 2), DARK_WOOD, turn=turn, bevel=0)
        side = (math.cos(a) * 0.4, -math.sin(a) * 0.4)
        sails.box((0.75, 0.03, 2.9), (along[0] * 2.4 + side[0], -0.1, along[1] * 2.4 + side[1]),
                  "#b8ab90", turn=turn, bevel=0)  # fmt: skip
    sails.build()

    tree = Model("tree")
    tree.tube(0.24, 2.6, (0, 0, 1.3), "#3a2e2a", sides=6, taper=0.6)

    def branch(at, length, radius, tilt, spin):
        direction = (
            math.sin(math.radians(tilt)) * math.cos(math.radians(spin)),
            math.sin(math.radians(tilt)) * math.sin(math.radians(spin)),
            math.cos(math.radians(tilt)),
        )
        middle = [a + d * length / 2 for a, d in zip(at, direction)]
        tree.tube(radius, length, middle, "#3a2e2a", turn=(0, tilt, spin), sides=5, taper=0.5)
        end = [a + d * length * 0.95 for a, d in zip(at, direction)]
        if length > 0.6:
            for turn in (-50, 55):
                branch(end, length * 0.62, radius * 0.55, tilt + random.uniform(-25, 30), spin + turn)

    for spin in (20, 140, 255):
        branch((0, 0, 2.4), 1.5, 0.13, random.uniform(28, 50), spin)
    tree.build()

    fence = Model("fence")
    for x in (-0.9, 0, 0.9):
        fence.box((0.12, 0.12, 1.1), (x, 0, 0.55), DARK_WOOD, turn=(random.uniform(-4, 4), 0, 0), bevel=0.02)
    for z in (0.45, 0.85):
        fence.box((2.1, 0.06, 0.12), (0, -0.07, z), WOOD, turn=(0, random.uniform(-3, 3), 0), bevel=0)
    fence.build()

    grave = Model("grave")
    grave.box((0.7, 0.18, 0.9), (0, 0, 0.42), STONE, turn=(-5, 4, 0), bevel=0.05)
    grave.tube(0.34, 0.18, (0.06, 0.04, 0.86), STONE, turn=(85, 4, 0), sides=12)
    grave.box((0.9, 1.6, 0.12), (0, -0.8, 0.04), "#3b3328", bevel=0.05)
    grave.build()
    cross = Model("cross")
    cross.box((0.16, 0.14, 1.3), (0, 0, 0.6), STONE, turn=(4, -5, 0), bevel=0.03)
    cross.box((0.7, 0.14, 0.16), (-0.04, 0, 0.88), STONE, turn=(4, -5, 0), bevel=0.03)
    cross.build()

    lamp = Model("lamp")
    lamp.tube(0.06, 2.7, (0, 0, 1.35), "#26282d", sides=6)
    lamp.tube(0.14, 0.25, (0, 0, 0.12), "#26282d", sides=6, taper=0.6)
    lamp.box((0.24, 0.24, 0.34), (0, 0, 2.85), "#ffb347", glow=True, bevel=0)
    lamp.tube(0.24, 0.18, (0, 0, 3.1), "#26282d", sides=4, taper=0.2, turn=(0, 0, 45))
    lamp.build()

    barrel = Model("barrel")
    barrel.tube(0.32, 0.46, (0, 0, 0.23), WOOD, sides=10, taper=1.14)
    barrel.tube(0.365, 0.46, (0, 0, 0.69), WOOD, sides=10, taper=0.88)
    for z, r in ((0.2, 0.355), (0.72, 0.375)):
        barrel.tube(r, 0.07, (0, 0, z), IRON, sides=10)
    barrel.build()

    cart = Model("cart")
    cart.box((2.0, 1.1, 0.12), (0, 0, 0.75), WOOD, bevel=0.01)
    for y in (0.55, -0.55):
        cart.box((2.0, 0.06, 0.4), (0, y, 0.95), DARK_WOOD, bevel=0)
        cart.tube(0.5, 0.09, (0.1, y * 1.18, 0.5), DARK_WOOD, turn=(90, 0, 0), sides=12)
        cart.tube(0.14, 0.13, (0.1, y * 1.18, 0.5), IRON, turn=(90, 0, 0), sides=8)
        cart.box((1.3, 0.08, 0.08), (-1.5, y * 0.7, 0.62), WOOD, turn=(0, -14, 0), bevel=0)
    cart.ball((1.7, 1.0, 0.9), (0, 0, 1.1), "#b89a4a")
    cart.build()
    export(os.path.join(OUT, "village.glb"))


weapons()
village()
