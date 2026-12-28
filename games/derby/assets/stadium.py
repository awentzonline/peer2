"""Builds stadium.glb: pieces to stand around the arena. The game places them by name."""
import os
import random
import sys

from modeling import Model, export, reset

OUT = sys.argv[sys.argv.index("--") + 1]
CONCRETE, STEEL, WOOD, RUBBER = "#9c968c", "#6d747c", "#8a6a45", "#202022"
random.seed(8)
reset()

barrier = Model("barrier")  # 4 m wide, faces the arena at -y
barrier.box((4.02, 0.5, 0.45), (0, 0.2, 0.2), CONCRETE, bevel=0)
barrier.box((4.02, 0.3, 0.75), (0, 0.24, 0.75), CONCRETE, bevel=0)
for i in range(5):
    barrier.box((0.8, 0.04, 0.28), (-1.6 + i * 0.8, 0.08, 0.85), "#c23b2a" if i % 2 else "#e9e2d2", bevel=0)
barrier.build()

tires = Model("tires")
for x, n in ((-0.72, 3), (0, 4), (0.72, 3)):
    for i in range(n):
        tires.tube(0.36, 0.23, (x + random.uniform(-0.04, 0.04), 0, 0.12 + i * 0.235), RUBBER, sides=12)
        tires.tube(0.19, 0.235, (x, 0, 0.12 + i * 0.235), "#39393c", sides=8)
tires.build()

stand = Model("stand")  # 14 m wide; rows rise towards +y
for row in range(6):
    stand.box((14, 0.9, 0.12), (0, row * 0.95, 0.9 + row * 0.62), WOOD, bevel=0)
    stand.box((14, 0.08, 0.62), (0, row * 0.95 + 0.43, 0.6 + row * 0.62), STEEL, bevel=0)
for x in (-6.8, -2.3, 2.3, 6.8):
    stand.box((0.16, 0.16, 4.6), (x, 5.1, 2.3), STEEL, bevel=0)
    stand.box((0.12, 5.6, 0.12), (x, 2.4, 2.2), STEEL, turn=(33, 0, 0), bevel=0)
    stand.box((0.16, 0.16, 4.4), (x, 5.2, 6.4), STEEL, bevel=0)
stand.box((14.6, 6.4, 0.14), (0, 2.5, 8.3), "#8f3b2c", turn=(-7, 0, 0), bevel=0)
stand.build()

person = Model("person")
person.box((0.42, 0.26, 0.6), (0, 0, 0.42), "#ffffff", taper=0.85, bevel=0)
person.ball((0.25, 0.25, 0.28), (0, 0, 0.88), "#d9a27c", detail=1)
person.build()

light = Model("floodlight")
light.tube(0.2, 13, (0, 0, 6.5), STEEL, sides=8, taper=0.6)
light.box((3.4, 0.3, 1.7), (0, 0, 13.4), "#3b4047", bevel=0.02)
for x in range(4):
    for z in range(2):
        light.tube(0.32, 0.16, (-1.2 + x * 0.8, -0.2, 13.05 + z * 0.75), "#ffffff", turn=(90, 0, 0), sides=10, glow=True)
light.build()

gate = Model("gate")
for x in (-4, 4):
    gate.box((0.5, 0.5, 7), (x, 0, 3.5), STEEL, bevel=0.03)
gate.box((9, 0.35, 1.9), (0, 0, 6.6), "#1f2a44", bevel=0.05)
gate.box((9.3, 0.2, 0.15), (0, 0, 7.6), "#e3b23c", bevel=0)
gate.box((9.3, 0.2, 0.15), (0, 0, 5.6), "#e3b23c", bevel=0)
gate.build()

wreck = Model("container")
wreck.box((6, 2.4, 2.5), (0, 0, 1.25), "#3f6d7a", bevel=0.02)
for i in range(14):
    wreck.box((0.12, 2.5, 2.3), (-2.8 + i * 0.43, 0, 1.25), "#365f6b", bevel=0)
wreck.build()
export(os.path.join(OUT, "stadium.glb"))
