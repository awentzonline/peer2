"""Builds aliens.glb and grey.glb. The greys have the bones of people, so that they can play the same
clips and come apart at the same joints. Saucers have their origin in the middle of the disc."""
import math
import os
import sys

from human import HEIGHT, JOINTS, shares
from mathutils import Euler, Vector
from modeling import Model, export, reset, rig, sheet
from shrink import shrink
from skin import Skin, blend, mix, shade

OUT = sys.argv[sys.argv.index("--") + 1]
SKIN, SUIT, TRIM, SLIME = "#97b58a", "#8a90a8", "#6b4a9c", "#2f5a34"
SHOULDER, HIP = 0.155, 0.078
TALL = 1.42 / 1.93
"""Everything below is drawn as big as a person, and shrunk in the end."""


def joints():
    found = {}
    for name, (parent, (x, y, z)) in JOINTS.items():
        if name[:3] in ("arm", "for", "han"):
            x = math.copysign(SHOULDER, x)
        elif name[:3] in ("leg", "shi", "foo"):
            x = math.copysign(HIP, x)
        elif name == "jaw":
            y, z = 0.0, 1.55
        elif name in ("eyes", "lids"):
            y, z = -0.1, 1.68
        found[name] = (parent, (x * TALL, y * TALL, z * TALL))
    return found


def grey():
    reset()
    skin = Skin(JOINTS)
    # The trunk in a tight suit with a stripe.
    body = [(0.79, 0.055, 0.05), (0.83, 0.1, 0.075), (0.89, 0.108, 0.08), (0.96, 0.088, 0.068), (1.04, 0.08, 0.066), (1.12, 0.092, 0.072), (1.2, 0.112, 0.08),
            (1.28, 0.126, 0.082), (1.34, 0.118, 0.074), (1.38, 0.08, 0.06), (1.41, 0.045, 0.045)]  # fmt: skip
    skin.loft([((0, 0, z), (x, 0, 0), (0, y, 0), shares(z)) for z, x, y in body],
              lambda row, column: TRIM if row == 2 or column in (10, 11) else SUIT, 14)  # fmt: skip
    skin.ball((0, -0.082, 0.915), (0.026, 0.012, 0.022), "#d8c24a", {"hips": 1}, 8, 4)
    skin.loft([((0, 0, z), (r, 0, 0), (0, r, 0), w) for z, r, w in ((1.375, 0.066, {"chest": 1}), (1.4, 0.07, {"chest": 1}), (1.425, 0.058, {"chest": 1}))], TRIM, 12)
    skin.tube([(0, 0, 1.37), (0, 0.004, 1.42), (0, 0.008, 1.47), (0, 0.008, 1.53)], [0.036, 0.033, 0.034, 0.04], SKIN, [{"chest": 1}, mix("chest", "neck", 0.7), {"neck": 1}, {"head": 1}], 9)

    # A light bulb of a head. The chin is a part of its own, and hangs on the jaw.
    skull = [(1.532, 0.06, 0.07, 0.05), (1.545, 0.088, 0.092, 0.07), (1.58, 0.116, 0.108, 0.09), (1.63, 0.142, 0.122, 0.12), (1.69, 0.165, 0.134, 0.15), (1.75, 0.178, 0.142, 0.168),
             (1.81, 0.174, 0.138, 0.166), (1.86, 0.15, 0.12, 0.142), (1.9, 0.108, 0.088, 0.1), (1.924, 0.055, 0.046, 0.05), (1.93, 0.01, 0.01, 0.01)]  # fmt: skip
    rows = []
    for z, wide, front, back in skull:
        row = []
        for i in range(20):
            a = 2 * math.pi * i / 20
            y = -math.cos(a) * (front if math.cos(a) > 0 else back)
            # Veins, a bit.
            swell = 1 + 0.012 * math.sin(5 * a + z * 40)
            row.append(skin.point((math.sin(a) * wide * swell, y * swell, z), {"head": 1}))
        rows.append(row)
    tones = {vert: blend(SKIN, "#6f8f6c", min(1, max(0, (vert.co.z - 1.78) / 0.14)) * 0.55) for row in rows for vert in row}
    skin.grid(rows, tones, caps=(False, True))
    skin.grid([rows[0], [skin.point((v.co.x * 0.3, v.co.y * 0.4, 1.56), {"head": 1}) for v in rows[0]]], SLIME, caps=(False, True))
    chin = [(1.535, 0.074, 0.084, 0.05), (1.522, 0.07, 0.082, 0.045), (1.502, 0.05, 0.066, 0.035), (1.488, 0.022, 0.036, 0.02)]
    rows = [[skin.point((math.sin(a) * w, -math.cos(a) * (f if math.cos(a) > 0 else b), z), {"jaw": 1}) for a in (2 * math.pi * i / 14 for i in range(14))] for z, w, f, b in chin]
    skin.grid(rows, SKIN, caps=(False, True))
    skin.grid([rows[0], [skin.point((v.co.x * 0.7, v.co.y * 0.7, 1.52), {"jaw": 1}) for v in rows[0]]], SLIME, caps=(False, True))
    for i in range(7):  # needles
        a = (i - 3) * 0.3
        for bone, z, way in (("head", 1.536, -0.016), ("jaw", 1.532, 0.013)):
            at = Vector((math.sin(a) * 0.066, -math.cos(a) * 0.078, z))
            skin.tube([at, at + Vector((0, 0, way))], [0.0055, 0.001], "#e9edd2", {bone: 1}, 4)
    for x in (1, -1):
        eye(skin, x)
        skin.ball((x * 0.013, -0.12, 1.6), (0.004, 0.005, 0.008), SLIME, {"head": 1}, 5, 3)
        limbs(skin, "L" if x > 0 else "R", x)
    skin.weather(dark=0.55, dusty=0.2)
    rig(skin.build("Grey", TALL), joints())
    path = os.path.join(OUT, "grey.glb")
    export(path)
    shrink(path)


