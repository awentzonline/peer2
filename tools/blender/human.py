"""Generates rigged humans: from a description, a skinned mesh with a face, clothes and a skeleton.

A `Human` is all numbers, colours and names of clothes. `Human.random(seed)` makes one up, and
`build` makes the model in the current scene. Everybody has the same bones, all at rest pointing
straight up, so that one set of clips fits all of them: see `motions.py`, and `retarget` in the
engine. The bones are where `JOINTS` says, for a height of 1.75 m.

The face can open its mouth (`jaw`), look around and goggle (`eyes`), and blink (`lids`). Every
limb is a skin of its own that ends inside the next one, so the game can take it off at the joint:
see `sever` in the engine.
"""

import math
import random
from dataclasses import dataclass, replace

import bmesh
import bpy
from mathutils import Vector
from modeling import export, material, reset, rig, srgb

HEIGHT = 1.75
HEAD_PIVOT = (0, 0.01, 1.47)

SKINS = ["#f0c8a8", "#e3b08a", "#d9a07a", "#c98f6a", "#a9714d", "#8a5a3c", "#6b4530"]
HAIRS = ["#2a1c14", "#4a2f1a", "#6b4423", "#a4602c", "#c98f4a", "#d8c080", "#8c8880", "#dcd8ce"]
CLOTHS = ["#a04a38", "#5b7a94", "#c9b68c", "#7fa06a", "#7d4a5e", "#c98a3c", "#6d7f8a", "#8a6a9a"]
EARTHS = ["#4b5a6e", "#54483a", "#6b5236", "#3a3a44", "#5d5140", "#46543f"]


@dataclass
class Human:
    height: float = 1.75
    # From 0 to 1, with 0.5 for nobody in particular.
    fat: float = 0.3
    muscle: float = 0.4
    bust: float = 0.0
    # ---- Face ----
    head: float = 1.18
    """Size of the head. Above 1.1 is a caricature."""
    jaw: float = 0.5
    chin: float = 0.4
    cheeks: float = 0.4
    brow: float = 0.5
    nose: float = 0.5
    nose_width: float = 0.5
    ears: float = 0.5
    eyes: float = 0.5
    mouth: float = 0.5
    lids: float = 0.35
    """How sleepy: 0 is wide awake, 1 is asleep."""
    warts: int = 0
    missing_teeth: int = 0
    skin: str = "#d9a07a"
    iris: str = "#5a7a8a"
    hair_color: str = "#4a2f1a"
    hair: str = "short"
    """none, fringe (a bald top), short, long, bun or braids"""
    beard: str = "none"
    """none, stubble, moustache, full or long"""
    # ---- Clothes ----
    shirt: str = "#c9b68c"
    trousers: str = "#4b5a6e"
    boots: str = "#33241a"
    vest: str | None = None
    skirt: str | None = None
    apron: str | None = None
    braces: str | None = None
    scarf: str | None = None
    mask: str | None = None
    fringe: str | None = None
    hat: str = "none"
    """none, wide, cap, bonnet, coonskin or top"""
    hat_color: str = "#7a5c3a"
    patches: int = 2
    seed: int = 1
    """For everything that is not worth a number: warts, crooked noses, patches."""

    @staticmethod
    def random(seed, **fixed):
        """Somebody new. The same seed is the same person; `fixed` decides what matters to you."""
        rng = random.Random(seed)
        woman = fixed.pop("woman", rng.random() < 0.45)
        old = fixed.pop("old", rng.random() < 0.25)
        around = lambda middle, spread: min(1, max(0, rng.gauss(middle, spread)))  # noqa: E731
        hair = rng.choice(HAIRS[-2:] if old else HAIRS[:-2])
        person = Human(
            height=rng.gauss(1.64 if woman else 1.76, 0.07),
            fat=around(0.4, 0.28),
            muscle=around(0.3 if woman else 0.5, 0.2),
            bust=rng.uniform(0.4, 1) if woman else 0,
            head=rng.uniform(1.12, 1.3),
            jaw=around(0.35 if woman else 0.6, 0.22),
            chin=around(0.3 if woman else 0.5, 0.25),
            cheeks=around(0.45, 0.25),
            brow=around(0.25 if woman else 0.6, 0.2),
            nose=around(0.55, 0.28),
            nose_width=around(0.5, 0.25),
            ears=around(0.5, 0.28),
            eyes=around(0.6, 0.25),
            mouth=around(0.5, 0.25),
            lids=around(0.35, 0.2),
            warts=rng.choice([0, 0, 1, 2, 4] if not old else [1, 2, 4, 6]),
            missing_teeth=rng.choice([0, 1, 2, 3]) + (3 if old else 0),
            skin=(skin := rng.choice(SKINS)),
            iris=rng.choice(["#5a7a8a", "#6b4a2b", "#5f7a45", "#3a2a1c"]),
            hair_color=hair if old or SKINS.index(skin) < 4 else rng.choice(HAIRS[:2]),
            hair=rng.choice(["long", "bun", "braids"] if woman else ["none", "fringe", "short", "short", "long"]),
            beard="none" if woman else rng.choice(["none", "stubble", "moustache", "full", "long"]),
            shirt=rng.choice(CLOTHS),
            trousers=rng.choice(EARTHS),
            hat=rng.choice(["none", "bonnet", "bonnet"] if woman else ["none", "wide", "wide", "cap", "top"]),
            hat_color=rng.choice(["#7a5c3a", "#4e4438", "#2a2628", "#8a7a5c"]),
            patches=rng.choice([0, 1, 2, 4]),
            seed=seed,
        )
        if woman:
            dress = rng.choice(CLOTHS)
            person = replace(person, shirt=dress, skirt=dress, apron=rng.choice([None, "#e6dcc4", "#b9a98a"]))
            person.hat_color = "#e8dfc9"
        else:
            extra = rng.choice(["vest", "braces", "scarf", "vest"])
            setattr(person, extra, rng.choice(EARTHS if extra != "scarf" else CLOTHS))
        return replace(person, **fixed)


