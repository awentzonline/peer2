"""Builds what is inside of people and animals, for when it does not stay there."""
import math
import os
import random
import sys

from modeling import export, reset
from shrink import shrink
from skin import Skin

OUT = sys.argv[sys.argv.index("--") + 1]
MEAT, RAW, FAT, BONE = "#b3201c", "#d9483c", "#f0c9a0", "#f0e6cc"
ON = {"hips": 1}  # a bone that does not exist: these have no skeleton
rng = random.Random(4)


def part(name, draw):
    """Every part has its origin in the middle, as things that tumble need it."""
    skin = Skin(ON)
    draw(skin)
    skin.build(name, 1)


def knob(skin, at, size):
    skin.ball(at, (size, size, size), BONE, ON, 6, 4)


def stump(skin):
    # A cut through a limb with a radius of 1, that looks up.
    skin.ball((0, 0, -0.1), (1, 1, 0.5), lambda row, c: MEAT if (row + c) % 3 else "#8f1512", ON, 10, 4)
    skin.ball((0, 0, 0.22), (0.72, 0.72, 0.3), lambda row, c: RAW if (row + c) % 2 else "#c4342c", ON, 9, 4)
    skin.tube([(0, 0, 0), (0.02, 0, 0.75), (0.05, 0.03, 1.05)], [0.26, 0.24, 0.33], BONE, ON, 7)
    for i in range(5):
        a = i * 1.3
        x, y = math.cos(a), math.sin(a)
        skin.tube([(x * 0.7, y * 0.7, 0), (x * 0.9, y * 0.9, 0.35), (x * 1.15, y * 1.1, 0.15 + 0.2 * (i % 2))], [0.12, 0.09, 0.03], MEAT, ON, 5)


def guts(skin):
    path = [(math.sin(t * 1.9) * 0.16, math.cos(t * 2.6) * 0.1, 0.05 * math.sin(t * 3.3) + 0.012 * t) for t in (i * 0.42 for i in range(26))]
    radii = [0.036 if i % 2 else 0.044 for i in range(26)]
    skin.tube(path, radii, lambda row, _c: "#d98a86" if row % 4 else "#b85a5c", ON, 7)


def gut_rope(skin):
    path = [(0.05 * math.sin(i * 1.1), 0.04 * math.cos(i * 0.9), (i - 7) * 0.075) for i in range(15)]
    skin.tube(path, [0.03 if i % 2 else 0.037 for i in range(15)], "#d98a86", ON, 6)


def eyeball(skin):
    skin.ball((0, 0, 0), (0.05, 0.05, 0.05), lambda row, _c: ["#0c0a0a", "#5a7a8a", "#5a7a8a"][row] if row < 2 else "#f4efe2", ON, 9, 8, front=True)
    skin.tube([(0, 0.045, 0), (0.02, 0.1, 0.01), (0, 0.15, -0.02)], [0.012, 0.01, 0.007], MEAT, ON, 5)


def bone(skin):
    skin.tube([(0, 0, -0.14), (0, 0, 0.14)], [0.022, 0.022], BONE, ON, 7)
    for z in (-0.15, 0.15):
        for x in (-0.022, 0.022):
            knob(skin, (x, 0, z), 0.032)


def ribs(skin):
    skin.tube([(0, 0.1, -0.2), (0, 0.12, 0), (0, 0.1, 0.2)], [0.028, 0.03, 0.028], BONE, ON, 6)
    for i in range(5):
        z = -0.16 + i * 0.08
        for x in (1, -1):
            curve = [(0, 0.1, z), (x * 0.13, 0.06, z), (x * 0.15, -0.05, z - 0.02), (x * 0.05, -0.12, z - 0.03)]
            skin.tube(curve[: 4 if i % 2 else 3], [0.016] * (4 if i % 2 else 3), BONE, ON, 5)
    skin.ball((0.02, 0.03, 0), (0.1, 0.05, 0.13), MEAT, ON, 7, 5)


def brain(skin):
    for x in (0.035, -0.035):
        skin.ball((x, 0, 0), (0.042, 0.075, 0.05), lambda row, c: "#e0a0a0" if (row + c) % 2 else "#c47a80", ON, 9, 6)


def chunk(skin):
    skin.ball((0, 0, 0), (0.075, 0.055, 0.045), lambda row, c: [MEAT, RAW, "#8f1512"][rng.randrange(3)], ON, 7, 4, smooth=False)
    skin.ball((0.03, 0, 0.025), (0.05, 0.04, 0.02), FAT, ON, 6, 3, smooth=False)


def steak(skin):
    # Straight out of a cartoon.
    skin.ball((0, 0, 0), (0.15, 0.11, 0.035), RAW, ON, 10, 4)
    skin.ball((0, 0, -0.004), (0.165, 0.125, 0.028), FAT, ON, 10, 4)
    skin.tube([(0.03, 0, -0.045), (0.03, 0, 0.045)], [0.03, 0.03], BONE, ON, 7)


def heart(skin):
    skin.ball((0, 0, 0), (0.05, 0.045, 0.065), "#8f1512", ON, 8, 5)
    for x in (0.02, -0.018):
        skin.tube([(x, 0, 0.04), (x * 2, 0, 0.09)], [0.018, 0.014], RAW, ON, 6)


def tooth(skin):
    skin.ball((0, 0, 0.01), (0.022, 0.018, 0.02), "#efe6c8", ON, 6, 4)
    for x in (0.01, -0.01):
        skin.tube([(x, 0, 0), (x * 1.4, 0, -0.035)], [0.009, 0.003], "#e0d2a0", ON, 4)


def carrot(skin):
    # There is always carrot in it.
    skin.tube([(0, 0, -0.012), (0, 0, 0.012)], [0.026, 0.026], "#ee7a1c", ON, 7)


reset()
for draw in (stump, guts, gut_rope, eyeball, bone, ribs, brain, chunk, steak, heart, tooth, carrot):
    part(draw.__name__, draw)
path = os.path.join(OUT, "gore.glb")
export(path)
shrink(path)