def eye(skin, x):
    """Big, black, and not quite level."""
    middle, turn = Vector((x * 0.076, -0.108, 1.675)), Euler((math.radians(-8), math.radians(x * 32), math.radians(x * 32)))
    rows = []
    for j in range(8):
        t = math.pi * (0.03 + 0.94 * j / 7)
        rows.append([skin.point(middle + Vector((math.cos(a) * math.sin(t) * 0.062, -math.cos(t) * 0.026, math.sin(a) * math.sin(t) * 0.04)) @ turn.to_matrix().transposed(), {"eyes": 1})
                     for a in (2 * math.pi * i / 14 for i in range(14))])  # fmt: skip
    skin.grid(rows, lambda row, _c: "#0b0a12" if row else "#1d1830", caps=(True, True))
    skin.ball(middle + Vector((x * 0.006 - 0.012, -0.027, 0.014)), (0.009, 0.006, 0.007), "#f4f6ff", {"eyes": 1}, 6, 4)


def limbs(skin, side, x):
    up, low, hand = f"arm_{side}", f"fore_{side}", f"hand_{side}"
    at = x * SHOULDER
    arm = [(1.39, 0.02, -0.05), (1.37, 0.036, -0.034), (1.33, 0.041, -0.008), (1.26, 0.034, 0), (1.18, 0.029, 0), (1.11, 0.029, 0), (1.05, 0.033, 0), (0.99, 0.03, 0),
           (0.9, 0.028, 0), (0.81, 0.021, 0), (0.75, 0.02, 0)]  # fmt: skip
    follows = lambda z: mix(up, "chest", (z - 1.32) / 0.08) if z > 1.32 else mix(low, hand, (0.79 - z) / 0.05) if z < 0.8 else mix(up, low, (1.1 - z) / 0.1)  # noqa: E731
    skin.loft([((at + inward * x, 0, z), (r, 0, 0), (0, r, 0), follows(z)) for z, r, inward in arm], lambda row, _c: TRIM if row == 3 else SUIT if row < 3 else SKIN, 9)
    skin.ball((at, 0, 0.71), (0.022, 0.034, 0.045), SKIN, {hand: 1}, 8, 5)
    for i, (y, long) in enumerate(((-0.028, 0.085), (0.0, 0.1), (0.028, 0.085))):
        skin.tube([(at, y, 0.68), (at - x * 0.004, y * 1.25, 0.68 - long * 0.5), (at - x * 0.022, y * 1.2, 0.68 - long)], [0.0105, 0.0095, 0.0125], shade(SKIN, 0.94 - i * 0.02), {hand: 1}, 5)
    skin.tube([(at, -0.026, 0.72), (at - x * 0.01, -0.058, 0.69), (at - x * 0.02, -0.066, 0.655)], [0.011, 0.01, 0.012], SKIN, {hand: 1}, 5)

    up, low, foot = f"leg_{side}", f"shin_{side}", f"foot_{side}"
    at = x * HIP
    leg = [(0.87, 0.045), (0.83, 0.057), (0.76, 0.056), (0.66, 0.046), (0.54, 0.038), (0.4375, 0.041), (0.36, 0.034), (0.25, 0.031), (0.12, 0.027), (0.07, 0.03)]
    follows = lambda z: mix("hips", up, (0.88 - z) / 0.08) if z > 0.7 else mix(low, foot, (0.12 - z) / 0.05) if z < 0.12 else mix(up, low, (0.5 - z) / 0.12)  # noqa: E731
    skin.loft([((at, 0, z), (r, 0, 0), (0, r * 1.05, 0), follows(z)) for z, r in leg], lambda row, _c: TRIM if row in (6, 8) else SUIT, 10)
    skin.loft([((at + x * 0.006, y, 0.02 + tall * 0.5), (wide, 0, 0), (0, 0, tall * 0.6), {foot: 1}) for y, wide, tall in
               ((0.055, 0.02, 0.05), (0.04, 0.038, 0.075), (-0.01, 0.042, 0.075), (-0.08, 0.052, 0.05), (-0.14, 0.054, 0.04), (-0.175, 0.03, 0.03))], TRIM, 9)  # fmt: skip


