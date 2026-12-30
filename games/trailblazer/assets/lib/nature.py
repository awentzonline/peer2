"""Plants, rocks and mountains: what nature makes has no straight edges.

A `Shape` collects triangles, whose light and dark is painted into the colours of their points: inside a
crown and near the ground it is darker. Foliage has the normals of the whole crown, so that it is lit as one.
"""
import math

import bmesh
import bpy
import numpy as np
from mathutils import Vector, noise
from modeling import material, srgb

UP = np.array((0.0, 0.0, 1.0))


def rgb(color):
    return np.array(srgb(color)[:3]) if isinstance(color, str) else np.asarray(color, float)


def mix(a, b, t):
    return rgb(a) + (rgb(b) - rgb(a)) * min(1, max(0, t))


def unit(v):
    return v / max(np.linalg.norm(v), 1e-9)


def bumps(at, size, seed=0):
    """Smooth noise from about -1 to 1, with bumps of this size."""
    return noise.noise(Vector(np.asarray(at, float) / size) + Vector((seed * 7.3, seed * 3.1, seed * 5.7)))


class Shape:
    def __init__(self, name, seed=1):
        self.name = name
        self.rng = np.random.default_rng(seed)
        self.corners, self.normals, self.colors = [], [], []

    def triangle(self, points, normals, colors):
        self.corners += points
        self.normals += normals
        self.colors += colors

    def surface(self, points, faces, color, crease=40, shade=None):
        """Triangles or quads that share points. Edges sharper than `crease` degrees stay sharp. `color` is
        one, or a function of a point and its normal; `shade` gives the normals instead, from a point."""
        points = np.asarray(points, float)
        faces = [(f[0], f[i], f[i + 1]) for f in faces for i in range(1, len(f) - 1)]
        flat = [np.cross(points[b] - points[a], points[c] - points[a]) for a, b, c in faces]
        around = {}
        for face, normal in zip(faces, flat):
            for i in face:
                around.setdefault(i, []).append(normal)
        limit = math.cos(math.radians(crease))
        for face, normal in zip(faces, flat):
            if np.linalg.norm(normal) < 1e-9:
                continue
            own = unit(normal)
            smooth = [unit(sum(n for n in around[i] if unit(n) @ own >= limit)) for i in face]
            normals = [shade(points[i]) for i in face] if shade else smooth
            colors = [rgb(color(points[i], n) if callable(color) else color) for i, n in zip(face, smooth)]
            self.triangle([points[i] for i in face], normals, colors)

    def limb(self, path, radii, color, sides=6):
        """Wood along a path, closed at its end only: the other one is in the ground or in another limb."""
        path = [np.asarray(p, float) for p in path]
        points, faces = [], []
        for i, (at, radius) in enumerate(zip(path, radii)):
            way = unit(path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)])
            side = unit(np.cross(way, (0.3, 1, 0.1) if abs(way[2]) > 0.8 else UP))
            other = np.cross(way, side)
            for j in range(sides):
                a = 2 * math.pi * j / sides
                points.append(at + (side * math.cos(a) + other * math.sin(a)) * radius)
                if i:
                    k = (j + 1) % sides
                    faces.append(((i - 1) * sides + j, (i - 1) * sides + k, i * sides + k, i * sides + j))
        last = len(points) - sides
        faces += [(last, last + j, last + j + 1) for j in range(1, sides - 1)]
        self.surface(points, faces, color, crease=80)

    def lump(self, middle, size, color, detail=2, rough=0.18, cuts=0, crease=80, shade=None):
        """A ball with bumps. `cuts` flattens it from so many sides, as rocks break. Returns its triangles."""
        ball = bmesh.new()
        bmesh.ops.create_icosphere(ball, subdivisions=detail, radius=1)
        points = [np.array(v.co) for v in ball.verts]
        faces = [[v.index for v in f.verts] for f in ball.faces]
        ball.free()
        seed = self.rng.uniform(0, 50)
        points = [p * (1 + rough * 1.6 * bumps(p, 0.8, seed)) for p in points]
        for _ in range(cuts):
            way = unit(self.rng.normal(size=3) * (1, 1, 0.8))
            limit = self.rng.uniform(0.62, 0.86)
            points = [p - way * max(0, p @ way - limit) for p in points]
        points = [np.asarray(middle) + p * size for p in points]
        self.surface(points, faces, color, crease, shade)
        return [[points[i] for i in face] for face in faces]

    def leaves(self, faces, count, length, color, shade):
        """Leaves all over the triangles of a lump, which make its outline ragged."""
        areas = np.array([np.linalg.norm(np.cross(b - a, c - a)) for a, b, c in faces])
        for index in self.rng.choice(len(faces), count, p=areas / areas.sum()):
            a, b, c = faces[index]
            u, v = sorted(self.rng.random(2))
            at = a * u + b * (v - u) + c * (1 - v)
            way = unit(np.cross(b - a, c - a))
            along = unit(unit(np.cross(way, self.rng.normal(size=3))) + way * self.rng.uniform(0.15, 0.8))
            at = at + way * 0.02
            side = unit(np.cross(way, along))
            reach = length * self.rng.uniform(0.7, 1.3)
            points = [at - side * reach * 0.55, at + side * reach * 0.55, at + along * reach]
            tone = self.rng.uniform(0.75, 1.45)
            self.triangle(points, [shade(p) for p in points], [rgb(color(p, way)) * tone for p in points])

    def build(self):
        count = len(self.corners)
        # Points in the same place are only stored once, and their colours and normals where these agree.
        known = {}
        order = [known.setdefault(tuple(np.round(p, 5)), len(known)) for p in self.corners]
        data = bpy.data.meshes.new(self.name)
        data.from_pydata(list(known), [], [order[i : i + 3] for i in range(0, count, 3)])
        paint = data.color_attributes.new("Color", "FLOAT_COLOR", "CORNER")
        colors = np.ones((count, 4), np.float32)
        colors[:, :3] = np.clip(self.colors, 0, 1)
        paint.data.foreach_set("color", colors.ravel())
        data.polygons.foreach_set("use_smooth", [True] * (count // 3))
        data.normals_split_custom_set([tuple(unit(n)) for n in self.normals])
        data.materials.append(material("Painted"))
        obj = bpy.data.objects.new(self.name, data)
        bpy.context.collection.objects.link(obj)
        return obj


# ---- Plants ----


def crown(shape, lumps, dark, light, leaves, length, core=2):
    """Lumps of foliage as (middle, size), lit as one and dark where they are deep inside or below."""
    middles = np.array([m for m, _ in lumps], float)
    centre = middles.mean(axis=0)
    low = min(m[2] - s[2] for m, s in lumps)
    high = max(m[2] + s[2] for m, s in lumps)
    far = max(np.linalg.norm(np.array(m) - centre) + max(s) for m, s in lumps)
    centre = centre - UP * (high - low) * 0.15

    def color(at, way):
        height = (at[2] - low) / (high - low)
        out = np.linalg.norm(at - centre) / far
        return mix(dark, light, 0.62 * height + 0.45 * out - 0.12 + 0.16 * way[2] + 0.12 * bumps(at, 0.5))

    for middle, size in lumps:
        shade = lambda p, m=np.array(middle): unit(unit(p - centre) + unit(p - m) * 0.7 + UP * 0.25)  # noqa: E731
        shape.leaves(shape.lump(middle, size, color, core, 0.34, shade=shade), leaves, length, color, shade)


def bark(dark, light, low=0.0, high=2.0):
    return lambda at, way: mix(dark, light, 0.35 + 0.5 * (at[2] - low) / (high - low) + 0.4 * bumps(at * (1, 1, 0.3), 0.12))


def oak():
    tree = Shape("oak", 3)
    wood = bark("#3a2c20", "#75604a")
    tree.limb([(0, 0, -0.3), (0, 0, 0.15), (0.05, 0.02, 0.7), (0.02, 0.1, 1.6), (0.1, 0.05, 2.7)], [0.42, 0.3, 0.21, 0.18, 0.13], wood, 8)
    for a, reach, rise in ((0.3, 1.3, 3.0), (1.7, 1.2, 3.2), (2.9, 1.4, 2.9), (4.2, 1.2, 3.1), (5.3, 1.3, 3.3)):
        x, y = math.cos(a), math.sin(a)
        tree.limb([(0.04, 0.08, 1.5), (x * reach * 0.45, y * reach * 0.45, 2.15), (x * reach, y * reach, rise)], [0.11, 0.08, 0.04], wood, 5)
    lumps = [((0.1, 0, 4.7), (1.35, 1.3, 1.0))]
    for i, (reach, z, size) in enumerate(((1.45, 3.35, 1.1), (1.35, 3.75, 1.15), (1.6, 3.3, 1.0), (1.3, 3.7, 1.15), (1.5, 3.45, 1.05))):
        a = 0.3 + i * 1.26
        lumps.append(((reach * math.cos(a), reach * math.sin(a), z), (size * 1.1, size * 1.05, size * 0.78)))
    crown(tree, lumps, "#2c4218", "#93ab50", 210, 0.24)
    tree.build()


def bush():
    shape = Shape("bush", 5)
    lumps = [((0, 0, 0.42), (0.62, 0.56, 0.5)), ((0.5, 0.2, 0.3), (0.42, 0.45, 0.36)), ((-0.4, 0.32, 0.28), (0.45, 0.4, 0.34))]
    crown(shape, lumps, "#2f4419", "#8aa24c", 75, 0.13)
    shape.build()


def conifer(name, height, radius, tiers, dark, light, snow=0.0, bare=0.12, seed=1):
    """Whorls of drooping branches; `snow` is how much of each lies under it."""
    tree = Shape(name, seed)
    rng = tree.rng
    tree.limb([(0, 0, -0.3), (0, 0, 0.3), (0, 0, height * 0.6), (0, 0, height * 0.94)], [height * 0.032, height * 0.02, height * 0.012, 0.01],
              bark("#33261c", "#6b5341", 0, height * 0.4), 6)  # fmt: skip
    for k in range(tiers):
        t = k / (tiers - 1)
        z = height * (bare + (1 - bare) * t**0.92) - height * 0.02
        reach = radius * ((1 - t) ** 0.8 * 0.95 + 0.06) * (0.8 if k == 0 else 1)
        count = 9 if t < 0.55 else 7 if t < 0.85 else 5
        turn = rng.uniform(0, 6.3)
        top = np.array((0, 0, z + reach * 0.42 + height * 0.035))
        ring = []
        for i in range(count * 2):
            a = turn + math.pi * i / count + rng.uniform(-0.08, 0.08)
            tip = i % 2 == 0
            r = reach * (rng.uniform(0.82, 1.12) if tip else rng.uniform(0.48, 0.62))
            fall = r * (0.42 if tip else 0.3) + rng.uniform(-0.04, 0.04) * reach
            ring.append((np.array((r * math.cos(a), r * math.sin(a), z - fall)), tip))
        lit = 0.25 + 0.5 * t
        for i, (at, tip) in enumerate(ring):
            after, other = ring[(i + 1) % len(ring)]
            colors = [mix(dark, light, lit * 0.35)]
            normals = [UP]
            for p, is_tip in ((at, tip), (after, other)):
                color = mix(dark, light, lit + (0.38 if is_tip else -0.1))
                white = snow * rng.uniform(0.55, 1.1) * (1 if is_tip else 0.75)
                colors.append(mix(color, "#eef3f7", white))
                normals.append(unit(np.array((p[0], p[1], 0)) / reach + UP * 0.55))
            if snow:
                colors[0] = mix(colors[0], "#eef3f7", snow)
            tree.triangle([top, at, after], normals, colors)
    tree.build()


def deadtree():
    tree = Shape("deadtree", 11)
    wood = bark("#5d5045", "#b3a594")

    def grow(at, way, length, radius, depth):
        path, radii = [np.array(at, float)], [radius]
        for i in range(3):
            way = unit(way + tree.rng.normal(size=3) * 0.2 + UP * 0.06)
            path.append(path[-1] + way * length / 3)
            radii.append(radius * (1 - 0.27 * (i + 1)))
        tree.limb(path, radii, wood, (3, 4, 7)[depth])
        if not depth:
            return
        turn = tree.rng.uniform(0, 6.3)
        for i in range((0, 3, 5)[depth]):
            a = turn + i * 2.4
            start = path[1 + i % 3] if depth == 2 else path[1 + i % 2]
            aside = unit(np.cross(way, (math.cos(a), math.sin(a), 0.1)))
            grow(start, unit(aside + way * 0.75), length * tree.rng.uniform(0.38, 0.55), radii[1 + i % 3] * 0.6, depth - 1)

    grow((0, 0, -0.2), UP, 3.1, 0.2, 2)
    tree.build()


def sage():
    shape = Shape("sage", 7)
    shade = lambda p: unit(np.array((p[0], p[1], 0.3 + p[2])))  # noqa: E731
    color = lambda p, _way: mix("#4d5440", "#b3bd9b", p[2] / 0.55 + 0.25 * bumps(p, 0.2))  # noqa: E731
    shape.lump((0, 0, 0.14), (0.36, 0.34, 0.24), color, 2, 0.25, shade=shade)
    for _ in range(95):
        a, out = shape.rng.uniform(0, 6.3), shape.rng.uniform(0.05, 1) ** 0.6
        way = unit(np.array((math.cos(a) * out, math.sin(a) * out, shape.rng.uniform(0.5, 1.1))))
        start = way * (0.36, 0.36, 0.25)
        side = unit(np.cross(way, shape.rng.normal(size=3))) * 0.045
        points = [start - side, start + side, start + way * shape.rng.uniform(0.16, 0.34)]
        shape.triangle(points, [shade(p) for p in points], [color(p, way) for p in points])
    shape.build()


def cactus():
    shape = Shape("cactus", 2)

    def column(path, radius, ribs):
        """Ribs, with a round end."""
        path = [np.array(p, float) for p in path]
        way = unit(path[-1] - path[-2])
        ends = [(path[-1] + way * radius * h, r) for h, r in ((0.45, 0.88), (0.8, 0.55), (0.95, 0.12))]
        rows = [(p, 1) for p in path] + ends
        points, faces = [], []
        sides = ribs * 2
        colors = []
        for i, (at, share) in enumerate(rows):
            way = unit(rows[min(i + 1, len(rows) - 1)][0] - rows[max(i - 1, 0)][0])
            side = unit(np.cross(way, (0, 1, 0)))
            other = np.cross(way, side)
            for j in range(sides):
                a = 2 * math.pi * j / sides
                r = radius * share * (1 if j % 2 else 0.78)
                points.append(at + (side * math.cos(a) + other * math.sin(a)) * r)
                colors.append(mix("#33502f", "#8fab68", (0.72 if j % 2 else 0.1) + 0.1 * points[-1][2] / 2))
                if i:
                    k = (j + 1) % sides
                    faces.append(((i - 1) * sides + j, (i - 1) * sides + k, i * sides + k, i * sides + j))
        known = {tuple(p): c for p, c in zip(points, colors)}
        shape.surface(points, faces, lambda p, _way: known[tuple(p)], crease=75)

    column([(0, 0, -0.2), (0, 0, 0.5), (0.02, 0, 1.4), (0.02, 0, 2.3)], 0.2, 9)
    for x, z, high in ((1, 0.95, 0.85), (-1, 0.7, 0.65)):
        column([(0, 0, z), (x * 0.3, 0, z + 0.02), (x * 0.45, 0, z + 0.12), (x * 0.5, 0, z + 0.3), (x * 0.5, 0, z + high)], 0.12, 6)
    shape.build()


def grass():
    """One tuft. The game colours it like the ground below, so it is almost white, and darker at the roots."""
    shape = Shape("grass", 4)
    rng = shape.rng
    for i in range(7):
        a, r = i * 2.4, 0.03 + 0.024 * i
        at = np.array((r * math.cos(a), r * math.sin(a), -0.03))
        lean = np.array((math.cos(a), math.sin(a), 0)) * rng.uniform(0.05, 0.2)
        high = rng.uniform(0.2, 0.4)
        turn = a + rng.uniform(-1, 1)
        side = np.array((math.cos(turn), math.sin(turn), 0)) * 0.017
        middle = at + UP * high * 0.55 + lean * 0.4
        points = [at - side, at + side, middle + side * 0.8, middle - side * 0.8, at + UP * high + lean]
        tones = [0.42, 0.42, 0.75, 0.75, 1.0]
        for face in ((0, 1, 2), (0, 2, 3), (3, 2, 4)):
            shape.triangle([points[j] for j in face], [UP] * 3, [np.full(3, tones[j]) for j in face])
    shape.build()


def flowers():
    shape = Shape("flowers", 9)
    rng = shape.rng
    for i in range(9):
        a, r = i * 2.4, 0.09 * math.sqrt(i) + 0.03
        foot = np.array((r * math.cos(a), r * math.sin(a), 0))
        head = foot * 1.25 + UP * rng.uniform(0.2, 0.42)
        side = np.array((0.008, 0.004, 0))
        shape.triangle([foot - side, foot + side, head], [UP] * 3, [rgb("#7f9a48")] * 3)
        color, size = ("#f0c93c", "#f3efe2", "#a77bd0")[i % 3], rng.uniform(0.03, 0.045)
        tilt = rng.uniform(-0.8, 0.8, 2)  # so that some look at whoever comes by
        rim = [head + np.array((x, y, x * tilt[0] + y * tilt[1] + 0.01)) for x, y in ((math.cos(b) * size, math.sin(b) * size) for b in np.arange(5) * 2 * math.pi / 5)]
        for j in range(5):
            shape.triangle([head - UP * 0.012, rim[j], rim[(j + 1) % 5]], [UP] * 3, [mix(color, "#6b4a18", 0.6), rgb(color), rgb(color)])
    shape.build()


# ---- Stone ----


def rock(name, dark, light, lumps, seed):
    """Boulders with broken faces: paler on top, and dark and dusty where they touch the ground."""
    shape = Shape(name, seed)

    def color(at, way):
        return mix(dark, light, 0.3 + 0.3 * way[2] + 0.35 * min(1, max(0, at[2]) / 0.5) + 0.35 * bumps(at * (1, 1, 2.2), 0.4))

    for middle, size in lumps:
        shape.lump(middle, size, color, 2, 0.16, cuts=9, crease=28)
    shape.build()


def revolve(shape, rows, sides, color, crease):
    """A surface through rings: `rows` has a function from an angle to a point for each."""
    points = [row(2 * math.pi * j / sides) for row in rows for j in range(sides)]
    faces = [
        (i * sides + j, i * sides + (j + 1) % sides, (i + 1) * sides + (j + 1) % sides, (i + 1) * sides + j)
        for i in range(len(rows) - 1)
        for j in range(sides)
    ]
    last = len(points) - sides
    faces += [(last, last + j, last + j + 1) for j in range(1, sides - 1)]
    shape.surface(points, faces, color, crease)


def layered(name, profile, bands, sides, flutes, seed, oval=0.12):
    """Sandstone in layers: `profile` has (radius, height, how much of a cliff it is)."""
    shape = Shape(name, seed)
    profile = [tuple(a + (b - a) * t for a, b in zip(low, high)) for low, high in zip(profile, profile[1:]) for t in (0, 0.5)] + [profile[-1]]

    def ring(radius, height, cliff):
        def at(a):
            way = np.array((math.cos(a), math.sin(a), 0))
            wide = 1 + oval * bumps(way, 0.9, seed) + cliff * flutes * bumps(way + UP * height * 0.004, 0.16, seed + 1)
            wide -= (1 - cliff) * 0.22 * abs(bumps(way * 3 + UP * height * 0.03, 0.55, seed + 2))
            return way * radius * wide + UP * (height + 0.35 * bumps(way * radius, 3, seed))

        return at

    def color(at, way):
        z = at[2] + 0.6 * bumps(at, 6, seed)
        band = bands[int(max(0, z) / 1.15) % len(bands)]
        crack = min(0, bumps(at * (1, 1, 0.15), 1.6, seed)) * (1 - way[2])
        gully = abs(bumps(unit(at * (1, 1, 0)) * 3 + UP * at[2] * 0.03, 0.55, seed + 2))
        return rgb(band) * (0.8 + 0.35 * crack + 0.16 * way[2] + 0.4 * min(0.5, gully))

    revolve(shape, [ring(*row) for row in profile], sides, color, 38)
    shape.build()


def peak():
    """Ridges run down from the top, with snow wherever it is not too steep for it."""
    shape = Shape("peak", 6)
    wide, high = 42, 62

    def at_ring(t):
        def at(a):
            way = np.array((math.cos(a), math.sin(a), 0))
            ridge = 1 - 2.2 * abs(bumps(way * (1 + t * 0.5), 0.62, 3))
            fine = 1 - 2 * abs(bumps(way * (1 + t * 4), 0.42, 5))
            if t > 1:  # a skirt, as the far side stands beyond the end of the ground
                return way * wide * t * (1 + 0.14 * ridge) - UP * 45
            z = high * (1 - t) ** 1.12 + (ridge * 11 + fine * 4.5) * math.sin(math.pi * min(1, t * 1.02)) ** 0.8
            return way * wide * t * (1 + 0.14 * ridge * t) + UP * (z - 4)

        return at

    def color(at, way):
        height = at[2] / high
        snowy = (height - 0.4) * 3.2 + (way[2] - 0.62) * 2.6 + 0.8 * bumps(at, 5)
        stone = mix("#4d5058", "#8d8f94", 0.5 + 0.7 * bumps(at * (1, 1, 2), 7) + 0.3 * way[2])
        return mix(stone, "#f1f5f9", snowy * 2)

    revolve(shape, [at_ring(t) for t in (1.1, 1, 0.9, 0.8, 0.7, 0.6, 0.5, 0.41, 0.33, 0.25, 0.18, 0.12, 0.07, 0.03, 0.002)], 46, color, 32)
    shape.build()


def everything():
    oak()
    bush()
    conifer("pine", 8.2, 2.0, 11, "#22402a", "#5d8a4e", bare=0.2, seed=2)
    conifer("snowpine", 8.2, 1.9, 11, "#2a4638", "#567a62", snow=0.85, bare=0.14, seed=3)
    conifer("fir", 12, 2.3, 15, "#173524", "#4c8053", bare=0.1, seed=4)
    deadtree()
    sage()
    cactus()
    grass()
    flowers()
    for name, dark, light, seed in (("grey", "#4b4a49", "#adaba6", 1), ("red", "#6b3a24", "#d1946a", 2)):
        rock(f"rock_{name}", dark, light, [((0, 0, 0.32), (0.85, 0.7, 0.62)), ((0.85, 0.35, 0.15), (0.45, 0.5, 0.38)), ((-0.6, 0.6, 0.06), (0.32, 0.28, 0.24))], seed)
        rock(f"stone_{name}", dark, light, [((0, 0, 0.25), (0.8, 0.62, 0.52))], seed + 2)
    sand = ("#b98f63", "#c9a274", "#c29768", "#d6b488", "#bb8f62")
    layered("chimney_rock", [(27, -1, 0), (21, 3, 0), (15.5, 6.5, 0), (11, 10, 0), (7.6, 13, 0.1), (5.2, 15.6, 0.3), (3.3, 17, 1), (2.9, 19, 1), (2.7, 21.5, 1), (2.45, 24, 1),
                             (2.2, 27, 1), (1.9, 30, 1), (1.5, 32.4, 1), (0.8, 33.6, 1)], sand, 40, 0.28, 4)  # fmt: skip
    red = ("#a5643c", "#b87548", "#a96840", "#cc8f62", "#b26e45", "#96583a")
    layered("mesa", [(19, -1, 0), (16.8, 2, 0), (14.8, 4.6, 0), (13.4, 6.4, 0.2), (12.5, 7, 1), (12.3, 9, 1), (12.1, 11, 1), (12.2, 11.6, 1), (11.6, 12.2, 1), (11.4, 14.2, 1),
                     (10.6, 15, 0.8), (6, 15.3, 0)], red, 48, 0.3, 9)  # fmt: skip
    peak()