# ---- Skeleton ----

JOINTS = {
    "hips": (None, (0, 0, 0.8225)),
    "spine": ("hips", (0, 0, 0.91)),
    "chest": ("spine", (0, 0, 1.13)),
    "neck": ("chest", (0, 0.01, 1.41)),
    "head": ("neck", HEAD_PIVOT),
    "jaw": ("head", (0, 0.0, 1.565)),
    "eyes": ("head", (0, -0.085, 1.65)),
    "lids": ("head", (0, -0.085, 1.65)),
}
for _side, _x in (("L", 1), ("R", -1)):
    JOINTS |= {
        f"arm_{_side}": ("chest", (_x * 0.21, 0, 1.3475)),
        f"fore_{_side}": (f"arm_{_side}", (_x * 0.21, 0, 1.05)),
        f"hand_{_side}": (f"fore_{_side}", (_x * 0.21, 0, 0.7525)),
        f"leg_{_side}": ("hips", (_x * 0.1, 0, 0.8225)),
        f"shin_{_side}": (f"leg_{_side}", (_x * 0.1, 0, 0.4375)),
        f"foot_{_side}": (f"shin_{_side}", (_x * 0.1, 0.01, 0.09)),
    }

def joints_of(human):
    """Where the joints of this one are."""
    k = human.height / HEIGHT
    found = {}
    for name, (parent, (x, y, z)) in JOINTS.items():
        if name[:3] in ("arm", "for", "han"):
            x = math.copysign(shoulder_of(human), x)
        elif name in ("jaw", "eyes", "lids"):
            x, y, z = (p + (v - p) * human.head for v, p in zip((x, y, z), HEAD_PIVOT))
        found[name] = (parent, (x * k, y * k, z * k))
    return found


def shoulder_of(human):
    """Far enough out for the arms to hang next to the belly."""
    return max(0.178 + 0.05 * human.muscle, belly_of(human)[0] + 0.012)


def belly_of(human):
    """Half the width, and how far it hangs out in front."""
    return 0.145 + 0.1 * human.fat, 0.1 + 0.24 * human.fat**1.5


# ---- Skin ----


class Skin:
    """A mesh in the making. Each point has weights, a dict from bone to share."""

    def __init__(self):
        self.mesh = bmesh.new()
        self.color = self.mesh.loops.layers.float_color.new("Color")
        self.weights = self.mesh.verts.layers.deform.verify()
        self.bones = list(JOINTS)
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


def flushed(skin, amount):
    """Skin with more blood in it. What is red on pale skin is hardly warmer on dark skin."""
    light = sum(int(skin[i : i + 2], 16) for i in (1, 3, 5)) / 765
    pale = min(1, max(0, (light - 0.3) / 0.45))
    warm = blend(shade(skin, 0.88), "#b8463a", 0.12 + 0.88 * pale)
    return blend(skin, warm, amount * (0.55 + 0.45 * pale))


def bump(distance, width):
    return math.exp(-((distance / width) ** 2))


# ---- Body ----


