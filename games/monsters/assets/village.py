"""Builds village.glb: houses, a chapel, a windmill, what stands around there, plants, and the weapons of the mob.
The game picks parts by name. All share one painted texture; what is lit from inside is made of `Window`."""
import math
import os
import random
import sys

import bmesh
import nature
import numpy as np
from craft import Craft, Patch, layered, smooth_noise, spots, warm, wood
from mathutils import Vector
from modeling import export, reset
from shrink import shrink
from skin import shade

OUT = sys.argv[sys.argv.index("--") + 1]
SIZE = (1024, 1024)
SCALE = 190  # pixels per metre
MATERIALS = ["Village", "Window"]
BEAM, OLD, PALE, FRESH = "#5b4332", "#8f7a62", "#b39a78", "#a67d54"
IRON, STONE, GRAVEL = "#4c4e54", "#a3a0a4", "#8a8894"
LIGHT, DIM, NIGHT = "#ffc266", "#f0913c", "#2b3348"
MUD = "#4d4438"

planks = [Patch(SIZE, 0, i * 54, 1024, 54, SCALE) for i in range(6)]
iron = Patch(SIZE, 0, 324, 1024, 38, SCALE)
white = Patch(SIZE, 0, 362, 18, 18)
plaster = Patch(SIZE, 0, 380, 1024, 200, SCALE)
masonry = Patch(SIZE, 0, 580, 1024, 256, SCALE)
shingles = [Patch(SIZE, 0, 836 + i * 62, 1024, 62, SCALE) for i in range(3)]
PLAIN = white.at(0.5, 0.5)
dice = random.Random(1818)


