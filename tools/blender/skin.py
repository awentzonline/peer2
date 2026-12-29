"""Smooth skins that bend with their bones, and mixing colours. For `human.py` and `beast.py`."""

import math

import bmesh
import bpy
from mathutils import Vector
from modeling import material, srgb


class Skin:
    """A mesh in the making. Each point has weights, a dict from bone to share."""

    def __init__(self, bones):
        self.mesh = bmesh.new()
        self.color = self.mesh.loops.layers.float_color.new("Color")
        self.weights = self.mesh.verts.layers.deform.verify()
        self.bones = list(bones)
        self.about = Vector((0, 0, 0))
        self.scale = 1.0

    def point(self, at, weights):
        vert = self.mesh.verts.new(self.about + (Vector(at) - self.about) * self.scale)
        total = sum(weights.values())
        for bone, weight in weights.items():
            if weight > 0:
                vert[self.weights][self.bones.index(bone)] = weight / total
        return vert

    def face(self, corners, color, smooth=True):
        """`color` is one for the face, or a dict from point to colour, which blends."""
        if len(set(corners)) < 3:
            return
        face = self.mesh.faces.new(list(dict.fromkeys(corners)))
        face.smooth = smooth
        for loop in face.loops:
            loop[self.color] = srgb(color[loop.vert] if isinstance(color, dict) else color)

    def grid(self, rows, color, closed=True, caps=(False, False), smooth=True):
        """Faces between rows of points. `color` is one, or a function of (row, column)."""
        count = len(rows[0])
        shade = color if callable(color) else lambda _row, _column: color  # noqa: E731
        for j, (low, high) in enumerate(zip(rows, rows[1:])):
            for i in range(count if closed else count - 1):
                n = (i + 1) % count
                self.face([low[i], low[n], high[n], high[i]], shade(j, i), smooth)
        for cap, row, j in ((caps[0], rows[0], 0), (caps[1], rows[-1], len(rows) - 2)):
            if cap:
                self.face(row, shade(j, 0), False)

    def loft(self, rings, color, sides=10, caps=(True, True), smooth=True, square=1.0):
        """A skin over rings: (centre, half axis, other half axis, weights)."""
        rows = []
        for centre, across, along, weights in rings:
            centre, across, along = Vector(centre), Vector(across), Vector(along)
            row = []
            for i in range(sides):
                a = 2 * math.pi * i / sides
                c, s = math.cos(a), math.sin(a)
                c, s = math.copysign(abs(c) ** square, c), math.copysign(abs(s) ** square, s)
                row.append(self.point(centre + across * c + along * s, weights))
            rows.append(row)
        self.grid(rows, color, caps=caps, smooth=smooth)

    def tube(self, path, radii, color, weights, sides=6, caps=(True, True), flat=1.0, smooth=True):
        """A round pipe along a path. `weights` is one dict, or one for each point."""
        path = [Vector(p) for p in path]
        rings = []
        for i, (at, radius) in enumerate(zip(path, radii)):
            way = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
            side = way.cross(Vector((0, 1, 0) if abs(way.y) < 0.8 else (0, 0, 1))).normalized()
            other = way.cross(side)
            shares = weights[i] if isinstance(weights, list) else weights
            rings.append((at, side * radius, other * radius * flat, shares))
        self.loft(rings, color, sides, caps, smooth)

    def ball(self, at, size, color, weights, sides=8, rings=5, smooth=True, front=False):
        """An ellipsoid. With `front`, its poles are in front and behind, for eyes."""
        x, y, z = size
        rows = []
        for j in range(rings + 1):
            t = math.pi * (0.02 + 0.96 * j / rings)
            out, up = math.sin(t), -math.cos(t)
            row = []
            for i in range(sides):
                a = 2 * math.pi * i / sides
                c, s = math.cos(a) * out, math.sin(a) * out
                offset = (c * x, up * y, s * z) if front else (c * x, s * y, up * z)
                row.append(self.point(Vector(at) + Vector(offset), weights))
            rows.append(row)
        self.grid(rows, color, caps=(True, True), smooth=smooth)

    def build(self, name, k):
        bmesh.ops.scale(self.mesh, vec=(k, k, k), verts=self.mesh.verts)
        bmesh.ops.recalc_face_normals(self.mesh, faces=self.mesh.faces[:])
        data = bpy.data.meshes.new(name)
        self.mesh.to_mesh(data)
        self.mesh.free()
        # Clothes are thin, and mouths are seen from inside.
        paint = material("Skin")
        paint.use_backface_culling = False
        data.materials.append(paint)
        obj = bpy.data.objects.new(name, data)
        for bone in self.bones:
            obj.vertex_groups.new(name=bone)
        bpy.context.collection.objects.link(obj)
        return obj


def mix(a, b, t):
    """Shares of two bones."""
    t = min(1, max(0, t))
    return {a: 1 - t, b: t} if 0 < t < 1 else {b if t >= 1 else a: 1}


def shade(color, factor):
    """A lighter or darker colour."""
    channels = [min(255, max(0, round(int(color[i : i + 2], 16) * factor))) for i in (1, 3, 5)]
    return "#" + "".join(f"{c:02x}" for c in channels)


def blend(a, b, t):
    pairs = ((int(a[i : i + 2], 16), int(b[i : i + 2], 16)) for i in (1, 3, 5))
    return "#" + "".join(f"{round(p + (q - p) * t):02x}" for p, q in pairs)


def bump(distance, width):
    return math.exp(-((distance / width) ** 2))