def torso(skin, h, rng):
    wide, front = belly_of(h)
    s = 1 + 0.22 * h.muscle
    # Height, half width, front, back.
    profile = [
        (0.77, 0.07, 0.06, 0.07),
        (0.82, 0.135 + 0.05 * h.fat, 0.1, 0.115 + 0.05 * h.fat),
        (0.89, 0.15 + 0.07 * h.fat, 0.105 + 0.1 * h.fat, 0.12 + 0.05 * h.fat),
        (0.96, wide * 0.97, front * 0.92, 0.105 + 0.03 * h.fat),
        (1.04, wide, front, 0.1 + 0.03 * h.fat),
        (1.13, 0.5 * (wide + 0.165 * s), 0.55 * front + 0.055, 0.105),
        (1.22, 0.165 * s, 0.11 + 0.05 * h.bust + 0.04 * h.fat, 0.115),
        (1.3, 0.172 * s, 0.11 + 0.035 * h.bust, 0.115),
        (1.36, shoulder_of(h) * 0.9, 0.085, 0.1),
        (1.4, shoulder_of(h) * 0.66, 0.072, 0.085),
        (1.43, 0.085, 0.064, 0.072),
        (1.45, 0.062, 0.055, 0.06),
    ]

    def shares(z):
        if z < 0.98:
            return mix("hips", "spine", (z - 0.84) / 0.12)
        return mix("spine", "chest", (z - 1.06) / 0.14)

    def ring(z, half, fore, back, sides=14, grow=0.0, around=None):
        row = []
        for i in range(sides + (around is not None)):
            a = 2 * math.pi * i / sides if around is None else around[0] + (around[1] - around[0]) * i / sides
            x, y = math.sin(a), -math.cos(a)
            deep = fore if y < 0 else back
            row.append(skin.point((x * (half + grow), y * (deep + grow), z), shares(z)))
        return row

    patched = {(rng.randrange(3, 7), rng.randrange(14)) for _ in range(h.patches)}

    def color(row, column):
        if row < 3 and not h.skirt:
            return h.trousers
        return blend(h.shirt, "#8a7a5c", 0.45) if (row, column) in patched else h.shirt

    skin.grid([ring(*row) for row in profile], color, caps=(True, True))
    skin.grid([ring(z, *profile[3][1:], grow=0.012) for z in (0.925, 0.968)], "#3b2616")
    skin.ball((0, -profile[3][2] - 0.012, 0.947), (0.028, 0.01, 0.022), "#c9a24a", {"spine": 1}, 6, 3, False)
    if h.vest:
        # Open in front.
        rows = [ring(*row, grow=0.016, around=(0.5, 2 * math.pi - 0.5)) for row in profile[3:9]]
        skin.grid(rows, h.vest, closed=False)
    if h.braces:
        for x in (0.75, -0.75):
            for side in (0, math.pi):
                a = x if side == 0 else math.pi - x
                skin.grid([ring(*row, 1, 0.01, (a * 0.8 - 0.09, a * 0.8 + 0.09)) for row in profile[3:9]],
                          h.braces, closed=False)  # fmt: skip
    if not h.vest and not h.braces and not h.skirt:
        for i in range(3):
            z = 1.08 + i * 0.09
            low, high = [row for row in profile if row[0] <= z][-1], [row for row in profile if row[0] > z][0]
            t = (z - low[0]) / (high[0] - low[0])
            skin.ball((0, -(low[2] + (high[2] - low[2]) * t), z), (0.012, 0.008, 0.012), "#e6dcc4", shares(z), 5, 2)
    if h.scarf:
        rows = [ring(z, half, half * 0.95, half) for z, half in ((1.385, 0.13), (1.42, 0.115), (1.46, 0.085))]
        skin.grid(rows, h.scarf)
        skin.tube([(0, -0.115, 1.41), (0.01, -0.15, 1.35), (0.02, -0.15, 1.28)], [0.02, 0.04, 0.01], h.scarf,
                  {"chest": 1}, 5, flat=0.4)  # fmt: skip
    neck = 0.052 + 0.016 * h.muscle + 0.014 * h.fat
    skin.loft([((0, 0.012, z), (neck * f, 0, 0), (0, neck * f, 0), w) for z, f, w in (
        (1.39, 1.2, {"chest": 1}), (1.44, 1.0, {"neck": 1}), (1.5, 1.0, mix("neck", "head", 0.7)), (1.56, 1, {"head": 1}),
    )], h.skin, 10)  # fmt: skip


def skirt(skin, h):
    wide, front = belly_of(h)
    sides, rows = 18, []
    profile = [(0.95, wide + 0.012, front * 0.92 + 0.012), (0.84, wide + 0.06, max(front, 0.15) + 0.03),
               (0.62, 0.27, 0.25), (0.38, 0.31, 0.29), (0.13, 0.34, 0.32)]  # fmt: skip
    for j, (z, half, deep) in enumerate(profile):
        row = []
        for i in range(sides):
            a = 2 * math.pi * i / sides
            fold = 1 + (0.05 * j / 4 if i % 2 else -0.05 * j / 4)
            x, y = math.sin(a) * half * fold, -math.cos(a) * deep * fold
            # Follows the legs, more so in front, where the knees push it.
            follow = min(1, 0.34 * j) * (0.72 - 0.28 * math.cos(math.pi - a))
            left, low = 0.5 + 0.5 * math.tanh(x * 9), 0.3 * max(0, j - 2)
            weights = {"hips": 1 - follow, "leg_L": follow * left * (1 - low), "leg_R": follow * (1 - left) * (1 - low),
                       "shin_L": follow * left * low, "shin_R": follow * (1 - left) * low}  # fmt: skip
            row.append(skin.point((x, y, z), weights))
        rows.append(row)
    front_half = {0, 1, 2, 15, 16, 17}

    def color(row, column):
        if h.apron and row < 3 and column in front_half:
            return h.apron
        return shade(h.skirt, 0.86) if row == 3 else h.skirt

    skin.grid(rows, color)