def revolve(model, profile, color, sides=32):
    """A surface around the middle: rows of (radius, height)."""
    sheet(model, [[(r * math.cos(a), r * math.sin(a), z) for a in (2 * math.pi * i / sides for i in range(sides))] for r, z in profile], color, closed=True)


def saucer(name, r, lights, decks):
    hull = Model(name)
    light, dark = "#b9c0cc", "#717a8c"
    revolve(hull, [(0.001, -0.27 * r), (0.2 * r, -0.27 * r), (0.26 * r, -0.2 * r)], "#3c4354")
    revolve(hull, [(0.26 * r, -0.2 * r), (0.5 * r, -0.16 * r), (0.82 * r, -0.07 * r), (0.97 * r, -0.02 * r)], dark)
    revolve(hull, [(0.97 * r, -0.02 * r), (r, 0.015 * r), (0.97 * r, 0.05 * r)], "#565e70")
    revolve(hull, [(0.97 * r, 0.05 * r), (0.78 * r, 0.11 * r), (0.55 * r, 0.17 * r)], light)
    revolve(hull, [(0.55 * r, 0.17 * r), (0.5 * r, 0.2 * r), (0.42 * r, 0.21 * r)], TRIM)
    for i in range(12):  # seams between plates
        a = 2 * math.pi * i / 12
        hull.box((0.36 * r, 0.018 * r, 0.02 * r), (0.76 * r * math.cos(a), 0.76 * r * math.sin(a), 0.115 * r), dark, turn=(0, 16, math.degrees(a)), bevel=0)
    top = 0.2 * r
    for wide, high in decks:
        revolve(hull, [(wide * r, top), (wide * r * 0.94, top + high * r), (0.001, top + high * r * 1.02)], light)
        for i in range(16):
            a = 2 * math.pi * i / 16
            hull.box((0.02 * r, 0.05 * r, 0.05 * r), (wide * 0.975 * r * math.cos(a), wide * 0.975 * r * math.sin(a), top + high * r * 0.5), "#2a3042", turn=(0, 0, math.degrees(a)), bevel=0)
        top += high * r
    for i in range(3):  # landing gear that was never pulled in
        a = 2 * math.pi * i / 3 + 0.5
        hull.tube(0.02 * r, 0.16 * r, (0.6 * r * math.cos(a), 0.6 * r * math.sin(a), -0.18 * r), "#565e70", sides=6)
        hull.ball((0.09 * r, 0.09 * r, 0.04 * r), (0.6 * r * math.cos(a), 0.6 * r * math.sin(a), -0.26 * r), "#565e70")
    hull.build()

    bulbs = Model(f"{name}_lights")
    for i in range(lights):
        a = 2 * math.pi * i / lights
        bulbs.ball((0.09 * r, 0.09 * r, 0.07 * r), (0.93 * r * math.cos(a), 0.93 * r * math.sin(a), -0.035 * r), "#ffffff", glow=True)
    bulbs.tube(0.19 * r, 0.03 * r, (0, 0, -0.28 * r), "#ffffff", sides=20, glow=True)
    bulbs.build()

    size = 0.42 * r if not decks else decks[-1][0] * r * 0.72
    dome = Model(f"{name}_dome")
    revolve(dome, [(size * math.cos(t), top + size * 0.92 * math.sin(t)) for t in (math.pi / 2 * i / 8 * 0.999 for i in range(9))], "#ffffff", 24)
    dome.build()
    pilot = Model(f"{name}_pilot")  # only the head and shoulders are ever seen
    pilot.ball((0.5 * size, 0.36 * size, 0.4 * size), (0, 0, top + 0.12 * size), SUIT, detail=2)
    pilot.ball((0.62 * size, 0.56 * size, 0.6 * size), (0, 0, top + 0.56 * size), SKIN, detail=3)
    pilot.ball((0.3 * size, 0.3 * size, 0.26 * size), (0, -0.05 * size, top + 0.3 * size), SKIN, detail=2)
    for x in (1, -1):
        pilot.ball((0.23 * size, 0.12 * size, 0.16 * size), (x * 0.15 * size, -0.24 * size, top + 0.5 * size), "#0b0a12", detail=2, turn=(0, x * 28, x * 22))
    pilot.build()


grey()
reset()
saucer("saucer", 1.5, 14, [])
saucer("mothership", 3.8, 26, [(0.36, 0.09), (0.25, 0.08)])
for i, (wide, long) in enumerate(((0.9, 0.7), (0.6, 0.9), (0.5, 0.4))):  # what is left of one
    scrap = Model(f"scrap_{i}")
    sheet(scrap, [[(wide * (u / 4 - 0.5), long * (v / 4 - 0.5) * (1 - 0.3 * ((u + v) % 2)), 0.12 * math.sin(u * 1.3 + v + i)) for u in range(5)] for v in range(5)], ("#b9c0cc", "#717a8c", TRIM)[i])
    scrap.build()
path = os.path.join(OUT, "aliens.glb")
export(path)
shrink(path)
assert HEIGHT == 1.75