def picture():
    rng = np.random.default_rng(1818)
    sheet = np.ones((*SIZE, 3))

    def put(patch, pixels):
        sheet[patch.low : patch.low + patch.high, patch.left : patch.left + patch.wide] = np.clip(pixels, 0, 1)

    for i, patch in enumerate(planks):
        put(patch, wood(patch.high, patch.wide, rng, knots=i % 4, cracks=0.6 + 0.1 * i) * 1.1)
    rust = spots(iron.high, 1024, 12, 18, rng, 0.3, 5)[..., None]
    put(iron, (1 - rust) * 0.92 + rust * np.array((0.95, 0.7, 0.55)))
    high, wide = plaster.high, plaster.wide
    gray = 0.9 + 0.16 * (layered(high, wide, 60, 90, rng) - 0.5) + 0.1 * (layered(high, wide, 4, 5, rng, 3) - 0.5)
    crack = np.clip((np.abs(layered(high, wide, 70, 80, rng, 3) - 0.5) < 0.006) * 0.35, 0, 1)
    damp = spots(high, wide, 50, 70, rng, 0.14, 3)
    put(plaster, warm(gray * (1 - crack), (0.96, 0.9, 0.82)) * (1 - 0.2 * damp[..., None]))

    high, wide = masonry.high, masonry.wide
    wall = np.zeros((high, wide))
    course = 64
    y, x = np.mgrid[0:course, 0:wide].astype(float)
    for row in range(high // course):
        edge = 0
        while edge < wide:
            long = min(wide - edge, rng.integers(62, 140))
            if wide - edge - long < 50:
                long = wide - edge
            inside = np.minimum(np.minimum(x - edge, edge + long - 1 - x), np.minimum(y, course - 1 - y) * 1.1)
            inside = inside + 5 * (smooth_noise(course, wide, 14, 22, rng) - 0.5)
            block = np.clip((inside - 2) / 5, 0, 1) * rng.uniform(0.7, 1)
            here = (x >= edge) & (x < edge + long)
            wall[row * course : (row + 1) * course][here] = (0.36 + 0.6 * block)[here]
            edge += long
    wall *= 0.92 + 0.35 * (layered(high, wide, 14, 18, rng, 4) - 0.5)
    put(masonry, warm(np.clip(wall, 0, 1), (0.9, 0.88, 0.86)))

    for patch in shingles:
        high = patch.high
        y, x = np.mgrid[0:high, 0:wide].astype(float)
        row, edge = np.zeros((high, wide)), 0
        while edge < wide:
            long = min(wide - edge, rng.integers(34, 62))
            side = np.minimum(x - edge, edge + long - 1 - x)
            here = (x >= edge) & (x < edge + long)
            tone = rng.uniform(0.62, 1) * (0.72 + 0.28 * np.clip(side / 4, 0, 1)) * (1 - 0.35 * (y / high) ** 2)
            row[here] = tone[here]
            edge += long
        put(patch, warm(np.clip(row * (0.9 + 0.3 * (layered(high, wide, 30, 5, rng, 3) - 0.5)), 0, 1), (0.95, 0.9, 0.86)))
    return sheet


# ---- Helpers ----


class Plane:
    """Something flat that things are fixed to: `across`, `up`, and how far they stand `out` of it."""

    def __init__(self, origin, across, up=(0, 0, 1)):
        self.origin, self.across, self.up = Vector(origin), Vector(across).normalized(), Vector(up).normalized()
        self.out = self.across.cross(self.up)

    def at(self, u, v, out=0.0):
        return self.origin + self.across * u + self.up * v + self.out * out


def craft(seed):
    return Craft(MATERIALS, PLAIN, seed)


def cover(m, plane, left, right, low, high, color, patch, step=0.45, out=0.0, edge=None, shift=0.0):
    """A surface with a texture that goes on over all of it. `edge(v)` gives other sides to a gable."""
    wide, tall = patch.wide / patch.scale, patch.high / patch.scale
    cuts = lambda a, b, size: [a, *[i * size for i in range(math.ceil(a / size + 1e-6), math.ceil(b / size - 1e-6))], b]  # noqa: E731
    for v0, v1 in zip(cuts(low, high, tall), cuts(low, high, tall)[1:]):
        for u0, u1 in zip(cuts(left, right, wide), cuts(left, right, wide)[1:]):
            rows = []
            down, count = max(1, round((v1 - v0) / step)), max(1, round((u1 - u0) / step))
            for j in range(down + 1):
                v = v0 + (v1 - v0) * j / down
                row = []
                for i in range(count + 1):
                    u = u0 + (u1 - u0) * i / count
                    if edge:
                        first, last = edge(v)
                        u = first + (last - first) * (u - left) / (right - left)
                    s, t = ((u - left + shift) / wide) % 1, (v - v0 + (v0 % tall)) / tall
                    if i == count and s < 1e-6:
                        s = 1
                    row.append(m.spot(plane.at(u, v, out), patch.at(s, t), plane.out))
                rows.append(row)
            m.grid(rows, color, closed=False)
            verts = [vert for row in rows for vert in row]
            m.sheets.append((verts, plane.out, verts))


def bar(m, plane, a, b, wide=0.15, thick=0.12, color=BEAM, out=0.0, **more):
    """A piece of wood on a plane, from (u, v) to (u, v). What is inside the wall is left out."""
    more = {"pieces": 1, "wear": 0.008, "chamfer": 0.01, **more}
    tone = shade(color, dice.uniform(0.85, 1.15))
    known = len(m.mesh.faces)
    m.beam([plane.at(*a, out), plane.at(*b, out)], wide, thick, tone, dice.choice(planks), plane.out, **more)
    m.mesh.faces.ensure_lookup_table()
    hidden = [face for face in m.mesh.faces[known:] if all((vert.co - plane.origin).dot(plane.out) < 0.004 for vert in face.verts)]
    bmesh.ops.delete(m.mesh, geom=hidden, context="FACES")


def boards(m, plane, left, right, low, high, count, color, out, thick=0.04, wear=0.004):
    """Standing side by side, like doors and shutters."""
    wide = (right - left) / count
    for i in range(count):
        u = left + (i + 0.5) * wide
        bar(m, plane, (u, low), (u, high), wide * 0.96, thick, color, out, pieces=1, wear=wear)


def pane(m, plane, left, right, low, high, out, color):
    m.use("Window")
    corners = [m.spot(plane.at(u, v, out), PLAIN, plane.out) for u, v in ((left, low), (right, low), (right, high), (left, high))]
    m.exempt.update(corners)
    m.face(corners, color)
    m.sheets.append((corners, plane.out, corners))
    m.use("Village")


def window(m, plane, u, v, wide=0.72, high=0.86, shutters=None, flowers=False, lit=None):
    lit = lit or dice.choice([LIGHT, LIGHT, DIM, NIGHT])
    left, right, low, top = u - wide / 2, u + wide / 2, v - high / 2, v + high / 2
    pane(m, plane, left, right, low, top, 0.02, lit)
    for a, b in (((left, low), (left, top)), ((right, low), (right, top)), ((left - 0.05, low), (right + 0.05, low)), ((left - 0.05, top), (right + 0.05, top))):
        bar(m, plane, a, b, 0.09, 0.14, OLD, 0.03, pieces=1)
    bar(m, plane, (u, low), (u, top), 0.035, 0.05, OLD, 0.03, pieces=1, wear=0)
    bar(m, plane, (left, v + 0.08), (right, v + 0.08), 0.035, 0.05, OLD, 0.03, pieces=1, wear=0)
    if shutters:
        for side in (-1, 1):
            middle = u + side * (wide / 2 + 0.27)
            boards(m, plane, middle - 0.2, middle + 0.2, low - 0.02, top + 0.02, 3, shutters, 0.075, 0.03)
            for z in (low + 0.16, top - 0.16):
                bar(m, plane, (middle - 0.19, z), (middle + 0.19, z), 0.07, 0.025, shutters, 0.1, pieces=1)
    if flowers:
        bar(m, plane, (left - 0.02, low - 0.13), (right + 0.02, low - 0.13), 0.17, 0.2, PALE, 0.15, pieces=1)
        for i in range(9):
            at = plane.at(left + (i + 0.5) / 9 * wide, low - 0.01 + dice.uniform(0, 0.07), 0.15 + dice.uniform(-0.05, 0.08))
            m.ball(at, (0.07, 0.06, 0.06), "#3f5a2c" if i % 2 else dice.choice(["#c2394a", "#d9c04a", "#c9607a"]), {}, 5, 3)


def door(m, plane, u, wide=0.92, high=1.86, color="#6b4a30", low=0.0):
    boards(m, plane, u - wide / 2, u + wide / 2, low, low + high, 5, color, 0.03)
    for side in (-1, 1):
        bar(m, plane, (u + side * (wide / 2 + 0.06), low), (u + side * (wide / 2 + 0.06), low + high + 0.06), 0.15, 0.2, BEAM, 0.03)
    bar(m, plane, (u - wide / 2 - 0.16, low + high + 0.08), (u + wide / 2 + 0.16, low + high + 0.08), 0.18, 0.24, BEAM, 0.03)
    for v in (low + 0.35, low + high - 0.35):
        m.beam([plane.at(u - wide / 2 + 0.03, v, 0.062), plane.at(u + wide * 0.28, v, 0.062)], 0.05, 0.015, IRON, iron, plane.out, chamfer=0.003)
    ring = [plane.at(u + wide * 0.34 + 0.05 * math.cos(a), low + high * 0.5 + 0.05 * math.sin(a), 0.075) for a in np.linspace(0, 2 * math.pi, 9)]
    m.rope(ring, 0.01, IRON)
    m.beam([plane.at(u - wide * 0.65, 0.07, 0.2), plane.at(u + wide * 0.65, 0.07, 0.2)], 0.4, 0.14, STONE, masonry, chamfer=0.02, pieces=3)


def framed(m, plane, wide, floors, color, shutters, high=2.35, foot=0.4):
    """A front with timber between plaster. `floors` lists what each field has, from below."""
    cover(m, plane, 0, wide, 0, foot, STONE, masonry, out=0.05)
    m.beam([plane.at(-0.05, foot, 0.03), plane.at(wide + 0.05, foot, 0.03)], 0.16, 0.06, STONE, masonry, chamfer=0.01, pieces=4)
    for level, fields in enumerate(floors):
        low, top = level * high + (foot if level == 0 else 0), (level + 1) * high
        size = wide / len(fields)
        for i, field in enumerate(fields):
            left, middle = i * size, (i + 0.5) * size
            cover(m, plane, left, left + size, low, top, shade(color, dice.uniform(0.94, 1.04)), plaster, shift=dice.uniform(0, 3))
            if field == "door":
                door(m, plane, middle)
            elif field in ("window", "flowers"):
                sill = level * high + 1.42
                window(m, plane, middle, sill, shutters=shutters, flowers=field == "flowers")
                bar(m, plane, (left, sill - 0.62), (left + size, sill - 0.62), 0.12, 0.1)
            elif field == "brace":
                lean = 1 if i < len(fields) / 2 else -1
                ends = (left, left + size)[::lean]
                bar(m, plane, (ends[0], low), (ends[1], top), 0.13, 0.09)
                bar(m, plane, (left, (low + top) / 2), (left + size, (low + top) / 2), 0.12, 0.1)
            elif field == "cross":
                bar(m, plane, (left, low), (left + size, top), 0.12, 0.085)
                bar(m, plane, (left + size, low), (left, top), 0.12, 0.09)
        for i in range(len(fields) + 1):
            bar(m, plane, (i * size, low), (i * size, top), 0.17, 0.13, pieces=2)
        bar(m, plane, (-0.08, top - 0.02), (wide + 0.08, top - 0.02), 0.19, 0.15, pieces=3)


def gable(m, plane, wide, low, rise, color, lit=None):
    """The triangle below a roof."""
    edge = lambda v: (wide / 2 * (v - low) / rise, wide - wide / 2 * (v - low) / rise)  # noqa: E731
    cover(m, plane, 0, wide, low, low + rise * 0.985, color, plaster, edge=edge)
    collar = low + rise * 0.52
    first, last = edge(collar)
    bar(m, plane, (first, collar), (last, collar), 0.15, 0.12, pieces=2)
    bar(m, plane, (wide / 2, collar), (wide / 2, low + rise * 0.96), 0.14, 0.11)
    for side in (0.3, 0.7):
        bar(m, plane, (wide * side, low), (wide * side, collar), 0.13, 0.1)
    for a, b in ((0.02, 0.3), (0.98, 0.7)):
        bar(m, plane, (wide * a, low), (wide * b, collar), 0.12, 0.085)
    window(m, plane, wide / 2, low + rise * 0.26, 0.6, 0.62, lit=lit)


def slope(m, plane, wide, long, color, sag=0.1, course=0.3):
    """Shingles on a roof, whose rows lie over each other. `plane` starts at the eaves; `up` goes to the ridge."""
    count = round(long / course)
    columns = max(4, round(wide / 0.42))
    bend = lambda u, v: -sag * (1 - (2 * u / wide - 1) ** 2) * math.sin(min(1, v / long) * math.pi * 0.6 + 0.3)  # noqa: E731
    for j in range(count):
        low, top = j * long / count - 0.05, (j + 1) * long / count + 0.03
        patch, shift = dice.choice(shingles), dice.uniform(0, 0.4)
        tone = shade(color, dice.uniform(0.82, 1.12))
        jag = [dice.uniform(-0.035, 0.03) for _ in range(columns + 1)]
        rows = []
        for v, out, t in ((low, 0.0, 0.02), (low, 0.06, 0.05), (top, 0.012, 1)):
            row = []
            for i in range(columns + 1):
                u = i / columns * wide
                along = v + (jag[i] if t < 1 else 0)
                row.append(m.spot(plane.at(u, along, out + bend(u, v)), patch.at((shift + u / 5.4) % 1 if u else shift, t), None if t < 0.04 else plane.out))
            rows.append(row)
        # Not where the texture starts again.
        for i in range(columns):
            quads = [rows[k][i : i + 2] for k in range(3)]
            if abs(m.places[quads[0][0]][0] - m.places[quads[0][1]][0]) > 0.5:
                for quad in quads:
                    fresh = m.spot(quad[1].co, (0.999, m.places[quad[1]][1]), plane.out)
                    quad[1] = fresh
            m.grid(quads, tone, closed=False)
        verts = [vert for row in rows[1:] for vert in row]
        m.sheets.append(([vert for row in rows for vert in row], plane.out, verts))


def roof(m, middle, wide, span, rise, color, along=(1, 0, 0), over=0.4, sag=0.1):
    """Two slopes that meet over `middle`, whose ridge runs along x or y."""
    along = Vector(along)
    aside = Vector((along.y, -along.x, 0))
    middle = Vector(middle)
    for side in (1, -1):
        out = aside * side
        ridge = middle + Vector((0, 0, rise))
        eaves = middle + out * span / 2
        up = (ridge - eaves).normalized()
        long = (ridge - eaves).length + over
        across = -along * side if up.cross(along).dot(out) < 0 and side else along
        across = along if along.cross(up).z > 0 else -along
        corner = ridge - up * long - across * (wide / 2 + over * 0.7) + Vector((0, 0, 0.1))
        slope(m, Plane(corner, across, up), wide + over * 1.4, long, color, sag)
        # The boards at both ends.
        for end in (-1, 1):
            at = along * end * (wide / 2 + over * 0.66) + Vector((0, 0, 0.03))
            m.beam([ridge + at, ridge - up * (long - 0.04) + at], 0.07, 0.17, shade(BEAM, dice.uniform(0.8, 1)), dice.choice(planks), across.cross(up), pieces=5, chamfer=0.01)
    ends = [middle + along * end * (wide / 2 + over * 0.68) + Vector((0, 0, rise + 0.15)) for end in (-1, 0, 1)]
    ends[1].z -= sag * 0.35
    m.beam(ends, 0.24, 0.12, shade(color, 0.8), dice.choice(planks), pieces=4, chamfer=0.03, wear=0.01)


def chimney(m, x, y, low, high, size=0.5):
    half = size / 2
    corners = [(-half, -half), (half, -half), (half, half), (-half, half)]
    for i, (a, b) in enumerate(zip(corners, corners[1:] + corners[:1])):
        origin = Vector((x + a[0], y + a[1], 0))
        cover(m, Plane(origin, (b[0] - a[0], b[1] - a[1], 0)), 0, size, low, high, STONE, masonry, shift=i * 0.7)
    m.beam([(x - half - 0.08, y, high), (x + half + 0.08, y, high)], size + 0.16, 0.12, STONE, masonry, chamfer=0.02, pieces=2)
    m.beam([(x - half * 0.6, y, high + 0.1), (x + half * 0.6, y, high + 0.1)], size * 0.6, 0.14, "#5c4a44", masonry, chamfer=0.01)


def finish(m, name, sheet, reach=0.6, dusty=0.9, soil=0.5, dark=0.32):
    m.age(dark, reach, MUD, dusty, soil)
    m.build(name, sheet)


def house(name, sheet, wide, deep, front, side, wall, tiles, shutters, seed, rise=None, facing=False):
    """`front` and `side` are lists of floors for `framed`; `facing` turns the gable to the street."""
    m = craft(seed)
    dice.seed(seed)
    high = 2.35 * len(front)
    planes = {
        "front": Plane((-wide / 2, -deep / 2, 0), (1, 0, 0)), "right": Plane((wide / 2, -deep / 2, 0), (0, 1, 0)),
        "left": Plane((-wide / 2, deep / 2, 0), (0, -1, 0)),
    }  # fmt: skip
    framed(m, planes["front"], wide, front, wall, shutters)
    for one in ("right", "left"):
        framed(m, planes[one], deep, side, wall, None)
    if facing:
        rise = rise or wide * 0.62
        gable(m, planes["front"], wide, high, rise, wall)
        roof(m, (0, 0, high), deep, wide, rise, tiles, (0, 1, 0), 0.42)
        chimney(m, wide * 0.24, 0.3, high + rise * 0.3, high + rise + 0.35)
    else:
        rise = rise or deep * 0.62
        for one in ("right", "left"):
            gable(m, planes[one], deep, high, rise, wall)
        roof(m, (0, 0, high), wide, deep, rise, tiles, (1, 0, 0), 0.42)
        chimney(m, wide * 0.28, deep * 0.14, high + rise * 0.4, high + rise + 0.55)
        # The ends of the rafters.
        for i in range(round(wide / 0.55)):
            x = -wide / 2 + (i + 0.5) * wide / round(wide / 0.55)
            m.beam([(x, -deep / 2 + 0.1, high + 0.0), (x, -deep / 2 - 0.3, high - 0.17)], 0.09, 0.11, BEAM, dice.choice(planks), chamfer=0.008)
    finish(m, name, sheet)


def arched(m, plane, u, low, wide, high, color, frame=STONE):
    """A window with a pointed top."""
    outline = [(-0.5, 0), (0.5, 0), (0.5, 0.62), (0.4, 0.78), (0.23, 0.91), (0, 1), (-0.23, 0.91), (-0.4, 0.78), (-0.5, 0.62)]
    spots_ = [(u + x * wide, low + y * high) for x, y in outline]
    m.use("Window")
    corners = [m.spot(plane.at(*at, 0.02), PLAIN, plane.out) for at in spots_]
    m.exempt.update(corners)
    m.face(corners, color)
    m.sheets.append((corners, plane.out, corners))
    m.use("Village")
    around = [plane.at(*at, 0.04) for at in spots_]
    for a, b in zip(around, around[1:] + around[:1]):
        m.beam([a, b], 0.13, 0.14, frame, masonry, plane.out, chamfer=0.015)
    m.beam([plane.at(u, low, 0.03), plane.at(u, low + high * 0.97, 0.03)], 0.04, 0.05, IRON, iron, plane.out, chamfer=0.004)
    for share in (0.3, 0.6):
        m.beam([plane.at(u - wide / 2, low + high * share, 0.03), plane.at(u + wide / 2, low + high * share, 0.03)], 0.03, 0.05, IRON, iron, plane.out, chamfer=0.004)


def chapel(sheet):
    m = craft(12)
    dice.seed(12)
    wide, deep, high, rise = 4.4, 6.0, 3.7, 3.2
    left, right = Plane((-wide / 2, deep / 2, 0), (0, -1, 0)), Plane((wide / 2, -deep / 2, 0), (0, 1, 0))
    front = Plane((-wide / 2, -deep / 2, 0), (1, 0, 0))
    for plane, long in ((left, deep), (right, deep), (front, wide)):
        cover(m, plane, 0, long, 0, high, STONE, masonry)
    cover(m, front, 0, wide, high, high + rise * 0.98, STONE, masonry, edge=lambda v: (wide / 2 * (v - high) / rise, wide - wide / 2 * (v - high) / rise))
    for plane in (left, right):
        for u in (1.5, 3.0, 4.5):
            arched(m, plane, u, 1.2, 0.7, 1.9, dice.choice(["#e0903a", "#c9584a", "#6f8fd0"]))
        for u in (0.7, 2.25, 3.75, 5.3):
            m.beam([plane.at(u, 0, 0.14), plane.at(u, 2.7, 0.08)], 0.4, 0.36, STONE, masonry, plane.out, pieces=5, taper=[1, 0.7])
    roof(m, (0, 0, high), deep, wide, rise, "#5a6274", (0, 1, 0), 0.3, 0.04)
    # The tower stands in front.
    half, top = 1.05, 7.4
    y = -deep / 2 - 0.5
    sides = [Plane((-half, y - half, 0), (1, 0, 0)), Plane((half, y - half, 0), (0, 1, 0)), Plane((half, y + half, 0), (-1, 0, 0)), Plane((-half, y + half, 0), (0, -1, 0))]
    for i, plane in enumerate(sides):
        cover(m, plane, 0, half * 2, 0, top, STONE, masonry, shift=i * 1.1)
        for v in (3.0, 5.2, top):
            m.beam([plane.at(-0.1, v, 0.03), plane.at(half * 2 + 0.1, v, 0.03)], 0.22, 0.16, STONE, masonry, chamfer=0.03, pieces=4)
        arched(m, plane, half, 5.6, 0.8, 1.45, "#1c2030")
        for u in (0.02, half * 2 - 0.02):
            m.beam([plane.at(u, 0, 0.02), plane.at(u, 3, 0.02)], 0.34, 0.2, STONE, masonry, plane.out, pieces=6, chamfer=0.02)
    door(m, sides[0], half, 1.0, 2.0, "#5a3a26")
    arched(m, sides[0], half, 3.35, 0.7, 1.4, "#ffb347")
    apex = Vector((0, y, top + 3.7))
    for plane in sides:
        a, b = plane.at(-0.28, top + 0.05, 0.28), plane.at(half * 2 + 0.28, top + 0.05, 0.28)
        foot = (a + b) / 2
        lean = Plane(a, plane.across, apex - foot)
        long, whole = (apex - foot).length, (b - a).length
        count = 15
        for j in range(count):
            v0, v1 = j / count * long, (j + 1) / count * long + 0.04
            cut = lambda v: (whole / 2 * min(1, v / long), whole - whole / 2 * min(1, v / long))  # noqa: E731
            patch, tone, shift = dice.choice(shingles), shade("#4f586c", dice.uniform(0.85, 1.15)), dice.uniform(0, 0.4)
            rows = [[m.spot(lean.at(cut(v)[0] + (cut(v)[1] - cut(v)[0]) * i / 5, v, out), patch.at(shift + cut(v)[0] / 5.4 + i * 0.05, t), lean.out) for i in range(6)]
                    for v, out, t in ((v0, 0.0, 0.02), (v0, 0.05, 0.05), (v1, 0.0, 1))]  # fmt: skip
            m.grid(rows, tone, closed=False)
            verts = [vert for row in rows for vert in row]
            m.sheets.append((verts, lean.out, verts))
    m.beam([apex - Vector((0, 0, 0.2)), apex + Vector((0, 0, 0.95))], 0.07, 0.07, IRON, iron, (0, 1, 0))
    m.beam([apex + Vector((-0.3, 0, 0.6)), apex + Vector((0.3, 0, 0.6))], 0.07, 0.07, IRON, iron)
    finish(m, "chapel", sheet, 0.8, 1.2)


def windmill(sheet):
    """Eight sides with boards on a stone foot. Its sails turn on their own."""
    m = craft(21)
    dice.seed(21)
    count = 8
    point = lambda i, radius, z: Vector((radius * math.sin((i - 0.5) * math.pi / 4), -radius * math.cos((i - 0.5) * math.pi / 4), z))  # noqa: E731
    rings = [(2.35, 0), (2.2, 1.6), (1.4, 6.6)]
    for (r0, z0), (r1, z1), stone in ((rings[0], rings[1], True), (rings[1], rings[2], False)):
        for i in range(count):
            a, b, c, d = point(i, r0, z0), point(i + 1, r0, z0), point(i, r1, z1), point(i + 1, r1, z1)
            plane = Plane(a, b - a, (c + d) / 2 - (a + b) / 2)
            long, whole, less = ((c + d) / 2 - (a + b) / 2).length, (b - a).length, (d - c).length
            edge = lambda v, w=whole, n=less, h=long: ((w - n) / 2 * v / h, w - (w - n) / 2 * v / h)  # noqa: E731
            if stone:
                cover(m, plane, 0, whole, 0, long, STONE, masonry, edge=edge, shift=i * 0.6)
            else:
                rows = 18
                for j in range(rows):
                    v = (j + 0.5) / rows * long
                    first, last = edge(v)
                    bar(m, plane, (first - 0.02, v), (last + 0.02, v), long / rows + 0.02, 0.05, PALE, 0.0, pieces=2, wear=0.004)
                if i % 2 == 0:
                    window(m, plane, whole / 2, 2.7, 0.5, 0.7, lit=LIGHT if i == 0 else None)
            m.beam([a, c], 0.17, 0.12, STONE if stone else BEAM, masonry if stone else planks[i % 6], plane.out + plane.across * -0.4, pieces=5, chamfer=0.01)
            if stone:
                # A walk all around, with a rail.
                e, f = point(i, 3.0, 1.62), point(i + 1, 3.0, 1.62)
                floor = [m.spot(at, planks[i % 6].at(s, t), (0, 0, 1)) for at, s, t in ((point(i, 2.0, 1.62), 0, 1), (e, 0, 0), (f, 0.3, 0), (point(i + 1, 2.0, 1.62), 0.3, 1))]
                m.face(floor, OLD)
                m.sheets.append((floor, Vector((0, 0, 1)), floor))
                m.beam([e, f], 0.1, 0.12, OLD, planks[i % 6], pieces=2)
                m.beam([e + Vector((0, 0, 0.8)), f + Vector((0, 0, 0.8))], 0.07, 0.07, OLD, planks[i % 6], pieces=2)
                m.beam([e, e + Vector((0, 0, 0.84))], 0.08, 0.08, OLD, planks[i % 6], (1, 0, 0))
                m.beam([point(i, 2.25, 0.8), point(i, 2.95, 1.55)], 0.09, 0.09, BEAM, planks[i % 6])
    door(m, Plane(point(0, 2.32, 0) + Vector((0, -0.02, 0)), (1, 0, 0), (0, 0.09, 1)), (point(1, 2.32, 0) - point(0, 2.32, 0)).length / 2, 0.8, 1.42)
    m.turned((0, 0, 6.6), (0, 0, 8.3), [(0, 1.62), (0.04, 1.66), (0.3, 1.45), (0.62, 0.95), (0.85, 0.45), (1, 0.08)], "#5d4a42", shingles[0], 16)
    m.turned((0, -1.0, 6.95), (0, -2.3, 6.9), [(0, 0.2), (0.9, 0.16), (1, 0.1)], BEAM, planks[0], 10)
    finish(m, "windmill", sheet, 0.7, 1.0)

    m = craft(22)
    m.turned((0, 0.3, 0), (0, -0.25, 0), [(0, 0.17), (0.85, 0.17), (1, 0.08)], BEAM, planks[1], 10)
    for i in range(4):
        a = i * math.pi / 2 + 0.4
        way, side = Vector((math.sin(a), 0, math.cos(a))), Vector((math.cos(a), 0, -math.sin(a)))
        m.beam([way * 0.05, way * 4.3], 0.14, 0.12, BEAM, planks[i], (0, 1, 0), pieces=8, taper=[1, 0.6])
        for j in range(12):
            at = way * (0.95 + j * 0.29)
            m.beam([at + side * -0.06, at + side * 0.92], 0.04, 0.03, OLD, planks[j % 6], (0, 1, 0), chamfer=0.004)
        for out in (0.45, 0.9):
            m.beam([way * 0.9 + side * out, way * 4.2 + side * out], 0.04, 0.035, OLD, planks[i], (0, 1, 0), chamfer=0.004, pieces=4)
        # The cloth is old. Some of it is gone.
        rows = [[way * (1.0 + 3.1 * v) + side * (0.02 + 0.86 * u * (1 - (0.35 * v if i == 1 else 0))) + Vector((0, -0.05 - 0.05 * math.sin(u * math.pi) * math.sin(v * math.pi), 0)) for u in np.linspace(0, 1, 5)]
                for v in np.linspace(0, 0.55 if i == 2 else 1, 9)]  # fmt: skip
        m.cloth(rows, "#b9ad95", plaster, lambda p: Vector((p[0], 5, p[2])), "#a0947c", 0.012)
    m.age(0.6, 0.3, MUD, 0.01, 0)
    m.build("windmill_sails", sheet)


# ---- What stands around ----


def barrel(m, x=0.0, y=0.0, z=0.0, size=1.0, color=FRESH):
    bulge = [(0, 0.3), (0.02, 0.31), (0.2, 0.355), (0.5, 0.38), (0.8, 0.355), (0.98, 0.31), (1, 0.3), (1.0, 0.27), (0.95, 0.26)]
    foot = Vector((x, y, z))
    m.turned(foot, foot + Vector((0, 0, 0.92 * size)), [(t, r * size) for t, r in bulge], color, planks[2], 16)
    for t, r in ((0.08, 0.334), (0.28, 0.369), (0.72, 0.369), (0.92, 0.334)):
        at = foot + Vector((0, 0, 0.92 * size * t))
        m.turned(at - Vector((0, 0, 0.028)), at + Vector((0, 0, 0.028)), [(0, (r + 0.004) * size), (0.02, (r + 0.012) * size), (0.98, (r + 0.012) * size), (1, (r + 0.004) * size)], IRON, iron, 16, (False, False))


def wheel(m, x, y, z, radius=0.5):
    for i in range(12):
        a, b = i / 12 * 2 * math.pi, (i + 1) / 12 * 2 * math.pi
        rim = lambda t, r: Vector((x + r * math.cos(t), y, z + r * math.sin(t)))  # noqa: E731
        m.beam([rim(a, radius - 0.04), rim(b, radius - 0.04)], 0.08, 0.08, OLD, planks[i % 6], (0, 1, 0), chamfer=0.008)
        m.beam([rim(a, radius + 0.005), rim(b, radius + 0.005)], 0.012, 0.085, IRON, iron, (0, 1, 0), chamfer=0.002)
        if i % 2:
            m.beam([rim(a, 0.06), rim(a, radius - 0.07)], 0.05, 0.05, OLD, planks[i % 6], (0, 1, 0), chamfer=0.008)
    m.turned((x, y - 0.12, z), (x, y + 0.12, z), [(0, 0.05), (0.05, 0.075), (0.4, 0.1), (0.6, 0.1), (0.95, 0.075), (1, 0.05)], BEAM, planks[0], 10)


def straw(m, middle, size, count, rng):
    """A heap with loose stalks."""
    x, y, z = size
    rows = []
    for j in range(7):
        t = j / 6
        rows.append([
            m.spot(Vector(middle) + Vector((x * math.cos(a) * math.cos(t * 1.5), y * math.sin(a) * math.cos(t * 1.5), z * math.sin(t * 1.5))) * rng.uniform(0.88, 1.1), PLAIN)
            for a in (i / 14 * 2 * math.pi for i in range(14))
        ])  # fmt: skip
    tones = ["#b89a4a", "#a88a40", "#c9ad5c"]
    m.grid(rows, lambda j, i: tones[(i * 7 + j * 3) % 3], caps=(True, True))
    for _ in range(count):
        a, t = rng.uniform(0, 2 * math.pi), rng.uniform(0, 1.4)
        way = Vector((math.cos(a) * math.cos(t), math.sin(a) * math.cos(t), math.sin(t)))
        at = Vector(middle) + Vector((way.x * x, way.y * y, way.z * z))
        lean = (way + Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-0.9, 0.4)))).normalized()
        m.rope([at - lean * 0.1, at + lean * rng.uniform(0.1, 0.25)], 0.008, rng.choice(tones), 3)