def arm(skin, h, side, x):
    far = math.copysign(shoulder_of(h), x)
    thick = 0.05 + 0.02 * h.muscle + 0.022 * h.fat
    up, low, hand = f"arm_{side}", f"fore_{side}", f"hand_{side}"
    rings = [
        (1.385, 0.25, -0.075, {"chest": 0.8, up: 0.2}),
        (1.375, 0.55, -0.05, {"chest": 0.5, up: 0.5}),
        (1.35, 0.85, -0.024, {"chest": 0.15, up: 0.85}),
        (1.31, 1.02, -0.006, {up: 1}),
        (1.25, 1.1, 0, {up: 1}),
        (1.2, 1.08, 0, {up: 1}),
        (1.1, 0.95, 0, mix(up, low, 0.12)),
        (1.05, 0.98, 0, mix(up, low, 0.5)),
        (1.0, 1.0, 0, mix(up, low, 0.88)),
        (0.88, 0.85, 0, {low: 1}),
        (0.79, 0.78, 0, {low: 1}),
        (0.785, 1.0, 0, {low: 1}),
        (0.755, 1.0, 0, {low: 1}),
    ]
    skin.loft([((far + inward * math.copysign(1, x), 0, z - 0.02 * max(0, (z - 1.25) / 0.14)), (thick * f, 0, 0), (0, thick * f * 1.08, 0), w)
               for z, f, inward, w in rings], h.shirt, 9)  # fmt: skip
    if h.fringe:
        for i in range(6):
            z = 1.27 - i * 0.075
            bone = {up: 1} if z > 1.05 else {low: 1}
            edge = far + math.copysign(thick, x)
            skin.face([skin.point(p, bone) for p in ((edge, 0.035, z), (edge, -0.02, z), (edge * 1.12, 0.02, z - 0.1))],
                      h.fringe, False)  # fmt: skip

    # A hand with loosely bent fingers, which also looks right around a rifle.
    grip = {hand: 1}
    skin.loft([((far, y, z), (0.021 * f, 0, 0), (0, 0.038 * f, 0), mix(low, hand, t)) for z, f, y, t in (
        (0.79, 0.95, 0, 0.3), (0.745, 0.85, 0, 0.7), (0.71, 1.15, -0.004, 1), (0.665, 1.15, -0.004, 1), (0.65, 0.8, -0.004, 1),
    )], h.skin, 8)  # fmt: skip
    inwards = -math.copysign(1, x)
    for i in range(4):
        y = -0.036 + i * 0.022
        long = 0.05 if i in (1, 2) else 0.042
        path = [(far, y, 0.665), (far + inwards * 0.006, y, 0.665 - long), (far + inwards * 0.03, y, 0.645 - long)]
        skin.tube(path, [0.0125, 0.0125, 0.01], h.skin, grip, 5)
    skin.tube([(far, -0.03, 0.71), (far + inwards * 0.012, -0.056, 0.68), (far + inwards * 0.018, -0.058, 0.648)],
              [0.013, 0.014, 0.01], h.skin, grip, 5)  # fmt: skip


def leg(skin, h, side, x, rng):
    at = math.copysign(0.1, x)
    thick = 0.068 + 0.012 * h.muscle + 0.035 * h.fat
    if h.skirt:
        thick *= 0.75  # nobody looks there, and knees should not come through
    up, low, foot = f"leg_{side}", f"shin_{side}", f"foot_{side}"
    rings = [
        (0.86, 1.05, {"hips": 1}),
        (0.8, 1.2, mix("hips", up, 0.6)),
        (0.7, 1.15, {up: 1}),
        (0.56, 0.98, {up: 1}),
        (0.48, 0.88, mix(up, low, 0.15)),
        (0.4375, 0.88, mix(up, low, 0.5)),
        (0.39, 0.84, mix(up, low, 0.85)),
        (0.29, 0.86, {low: 1}),
        (0.2, 0.72, {low: 1}),
    ]
    knee = rng.random() < h.patches * 0.2
    skin.loft([((at, 0, z), (thick * f, 0, 0), (0, thick * f * 1.05, 0), w) for z, f, w in rings],
              lambda row, column: "#8a7a5c" if knee and row in (4, 5) and 5 <= column <= 7 else h.trousers, 9)  # fmt: skip
    # Boots: a shaft and a big foot with a worn sole.
    shaft = [((at, 0.004, z), (r, 0, 0), (0, r * 1.05, 0), w) for z, r, w in (
        (0.27, 0.074, {low: 1}), (0.24, 0.07, {low: 1}), (0.14, 0.056, {low: 1}), (0.09, 0.056, mix(low, foot, 0.5)),
        (0.05, 0.055, {foot: 1}))]  # fmt: skip
    skin.loft(shaft, h.boots, 9)
    toes = [(0.075, 0.03, 0.03), (0.06, 0.052, 0.05), (-0.03, 0.056, 0.052), (-0.11, 0.066, 0.042), (-0.17, 0.056, 0.035),
            (-0.2, 0.024, 0.02)]  # fmt: skip
    for low_z, color, grow in ((0.018, h.boots, 1.0), (0.0, shade(h.boots, 0.55), 1.06)):
        rows = [((at + math.copysign(0.01, x), y, low_z + (up_z if low_z else 0.013)), (w * grow, 0, 0),
                 (0, 0, up_z if low_z else 0.013), {foot: 1}) for y, w, up_z in toes]  # fmt: skip
        skin.loft(rows, color, 8, square=0.8)


