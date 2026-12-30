"""Things that people build: planks, turned wood, hoops, ropes and cloth, with one painted texture.

`Craft` collects the parts. Each takes a `Patch` of the texture, which multiplies its colour, so the
grain of a plank follows the plank. Edges are rounded by their normals, which costs no triangles.
"""

import math

import bmesh
import bpy
import numpy as np
from mathutils import Vector, noise
from mathutils.bvhtree import BVHTree
from modeling import material, srgb
from skin import Skin, textured


class Patch:
    """A part of the texture, in pixels from the lower left. `scale` is how many pixels a metre has."""

    def __init__(self, sheet, left, low, wide, high, scale=300):
        self.sheet, self.left, self.low, self.wide, self.high, self.scale = sheet, left, low, wide, high, scale

    def at(self, u, v):
        """From 0 to 1 in both directions, a pixel away from the edges, or neighbours would show."""
        height, width = self.sheet
        u, v = min(1, max(0, u)), min(1, max(0, v))
        return ((self.left + 1.5 + u * (self.wide - 3)) / width, (self.low + 1.5 + v * (self.high - 3)) / height)


class Craft(Skin):
    """A model of rigid parts. `materials` are the names of those that `use` switches between."""

    def __init__(self, materials, plain, seed=1):
        """`plain` is a white place in the texture, for what gets no patch."""
        super().__init__([])
        self.plain = plain
        self.materials = materials
        self.current = 0
        self.rng = np.random.default_rng(seed)
        self.exempt = set()
        """Points that `age` leaves alone, as they are too thin or always in the light."""

    def use(self, name):
        self.current = self.materials.index(name)

    def face(self, corners, color, smooth=True):
        corners = list(dict.fromkeys(corners))
        if len(corners) < 3:
            return
        face = self.mesh.faces.new(corners)
        face.smooth = smooth or all(corner in self.normals for corner in corners)
        face.material_index = self.current
        for loop in face.loops:
            loop[self.color] = srgb(color[loop.vert] if isinstance(color, dict) else color)

    def spot(self, at, uv, normal=None):
        vert = self.point(at, {})
        self.places[vert] = uv
        if normal is not None:
            self.normals[vert] = (Vector(normal).normalized(), 1)
        return vert

    def beam(self, path, wide, thick, color, patch, up=(0, 0, 1), chamfer=0.006, pieces=1, wear=0.0, taper=None):
        """A piece of wood along `path`, two points or more; `up` is where its thickness points. `pieces`
        are for shadows and `wear`, which moves its edges a little. `taper` has a factor for each point."""
        path = [Vector(p) for p in path]
        factors = list(taper or [1] * len(path))
        if pieces > 1:
            fine, sizes = [], []
            for (a, b), (s, t) in zip(zip(path, path[1:]), zip(factors, factors[1:])):
                fine += [a.lerp(b, i / pieces) for i in range(pieces)]
                sizes += [s + (t - s) * i / pieces for i in range(pieces)]
            path, factors = [*fine, path[-1]], [*sizes, factors[-1]]
        long = sum((b - a).length for a, b in zip(path, path[1:]))
        share = min(1, long * patch.scale / patch.wide)
        start = self.rng.random() * (1 - share)
        c = min(chamfer, wide * 0.3, thick * 0.3)
        rows, done = [], 0.0
        for i, at in enumerate(path):
            if i:
                done += (at - path[i - 1]).length
            way = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
            side = way.cross(Vector(up)).normalized()
            top = side.cross(way)
            w, t = wide / 2 * factors[i], thick / 2 * factors[i]
            w += wear * self.rng.uniform(-1, 0.3)
            t += wear * 0.4 * self.rng.uniform(-1, 0.3)
            ends = [-1] if i == 0 else [1] if i == len(path) - 1 else []

            def ring(shift, less, end, w=w, t=t, at=at, way=way, side=side, top=top, done=done):
                row = []
                for x, y, normal in (
                    (w, t - c, side), (w - c, t, top), (c - w, t, top), (-w, t - c, -side),
                    (-w, c - t, -side), (c - w, -t, -top), (w - c, -t, -top), (w, c - t, side),
                ):  # fmt: skip
                    x, y = x - math.copysign(less, x), y - math.copysign(less, y)
                    uv = patch.at(start + share * done / long, 0.5 + x / wide * 0.98)
                    row.append(self.spot(at + side * x + top * y + way * shift, uv, way * end if end else normal))
                return row

            body = ring(-ends[0] * c if ends else 0, 0, 0)
            rows += [ring(0, c, -1), body] if ends == [-1] else [body, ring(0, c, 1)] if ends else [body]
        self.grid(rows, color, caps=(True, True))

    def turned(self, start, end, profile, color, patch, sides=12, caps=(True, True), shades=None):
        """Something round between two points: `profile` has (part of the way, radius). The same radius twice
        at nearly the same place makes a sharp edge. The grain runs along, and is mirrored halfway around."""
        start, end = Vector(start), Vector(end)
        way = (end - start).normalized()
        side = way.cross(Vector((0, 0, 1) if abs(way.z) < 0.8 else (0, 1, 0))).normalized()
        other = way.cross(side)
        rows = []
        for t, radius in profile:
            rows.append([
                self.spot(start.lerp(end, t) + (side * math.cos(a) + other * math.sin(a)) * radius, patch.at(t, 1 - abs(2 * i / sides - 1)))
                for i, a in ((i, 2 * math.pi * i / sides) for i in range(sides))
            ])  # fmt: skip
        if shades:
            self.grid(rows, lambda row, _column: shades[row], caps=caps)
        else:
            self.grid(rows, color, caps=caps)

    def rope(self, path, radius, color, sides=4):
        """Too thin for shadows of its own."""
        known = len(self.mesh.verts)
        self.tube(path, [radius] * len(path), color, {}, sides, caps=(False, False))
        self.mesh.verts.ensure_lookup_table()
        self.exempt.update(self.mesh.verts[i] for i in range(known, len(self.mesh.verts)))

    def cloth(self, rows, color, patch, out, inner=None, thick=0.016):
        """A surface through a grid of points, whose outer side looks away from `out(point)`. `inner` is the
        colour of its other side, which has half as many points in both directions: these have to be odd."""
        for layer, tone, step in ((0, color, 1), (thick, inner, 2)):
            if tone is None:
                continue
            points = []
            count, wide = (len(rows) + step - 1) // step, (len(rows[0]) + step - 1) // step
            for j, row in enumerate(rows[::step]):
                line = []
                for i, at in enumerate(row[::step]):
                    at = Vector(at)
                    inwards = (Vector(out(at)) - at).normalized()
                    line.append(self.spot(at + inwards * layer, patch.at(j / (count - 1), i / (wide - 1))))
                points.append(line)
            verts = [vert for line in points for vert in line]
            # Any face tells which way the whole surface looks.
            middle = points[count // 2][wide // 2]
            away = (middle.co - Vector(out(middle.co))).normalized() * (-1 if layer else 1)
            near = [points[count // 2 + a][wide // 2 + b] for a in (-1, 0, 1) for b in (-1, 0, 1)]
            self.grid(points, tone, closed=False)
            self.sheets.append((verts, away, near))

    def orient(self):
        """Lets all faces look outwards, also those of cloth, which is judged by its middle."""
        sheets, self.sheets = self.sheets, []
        super().orient()
        self.sheets = sheets
        for verts, away, near in sheets:
            faces = {face for vert in near for face in vert.link_faces}
            if sum(face.normal.dot(away) for face in faces) < 0:
                every = {face for vert in verts for face in vert.link_faces}
                bmesh.ops.reverse_faces(self.mesh, faces=list(every))

    def age(self, dark=0.4, reach=0.5, dust="#93805f", dusty=0.8, soil=0.5, around=None):
        """Paints soft shadows between the parts, and the dust of the road up to the height `dusty`. With
        `around`, a point on its axle, a wheel is dusty all around, more so at its rim."""
        self.orient()
        self.mesh.normal_update()
        tree = BVHTree.FromBMesh(self.mesh)
        rays = []
        for i in range(48):
            z, a = 1 - (2 * i + 1) / 48, i * 2.39996
            r = math.sqrt(1 - z * z)
            rays.append(Vector((r * math.cos(a), r * math.sin(a), z)))
        earth = Vector(srgb(dust)[:3])
        for vert in self.mesh.verts:
            light, normal = 1.0, self.normals.get(vert, (vert.normal, 1))[0]
            if vert not in self.exempt:
                shut = total = 0.0
                for ray in rays:
                    facing = ray.dot(normal)
                    # What is below gets some light from the ground, but less.
                    facing *= 1 if ray.z > -0.2 else 0.5
                    if facing > 0.1:
                        total += facing
                        far = tree.ray_cast(vert.co + normal * 0.004, ray, reach)[3]
                        if far is not None:
                            shut += facing * (1 - 0.75 * far / reach)
                light = 1 - (1 - dark) * min(1, 1.2 * shut / max(total, 1e-6))
            light *= 1 + 0.08 * noise.noise(vert.co * 5) + 0.05 * noise.noise(vert.co * 17)
            if around is None:
                dirt = max(0.0, 1 - vert.co.z / dusty)
            else:
                dirt = (vert.co - Vector(around)).length / dusty
            dirt = max(0.0, min(1, dirt**1.4 * (soil + 0.4 * noise.noise(vert.co * 7))))
            for loop in vert.link_loops:
                color = Vector(loop[self.color][:3]).lerp(earth, dirt) * light
                loop[self.color] = (*(min(1.0, c) for c in color), 1.0)

    def build(self, name, pixels):
        """All models in a file have to share `pixels` and `materials`."""
        self.orient()
        self.mesh.normal_update()
        layer = self.mesh.loops.layers.uv.new("UVMap")
        normals = []
        for face in self.mesh.faces:
            for loop in face.loops:
                loop[layer].uv = self.places.get(loop.vert, self.plain)
                normals.append(self.normals.get(loop.vert, (Vector((0, 0, 0)), 0))[0])
        data = bpy.data.meshes.new(name)
        self.mesh.to_mesh(data)
        self.mesh.free()
        data.normals_split_custom_set(normals)
        first = self.materials[0]
        if first not in bpy.data.materials:
            base = material(first)
            base.use_backface_culling = True
            textured(base, pixels)
            for title in self.materials[1:]:
                base.copy().name = title
        for title in self.materials:
            data.materials.append(bpy.data.materials[title])
        obj = bpy.data.objects.new(name, data)
        bpy.context.collection.objects.link(obj)
        return obj


# ---- Painting ----


def smooth_noise(high, wide, down, across, rng):
    """Soft noise from 0 to 1 whose bumps are `down` by `across` pixels, and which repeats."""
    rows, columns = max(2, round(high / down)), max(2, round(wide / across))
    grid = rng.random((rows, columns))
    y, x = np.arange(high) / high * rows, np.arange(wide) / wide * columns
    j, i = y.astype(int), x.astype(int)
    ease = lambda t: t * t * (3 - 2 * t)  # noqa: E731
    s, t = ease(y - j)[:, None], ease(x - i)[None, :]
    a, b = grid[j % rows][:, i % columns], grid[j % rows][:, (i + 1) % columns]
    c, d = grid[(j + 1) % rows][:, i % columns], grid[(j + 1) % rows][:, (i + 1) % columns]
    return (a * (1 - t) + b * t) * (1 - s) + (c * (1 - t) + d * t) * s


def layered(high, wide, down, across, rng, layers=4):
    total, sum_ = 0.0, np.zeros((high, wide))
    for i in range(layers):
        share = 0.55**i
        sum_ += share * smooth_noise(high, wide, max(1, down / 2**i), max(1, across / 2**i), rng)
        total += share
    return sum_ / total


def warm(gray, tint):
    """Rows of colours from rows of brightness; what is dark takes on `tint`."""
    tint = np.array(tint)
    return gray[..., None] * (tint + (1 - tint) * gray[..., None])


def wood(high, wide, rng, knots=2, cracks=0.5):
    """One plank, its grain from left to right."""
    rows, columns = np.mgrid[0:high, 0:wide].astype(float)
    bend = (smooth_noise(high, wide, high, 240, rng) - 0.5) * high * 0.5
    ring = np.zeros((high, wide))
    for _ in range(knots):
        y, x, size = rng.uniform(0.2, 0.8) * high, rng.uniform(0.05, 0.95) * wide, rng.uniform(3, 6)
        far = np.hypot((rows - y) / size, (columns - x) / (size * 2.2))
        bend += np.sign(rows - y) * size * 1.6 * np.exp(-((columns - x) / (size * 6)) ** 2) * np.exp(-np.abs(rows - y) / (size * 2))
        ring = np.maximum(ring, np.exp(-(far**2)))
    lines = rows + bend
    count = 0.0
    for period, share in ((9.0, 0.5), (4.1, 0.3), (2.3, 0.2)):
        count = count + share * (0.5 + 0.5 * np.sin(2 * np.pi * lines / period + 5 * smooth_noise(high, wide, 14, 330, rng)))
    fine = layered(high, wide, 2, 90, rng, 2)
    gray = 0.7 + 0.18 * count + 0.2 * (fine - 0.5) + 0.12 * (smooth_noise(high, wide, high, 200, rng) - 0.5)
    crack = np.clip((layered(high, wide, 2.6, 260, rng, 2) - 0.8) * 9, 0, 1) * cracks
    gray = gray * (1 - 0.75 * crack) * (1 - 0.6 * ring)
    return warm(np.clip(gray, 0, 1), (0.9, 0.8, 0.68))


def spots(high, wide, down, across, rng, much, sharp=8.0):
    """Irregular spots from 0 to 1 which cover about the part `much` of everything."""
    field = layered(high, wide, down, across, rng, 5)
    return np.clip((field - np.quantile(field, 1 - much)) * sharp / max(field.std(), 1e-6) / 6 + 0.5, 0, 1)