def things(sheet):
    rng = random.Random(5)
    dice.seed(5)
    m = craft(31)
    barrel(m)
    finish(m, "barrel", sheet, 0.3, 0.5)

    m = craft(32)
    for x, z, size, turn in ((0, 0, 0.78, 0.1), (0.86, 0, 0.62, -0.3), (0.15, 0.78, 0.55, 0.5)):
        across = Vector((math.cos(turn), math.sin(turn), 0))
        away = Vector((-across.y, across.x, 0))
        for i, (normal, along) in enumerate(((-away, across), (away, -across), (across, away), (-across, -away))):
            corner = Vector((x, 0, z)) + normal * size / 2 - along * size / 2
            plane = Plane(corner, along)
            for j in range(4):
                bar(m, plane, (0, (j + 0.5) * size / 4), (size, (j + 0.5) * size / 4), size / 4 - 0.01, 0.03, PALE, 0, pieces=1)
            for u in (0.05, size - 0.05):
                bar(m, plane, (u, 0), (u, size), 0.09, 0.03, FRESH, 0.03, pieces=1)
        top = Plane(Vector((x, 0, z + size)) - across * size / 2 - away * size / 2, across, away)
        boards(m, top, 0, size, 0, size, 4, PALE, 0.0, 0.03)
    finish(m, "crates", sheet, 0.4, 0.5)

    m = craft(33)
    for row in range(5):
        for i in range(9 - row):
            x, z = (i - (8 - row) / 2) * 0.2 + rng.uniform(-0.015, 0.015), 0.1 + row * 0.172
            y = rng.uniform(-0.05, 0.05)
            m.turned((x, -0.42 + y, z), (x, 0.42 + y, z), [(0, 0.075), (0.01, 0.1), (0.99, 0.095), (1, 0.07)], shade("#7d6450", rng.uniform(0.75, 1.1)), planks[i % 6], 7,
                     shades=["#c9a878", "#7d6450", "#6d5644"])  # fmt: skip
    finish(m, "woodpile", sheet, 0.3, 0.4)

    m = craft(34)
    for i in range(6):
        m.beam([(-1, -0.46 + i * 0.184, 0.78), (1, -0.46 + i * 0.184, 0.78)], 0.178, 0.05, OLD, planks[i], pieces=4, wear=0.006)
    for y in (-0.56, 0.56):
        for z in (0.88, 1.08):
            m.beam([(-1.02, y, z), (1.02, y * 1.06, z)], 0.17, 0.035, FRESH, planks[int(z * 9) % 6], (0, 1, 0), pieces=4, wear=0.006)
        for x in (-0.9, 0, 0.9):
            m.beam([(x, y * 1.05, 0.72), (x, y * 1.1, 1.24)], 0.07, 0.05, BEAM, planks[3], (0, 1, 0))
        wheel(m, 0.1, y * 1.36, 0.54, 0.54)
        m.beam([(-0.9, y * 0.8, 0.72), (-2.4, y * 0.62, 0.3)], 0.08, 0.08, OLD, planks[4], pieces=4)
    m.turned((0.1, -0.86, 0.54), (0.1, 0.86, 0.54), [(0, 0.05), (1, 0.05)], BEAM, planks[1], 8)
    straw(m, (0, 0, 0.84), (0.98, 0.52, 0.62), 130, rng)
    finish(m, "cart", sheet, 0.4, 0.6)

    m = craft(35)
    for i in range(9):
        a = i / 9 * 2 * math.pi
        b = (i + 1) / 9 * 2 * math.pi
        for z, turn in ((0.14, 0), (0.42, 0.35), (0.7, 0)):
            m.beam([(0.72 * math.cos(a + turn), 0.72 * math.sin(a + turn), z), (0.72 * math.cos(b + turn), 0.72 * math.sin(b + turn), z)], 0.24, 0.27, shade(STONE, rng.uniform(0.75, 1.05)), masonry,
                   chamfer=0.035)  # fmt: skip
    for x in (-0.78, 0.78):
        m.beam([(x, 0, 0), (x, 0, 2.05)], 0.13, 0.13, OLD, planks[1], (0, 1, 0), pieces=5)
    m.turned((-0.8, 0, 1.5), (0.95, 0, 1.5), [(0, 0.05), (0.1, 0.05), (0.12, 0.09), (0.85, 0.09), (0.87, 0.04), (1, 0.04)], FRESH, planks[2], 10)
    m.rope([(0, -0.09, 1.5), (0, -0.1, 0.9)], 0.014, "#b59d74")
    m.turned((0, -0.1, 0.62), (0, -0.1, 0.88), [(0, 0.1), (0.5, 0.125), (1, 0.14), (1, 0.12), (0.8, 0.11)], FRESH, planks[3], 10)
    roof(m, (0, 0, 1.95), 1.6, 1.35, 0.62, "#6d5a48", (1, 0, 0), 0.2, 0.02)
    finish(m, "well", sheet, 0.5, 0.6)

    for name, broken in (("fence", False), ("fence_broken", True)):
        m = craft(36 + broken)
        for x in (-1.05, 0):
            lean = rng.uniform(-0.06, 0.06)
            m.beam([(x, 0, -0.1), (x + lean, 0.03, 1.08)], 0.12, 0.12, OLD, planks[rng.randrange(6)], (0, 1, 0), pieces=4, wear=0.01)
        for z in (0.42, 0.82):
            end = 0.25 if broken and z > 0.5 else 1.05
            m.beam([(-1.05, -0.08, z + rng.uniform(-0.04, 0.04)), (end, -0.08, z + (-0.32 if end < 1 else rng.uniform(-0.04, 0.04)))], 0.13, 0.045, shade(OLD, rng.uniform(0.85, 1.1)),
                   planks[rng.randrange(6)], (0, 1, 0), pieces=5, wear=0.008)  # fmt: skip
        finish(m, name, sheet, 0.3, 0.6)

    # Stones for the dead, all of them a bit crooked.
    m = craft(41)
    lean = Plane((-0.36, 0.05, -0.05), (1, 0, 0.05), (0.02, 0.07, 1))
    outline = [(0, 0), (0.72, 0), (0.72, 0.72), (0.64, 0.9), (0.5, 1.0), (0.36, 1.04), (0.22, 1.0), (0.08, 0.9), (0, 0.72)]
    slab(m, lean, outline, 0.16)
    for v, half in ((0.72, 0.18), (0.6, 0.24), (0.48, 0.2)):
        m.beam([lean.at(0.36 - half, v, 0.081), lean.at(0.36 + half, v, 0.081)], 0.035, 0.006, "#4f4d55", iron, lean.out, chamfer=0.001)
    mound(m, rng)
    finish(m, "grave", sheet, 0.4, 0.5)
    m = craft(42)
    lean = Plane((0, 0.05, -0.05), (1, 0, -0.07), (0.07, 0.05, 1))
    for path, wide in ((((0, 0), (0, 1.3)), 0.18), (((-0.36, 0.86), (0.36, 0.86)), 0.17)):
        m.beam([lean.at(*path[0]), lean.at(*path[1])], wide, 0.15, GRAVEL, masonry, lean.out, chamfer=0.025, pieces=5, wear=0.01)
    ring = [lean.at(0.25 * math.cos(a), 0.86 + 0.25 * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 17)]
    m.rope(ring, 0.045, GRAVEL, 5)
    mound(m, rng)
    finish(m, "cross", sheet, 0.4, 0.5)

    # A lantern on an arm. The game puts light where it is: see `lampPositions`.
    m = craft(43)
    m.turned((0, 0, 0), (0, 0, 3.3), [(0, 0.16), (0.03, 0.16), (0.05, 0.09), (0.5, 0.065), (0.97, 0.055), (0.98, 0.08), (1, 0.03)], IRON, iron, 8)
    m.rope([(0, 0, 3.15), (0, -0.2, 3.3), (0, -0.42, 3.28), (0, -0.5, 3.15)], 0.022, IRON)
    m.rope([(0, 0, 2.8), (0, -0.16, 2.95), (0, -0.24, 3.28)], 0.016, IRON)
    m.turned((0, -0.5, 3.0), (0, -0.5, 3.16), [(0, 0.2), (0.2, 0.17), (0.7, 0.06), (1, 0.02)], IRON, iron, 6)
    m.turned((0, -0.5, 2.6), (0, -0.5, 2.65), [(0, 0.06), (0.3, 0.13), (1, 0.13)], IRON, iron, 6)
    m.use("Window")
    known = len(m.mesh.verts)
    m.turned((0, -0.5, 2.65), (0, -0.5, 3.0), [(0, 0.1), (1, 0.145)], "#ffd48a", white, 6)
    m.mesh.verts.ensure_lookup_table()
    m.exempt.update(m.mesh.verts[i] for i in range(known, len(m.mesh.verts)))
    m.use("Village")
    for i in range(6):
        a = i / 6 * 2 * math.pi
        m.rope([(0.108 * math.cos(a), -0.5 + 0.108 * math.sin(a), 2.65), (0.152 * math.cos(a), -0.5 + 0.152 * math.sin(a), 3.0)], 0.01, IRON)
    finish(m, "lamp", sheet, 0.3, 0.5)