# ---- Head ----

MOUTH_Z = 1.548
COLUMNS = 24
ROWS = [1.462, 1.472, 1.488, 1.508, 1.53, MOUTH_Z, MOUTH_Z, 1.566, 1.59, 1.616, 1.642, 1.668, 1.69, 1.715, 1.74, 1.762,
        1.778, 1.785]  # fmt: skip
SPLIT = ROWS.index(MOUTH_Z)


def head_point(h, z, a, grow=0.0):
    """The surface of the head: `a` is the angle around it, 0 in front, growing to its left."""
    up = (z - 1.6235) / 0.1615
    r = max(0.0, 1 - abs(up) ** 2.5) ** 0.45
    facing = math.cos(a)
    front = max(0.0, facing)
    lower = max(0.0, min(1.0, (1.6 - z) / 0.12))
    half = 0.112 * (1 - lower * (0.32 - 0.34 * h.jaw)) * (1 + 0.1 * h.fat * lower)
    deep = 0.122 if facing > 0 else 0.128 * (1 - 0.35 * lower)
    out = 0.03 * h.chin * bump(z - 1.492, 0.022) * front**6
    out += 0.02 * h.brow * bump(z - 1.688, 0.014) * front**2
    out -= 0.016 * bump(z - 1.648, 0.022) * bump(abs(a) - 0.42, 0.25)
    out += 0.012 * bump(z - MOUTH_Z, 0.026) * front**5
    fleshy = (h.cheeks - 0.35) * 0.05 + h.fat * 0.016
    out += fleshy * bump(z - 1.578, 0.032) * bump(abs(a) - 0.78, 0.38)
    x = math.sin(a) * (half * r + max(0, out) * 0.6 + grow)
    return Vector((x, -facing * (deep * r + grow) - out * front, z + grow * up * 0.8))


def jaw_share(h, z, a, lower_lip):
    """How much of a point belongs to the lower jaw."""
    if z > MOUTH_Z or (z == MOUTH_Z and not lower_lip):
        return 0.0
    front = max(0.0, math.cos(a * 0.82))
    corner = 1.0 if z < MOUTH_Z - 0.03 else 1 - 0.5 * min(1, abs(a) / mouth_angle(h))
    return min(1, front**0.7 * 1.25) * corner * min(1, (z - 1.455) / 0.02)


def mouth_angle(h):
    return 2 * math.pi / COLUMNS * (3 if h.mouth > 0.35 else 2)


def head(skin, h, rng):
    angles = [2 * math.pi * i / COLUMNS for i in range(COLUMNS)]
    signed = [a if a <= math.pi else a - 2 * math.pi for a in angles]
    span = mouth_angle(h)

    def weights(z, a, lower_lip=False):
        return mix("head", "jaw", jaw_share(h, z, a, lower_lip))

    rows = []
    for j, z in enumerate(ROWS):
        if j == SPLIT + 1:
            # Two rows in one place: apart where the mouth is, the same points elsewhere.
            rows.append([skin.point(head_point(h, z, a), weights(z, a)) if abs(a) < span - 0.01 else rows[-1][i]
                         for i, a in enumerate(signed)])  # fmt: skip
        else:
            rows.append([skin.point(head_point(h, z, a), weights(z, a, j == SPLIT)) for a in signed])
    lip = flushed(shade(h.skin, 0.9), 0.38)
    stubble = blend(h.skin, h.hair_color, 0.42)
    flush = flushed(h.skin, 0.22)

    colors = {}
    for j, row in enumerate(rows):
        for i, vert in enumerate(row):
            a, z = abs(signed[i]), ROWS[j]
            tone = blend(h.skin, flush, bump(z - 1.585, 0.028) * bump(a - 0.75, 0.35))
            tone = blend(tone, shade(h.skin, 0.8), 0.5 * bump(z - 1.63, 0.014) * bump(a - 0.42, 0.25))
            if h.beard == "stubble" and a < 1.7:
                tone = blend(tone, stubble, min(1, max(0, (1.592 - z) / 0.02)))
            if z == MOUTH_Z and a < span + 0.01:
                tone = lip
            colors[vert] = tone
    skin.grid(rows, colors, caps=(True, True))
    inside_mouth(skin, h, rng, span)
    eyes(skin, h, rng)
    nose(skin, h, rng)
    for x in (1, -1):
        big = 0.6 + 0.9 * h.ears
        skin.ball((x * (0.112 + 0.012 * big), 0.012, 1.625), (0.017 * big, 0.024 * big, 0.04 * big), h.skin, {"head": 1}, 7, 4)
        skin.ball((x * (0.119 + 0.02 * big), 0.004, 1.627), (0.008 * big, 0.012 * big, 0.024 * big), flush, {"head": 1}, 5, 3)
    for _ in range(h.warts):
        a, z = rng.uniform(-1.3, 1.3), rng.uniform(1.5, 1.7)
        size = rng.uniform(0.006, 0.013)
        skin.ball(head_point(h, z, a), (size, size, size), shade(blend(h.skin, "#8a4a3a", 0.35), 0.95), weights(z, a), 5, 3)


def inside_mouth(skin, h, rng, span):
    skin.ball((0, -0.045, MOUTH_Z - 0.004), (0.07, 0.066, 0.05), "#3a0d10", mix("head", "jaw", 0.45), 10, 6)
    skin.tube([(0, -0.02, 1.525), (0, -0.07, 1.532), (0, -0.108, 1.53)], [0.022, 0.026, 0.014], "#c4545a", {"jaw": 1}, 7, flat=0.45)
    gaps = set(rng.sample(range(10), min(9, h.missing_teeth)))
    for i in range(10):
        if i in gaps:
            continue
        upper, place = i < 5, (i % 5) - 2
        a = place * span * 0.3
        foot = head_point(h, MOUTH_Z, a, -0.02)
        z = MOUTH_Z + (0.012 if upper else -0.014)
        long = rng.uniform(0.007, 0.011)
        color = rng.choice(["#e8dcb0", "#d8c480", "#efe6c8"])
        lean = rng.uniform(-0.003, 0.003)
        skin.loft([((foot.x + dx, foot.y, z + dz), (0.0085, 0, 0), (0, 0.004, 0), {"head" if upper else "jaw": 1})
                   for dx, dz in (((0, 0.012), (lean, -long)) if upper else ((0, -0.012), (lean, long)))], color, 4, smooth=False)  # fmt: skip


def eyes(skin, h, rng):
    temper = rng.uniform(-0.013, 0.009)  # from worried to angry
    size = 0.024 + 0.014 * h.eyes
    for x in (1, -1):
        at = Vector((x * (0.043 + size * 0.12), -0.085 - 0.004 * h.eyes, 1.65))
        # The poles look forward: pupil, iris and white are rings around them.
        rings = 9

        def color(row, _column):
            return "#0c0a0a" if row == 0 else h.iris if row == 1 else "#f4efe2" if row < 8 else "#d8a8a0"

        rows = []
        for j in range(rings + 1):
            t = [0.0, 0.2, 0.42, 0.7, 1.0, 1.35, 1.7, 2.1, 2.6, 3.1][j]
            rows.append([skin.point(at + Vector((math.cos(b) * math.sin(t), -math.cos(t), math.sin(b) * math.sin(t))) * size,
                                    {"eyes": 1}) for b in (2 * math.pi * i / 10 for i in range(10))])  # fmt: skip
        skin.grid(rows, color)
        # Lids turn around the middle of the eye.
        for top, start, end in ((True, -0.5, 1.15 - h.lids * 1.25), (False, 2.45, 1.75 + (1 - h.lids) * 0.25)):
            shell = []
            for j in range(5):
                t = start + (end - start) * j / 4
                row = []
                for i in range(7):
                    b = -1.45 + 2.9 * i / 6
                    ring = Vector((math.sin(b), -math.cos(b) * math.sin(t), math.cos(b) * math.cos(t)))
                    row.append(skin.point(at + ring * (size * 1.13), {"lids": 1} if top else {"head": 1}))
                shell.append(row)
            skin.grid(shell, shade(h.skin, 0.9), closed=False)
        thick = 0.006 + 0.011 * h.brow
        path = [(x * 0.014, -0.128 - 0.02 * h.brow, 1.697 - temper), (x * 0.045, -0.13 - 0.018 * h.brow, 1.703),
                (x * 0.085, -0.094 - 0.01 * h.brow, 1.692 + temper * 0.6)]  # fmt: skip
        skin.tube(path, [thick, thick * 1.1, thick * 0.4], h.hair_color, {"head": 1}, 5)