def slab(m, plane, outline, thick):
    front, back = ([m.spot(plane.at(u, v, out), masonry.at(0.1 + u / 5.4, 0.3 + v / 2.2)) for u, v in outline] for out in (thick / 2, -thick / 2))
    m.face(front, GRAVEL, False)
    m.face(back[::-1], GRAVEL, False)
    m.grid([front, back], GRAVEL, smooth=False)


def mound(m, rng):
    rows = []
    for j in range(5):
        t = j / 4 * 1.45
        rows.append([m.spot(Vector((0.44 * math.cos(a) * math.cos(t), -0.85 + 0.85 * math.sin(a) * math.cos(t), -0.03 + 0.2 * math.sin(t) * rng.uniform(0.8, 1.2))), PLAIN) for a in (i / 12 * 2 * math.pi for i in range(12))])
    m.grid(rows, lambda j, i: ("#4a3f30", "#54483a", "#403628")[(i + j) % 3], caps=(False, True))


# ---- Weapons ----


def weapons(sheet):
    """The grip is at the origin; the business end points up."""
    m = craft(51)
    m.turned((0, 0, -0.5), (0, 0, 0.98), [(0, 0.022), (0.02, 0.029), (0.5, 0.026), (0.95, 0.03), (1, 0.026)], FRESH, planks[1], 8)
    m.turned((0, 0, 0.88), (0, 0, 1.03), [(0, 0.034), (0.8, 0.036), (1, 0.02)], IRON, iron, 8)
    for x in (-0.15, -0.05, 0.05, 0.15):
        path = [(0, 0, 0.98), (x * 0.6, 0, 1.02), (x, 0.01, 1.09), (x, 0.03, 1.25), (x * 0.95, 0.0, 1.43)]
        m.tube(path, [0.014, 0.014, 0.013, 0.01, 0.002], "#9aa0a8", {}, 6)
    m.age(0.5, 0.15, MUD, 0.01, 0)
    m.build("pitchfork", sheet)

    m = craft(52)
    m.turned((0, 0, -0.14), (0, 0, 0.74), [(0, 0.03), (0.02, 0.042), (0.06, 0.036), (0.35, 0.044), (0.62, 0.075), (0.85, 0.1), (0.96, 0.088), (1, 0.05)], OLD, planks[3], 10)
    for z in (-0.06, -0.02, 0.02, 0.06):
        m.turned((0, 0, z - 0.016), (0, 0, z + 0.016), [(0, 0.04), (0.5, 0.05), (1, 0.04)], "#6b4a34", white, 8, (False, False))
    for i in range(11):
        a, z = i * 2.4, 0.42 + 0.026 * i
        way = Vector((math.cos(a), math.sin(a), 0.1))
        m.turned(Vector((0, 0, z)) + way * 0.05, Vector((0, 0, z)) + way * 0.155, [(0, 0.012), (0.55, 0.011), (1, 0.003)], "#8e939b", iron, 5)
    m.age(0.5, 0.12, MUD, 0.01, 0)
    m.build("club", sheet)

    m = craft(53)
    m.turned((0, 0, -0.2), (0, 0, 0.62), [(0, 0.024), (0.03, 0.032), (0.7, 0.034), (1, 0.042)], FRESH, planks[4], 8)
    for i in range(6):
        z = 0.52 + i * 0.036
        m.turned((0, 0, z - 0.024), (0, 0, z + 0.024), [(0, 0.05), (0.5, 0.074 + 0.006 * math.sin(i * 2)), (1, 0.05)], shade("#4a3a2c", 0.8 + 0.1 * (i % 3)), planks[i % 6], 9, (i == 0, i == 5))
    known = len(m.mesh.verts)
    m.use("Window")
    m.ball((0, 0, 0.78), (0.066, 0.066, 0.1), "#ffb347", {}, 8, 5)
    m.mesh.verts.ensure_lookup_table()
    m.exempt.update(m.mesh.verts[i] for i in range(known, len(m.mesh.verts)))
    m.age(0.5, 0.12, MUD, 0.01, 0)
    m.build("torch", sheet)