def nose(skin, h, rng):
    long, wide = 0.02 + 0.055 * h.nose, 0.014 + 0.018 * h.nose_width
    crooked = rng.uniform(-0.01, 0.01)
    red = flushed(h.skin, 0.32)
    base = -0.115
    rings = [
        (1.685, base - 0.004, 0.009, 0.01),
        (1.655, base - 0.3 * long, 0.011, 0.014),
        (1.62, base - 0.72 * long, wide * 0.8, 0.018),
        (1.598, base - long, wide * 1.12, 0.022),
        (1.58, base - 0.75 * long, wide * 0.95, 0.018),
        (1.572, base - 0.2 * long, wide * 0.5, 0.01),
    ]
    skin.loft([((crooked * i / 3 if i < 4 else crooked, y, z), (w, 0, 0), (0, d, 0), {"head": 1})
               for i, (z, y, w, d) in enumerate(rings)], lambda row, _c: red if row >= 2 else h.skin, 8)  # fmt: skip
    for x in (1, -1):
        skin.ball((crooked + x * wide * 0.95, base - 0.55 * long, 1.585), (wide * 0.5, 0.013, 0.011), red, {"head": 1}, 6, 3)


def hair(skin, h, rng):
    """A second skin over the parts of the head where hair grows."""
    if h.hair != "none":
        crown = h.hair != "fringe"
        rows = []
        for j, z in enumerate(ROWS[4:]):
            row = []
            for i in range(COLUMNS + 1):
                a = 2 * math.pi * i / COLUMNS
                rough = 0.012 + 0.008 * rng.random() if i % COLUMNS else 0.014
                row.append(skin.point(head_point(h, z, a, rough), {"head": 1}))
            rows.append(row)
        for j in range(len(rows) - 1):
            z = (ROWS[4 + j] + ROWS[5 + j]) / 2
            for i in range(COLUMNS):
                a = abs(((i + 0.5) * 2 * math.pi / COLUMNS + math.pi) % (2 * math.pi) - math.pi)
                line = 1.715 if a < 0.8 else 1.66 if a < 1.35 else 1.57
                if z < line or (not crown and z > 1.7) or (z == MOUTH_Z):
                    continue
                shine = shade(h.hair_color, 1.06 if (i + j) % 3 == 0 else 1)
                skin.face([rows[j][i], rows[j][i + 1], rows[j + 1][i + 1], rows[j + 1][i]], shine)
        if crown:
            skin.face(rows[-1][:-1], h.hair_color)
    if h.hair == "long":
        low = [((x * 0.062, 0.075, 1.6), (x * 0.082, 0.09, 1.5), (x * 0.08, 0.1, 1.38), (x * 0.07, 0.1, 1.3)) for x in (1, 0, -1)]
        for path in low:
            skin.tube(path, [0.05, 0.05, 0.042, 0.015], h.hair_color, {"head": 1}, 7, flat=0.7)
    elif h.hair == "bun":
        skin.ball((0, 0.145, 1.7), (0.05, 0.045, 0.05), h.hair_color, {"head": 1}, 8, 5)
    elif h.hair == "braids":
        for x in (1, -1):
            path = [(x * (0.1 + 0.02 * math.sin(i)), 0.04 - 0.012 * i, 1.58 - 0.055 * i) for i in range(6)]
            skin.tube(path, [0.026, 0.03, 0.022, 0.029, 0.021, 0.012], h.hair_color, {"head": 1}, 6)
            skin.ball((path[4][0], path[4][1], path[4][2] - 0.02), (0.02, 0.02, 0.01), "#c23b3b", {"head": 1}, 6, 3)

    if h.beard in ("full", "long"):
        rows = []
        length = 0.045 if h.beard == "full" else 0.19
        for z in ROWS[1:SPLIT] + [MOUTH_Z - 0.006, 1.575, 1.61]:
            row = []
            for i in range(15):
                a = -1.62 + 3.24 * i / 14
                at = head_point(h, z, a, 0.016 + 0.01 * rng.random())
                hang = max(0, 1 - (z - 1.472) / 0.07) * max(0, math.cos(a)) ** 1.5
                at.z -= hang * length * (0.85 + 0.3 * rng.random())
                at.y -= hang * 0.02
                row.append(skin.point(at, mix("head", "jaw", jaw_share(h, min(z, MOUTH_Z), a, True) if z < 1.57 else 0)))
            rows.append(row)
        for j in range(len(rows) - 1):
            for i in range(14):
                # Leaves room for the mouth.
                if j >= len(rows) - 3 and 4 <= i <= 9:
                    continue
                skin.face([rows[j][i], rows[j][i + 1], rows[j + 1][i + 1], rows[j + 1][i]],
                          shade(h.hair_color, 1.05 if (i + j) % 3 == 0 else 0.98))  # fmt: skip
    if h.beard in ("moustache", "full", "long"):
        for x in (1, -1):
            path = [(x * 0.004, -0.142, 1.568), (x * 0.032, -0.138, 1.564), (x * 0.062, -0.112, 1.55), (x * 0.078, -0.098, 1.556)]
            skin.tube(path, [0.013, 0.016, 0.011, 0.003], h.hair_color, {"head": 1}, 6)