reset()
SHEET = picture()
CREAM, OCHRE, ROSE, CHALK = "#d8c7a2", "#c9a56a", "#c29a86", "#cfcabd"
house("house_a", SHEET, 4.9, 3.6, [["window", "door", "brace", "flowers"]], [["brace", "window", "brace"]], CREAM, "#8a4a38", "#3f5f4a", 1)
house("house_b", SHEET, 4.6, 4.4, [["window", "door", "window"], ["brace", "flowers", "brace"]], [["cross", "window", "cross"], ["window", "brace", "window"]], CHALK, "#5a5f70", "#7a3a34", 2, facing=True)
house("house_c", SHEET, 4.2, 3.4, [["door", "window", "cross"]], [["cross", "window"]], OCHRE, "#6d5a48", None, 3, rise=2.7)
house("house_d", SHEET, 6.0, 3.8, [["brace", "window", "door", "window", "brace"], ["flowers", "cross", "window", "cross", "flowers"]], [["brace", "window", "brace"], ["cross", "window", "cross"]], ROSE, "#7a4236", "#3d5470", 4)
chapel(SHEET)
windmill(SHEET)
things(SHEET)
weapons(SHEET)
nature.oak()
nature.bush()
nature.conifer("fir", 12, 2.3, 15, "#173524", "#4c8053", bare=0.1, seed=4)
nature.deadtree()
nature.grass()
nature.flowers()
nature.rock("stone", "#4b4a49", "#adaba6", [((0, 0, 0.25), (0.8, 0.62, 0.52))], 3)
path = os.path.join(OUT, "village.glb")
export(path)
shrink(path)