def hat(skin, h, rng):
    on = {"head": 1}

    def round_rows(profile, sides=16, wave=0.0, back=0.012):
        rows = []
        for z, r in profile:
            rows.append([skin.point((math.sin(a) * r, back - math.cos(a) * r * 1.1, z + wave * r * math.cos(2 * a + 0.4)), on)
                         for a in (2 * math.pi * i / sides for i in range(sides))])  # fmt: skip
        return rows

    dark = shade(h.hat_color, 0.5)
    if h.hat == "wide":
        tilt = rng.uniform(-0.012, 0.012)
        skin.grid(round_rows([(1.722, 0.13), (1.715 + tilt, 0.2), (1.735, 0.255)], wave=0.11), h.hat_color)
        skin.grid(round_rows([(1.72, 0.131), (1.752, 0.127)]), dark)
        skin.grid(round_rows([(1.75, 0.126), (1.82, 0.118), (1.87, 0.098), (1.862, 0.05)]), h.hat_color, caps=(False, True))
    elif h.hat == "top":
        skin.grid(round_rows([(1.728, 0.12), (1.724, 0.19)], wave=0.08), h.hat_color)
        skin.grid(round_rows([(1.725, 0.127), (1.76, 0.126)]), "#8a2a22")
        skin.grid(round_rows([(1.758, 0.125), (1.86, 0.118), (1.99, 0.135)]), h.hat_color, caps=(False, True))
    elif h.hat == "cap":
        skin.grid(round_rows([(1.712, 0.127), (1.745, 0.138), (1.795, 0.118), (1.812, 0.04)]), h.hat_color, caps=(False, True))
        rows = [[skin.point((math.sin(a) * r, 0.012 - math.cos(a) * r * 1.12, z), on) for a in (-0.95 + 1.9 * i / 8 for i in range(9))]
                for z, r in ((1.722, 0.122), (1.705, 0.185))]  # fmt: skip
        skin.grid(rows, dark, closed=False)
    elif h.hat == "coonskin":
        fur = lambda row, column: ["#6e5a45", "#7d6850", "#5e4c3a"][(row * 2 + column) % 3]  # noqa: E731
        skin.grid(round_rows([(1.7, 0.133), (1.74, 0.147), (1.8, 0.136), (1.84, 0.09)]), fur, caps=(False, True))
        path = [(0.05, 0.135 + 0.012 * i, 1.74 - 0.05 * i) for i in range(7)]
        bands = lambda row, _column: "#2e241c" if row % 2 else "#9a8262"  # noqa: E731
        skin.tube(path, [0.02, 0.036, 0.04, 0.042, 0.04, 0.034, 0.01], bands, on, 7)
    elif h.hat == "bonnet":
        rows = []
        for z_scale, y, r in ((0.35, 0.165, 0.06), (0.8, 0.13, 0.125), (1.0, 0.04, 0.15), (1.0, -0.05, 0.155), (1.18, -0.14, 0.185)):
            rows.append([skin.point((math.sin(a) * r, y, 1.655 + math.cos(a) * r * (0.9 + 0.12 * z_scale)), on)
                         for a in (-2.25 + 4.5 * i / 14 for i in range(15))])  # fmt: skip
        skin.grid(rows, lambda row, column: shade(h.hat_color, 0.9 if column % 2 and row > 1 else 1), closed=False)
        skin.tube([(0.115, -0.05, 1.55), (0.05, -0.1, 1.462), (-0.05, -0.1, 1.462), (-0.115, -0.05, 1.55)],
                  [0.007] * 4, h.hat_color, on, 4)  # fmt: skip


def mask(skin, h):
    rows = []
    for z in (1.45, 1.49, 1.53, 1.57, 1.605):
        hang = 0.02 if z < 1.5 else 0
        rows.append([skin.point(head_point(h, max(z, 1.472), a, 0.022) + Vector((0, -hang, z - max(z, 1.472) - hang * 2)),
                                mix("head", "jaw", 0.5 * jaw_share(h, z, a, True)))
                     for a in (2 * math.pi * i / COLUMNS for i in range(COLUMNS))])  # fmt: skip
    skin.grid(rows, lambda row, column: shade(h.mask, 0.85 if (row + column) % 5 == 0 else 1))


def build(human, name="Human"):
    """Makes the model in the current scene. Returns the armature, for `motions`."""
    rng = random.Random(human.seed)
    skin = Skin()
    torso(skin, human, rng)
    if human.skirt:
        skirt(skin, human)
    for side, x in (("L", 1), ("R", -1)):
        arm(skin, human, side, x)
        leg(skin, human, side, x, rng)
    skin.about, skin.scale = Vector(HEAD_PIVOT), human.head
    head(skin, human, rng)
    hair(skin, human, rng)
    hat(skin, human, rng)
    if human.mask:
        mask(skin, human)
    skin.scale = 1.0
    return rig(skin.build(name, human.height / HEIGHT), joints_of(human))


def generate(human, path):
    """One human in a file of their own, without clips."""
    reset()
    build(human)
    export(path)
