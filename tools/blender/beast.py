"""Generates rigged animals with four legs: a skinned mesh with a face, a skeleton and clips.

A `Beast` is a list of rings for each part of the body, in metres, facing -Y. The head has its own
frame: `d` is the way from the joint of the neck to the nose, before `droop` tilts it down.

All have the same bones: body, chest, neck, head, jaw, tongue, two eyelids, two ears, two for the tail, and
four in each leg. In a front leg they turn at shoulder, elbow, knee and fetlock, in a hind leg at
hip, stifle, hock and fetlock. The clips say where the feet are, and `Beast.pose` finds the angles,
so that nothing slides. Head and legs are skins of their own that end inside the next one, for
`sever` in the engine.
"""

import cmath
import math
import random
from collections.abc import Callable
from dataclasses import dataclass, field

import bmesh
import numpy as np
from mathutils import Matrix, Vector, noise
from modeling import animate, rig
from skin import Skin, blend, mix, shade

SIDES = {"L": 1, "R": -1}
FEET = ("FL", "FR", "BL", "BR")
JOINTS = ("leg", "shin", "foot", "toe")


@dataclass
class Leg:
    x: float
    joints: list
    """(y, z) of the four joints and of the tip of the foot."""
    thick: float
    slim: float = 1.0
    """The lower half, compared to the upper."""


@dataclass
class Eye:
    x: float
    d: float
    z: float
    size: float
    outward: float = 60
    """Degrees: 0 looks ahead, 90 to the side."""
    iris: str = "#3a2415"
    pupil: float = 0.5
    lids: float = 0.3
    """How sleepy: 0 is wide awake, 1 is asleep."""


@dataclass
class Beast:
    trunk: list
    """(y, middle, half width, half height), from the rump to the breast."""
    neck: list
    """The same, up to inside the head."""
    pivot: tuple
    """(y, z) where the head turns."""
    head: list
    """(d, z, half width, half height), from the back of the skull to the nose."""
    jaw: list
    front: Leg
    hind: Leg
    eye: Eye
    paint: Callable
    """The colour of the coat at a place."""
    face: Callable
    """The same for the head, at (x, -d, z)."""
    droop: float = 20
    head_size: float = 1.0
    ear: dict = field(default_factory=dict)
    tail: list = field(default_factory=list)
    """(y, z, radius)"""
    tail_paint: Callable | None = None
    nose: tuple = (0.03, 0.02, 0.02)
    nose_color: str = "#1a1412"
    foot: str = "hoof"
    foot_color: str = "#241a14"
    fangs: float = 0.0
    square: float = 0.9
    extras: Callable | None = None
    """Adds horns and fur: called with (beast, skin, rng)."""
    head_extras: Callable | None = None
    """The same in the frame of the head."""
    seed: int = 1

    # ---- Skeleton ----

    @property
    def middle(self):
        """Where body and chest turn."""
        ys = [ring[0] for ring in self.trunk]
        y = (self.front.joints[0][0] + self.hind.joints[0][0]) / 2
        near = min(self.trunk, key=lambda ring: abs(ring[0] - y))
        assert ys == sorted(ys, reverse=True), "The trunk goes from the rump to the breast"
        return y, near[1]

    def leg(self, name):
        return self.front if name[0] == "F" else self.hind

    def in_head(self, x, d, z):
        """From the frame of the head to the world."""
        y, up = self.pivot
        turned = complex(-d, z) * self.head_size * cmath.exp(1j * math.radians(self.droop))
        return x * self.head_size, y + turned.real, up + turned.imag

    def bones(self):
        y, z = self.middle
        root = self.neck[0]
        result = {
            "body": (None, (0, y, z)),
            "chest": ("body", (0, y - 0.02, z)),
            "neck": ("chest", (0, root[0], root[1])),
            "head": ("neck", (0, *self.pivot)),
            "jaw": ("head", self.in_head(0, self.jaw[0][0], self.jaw[0][1] + 0.01)),
            "tongue": ("jaw", self.in_head(0, self.jaw[0][0] + 0.02, self.jaw[0][1] + 0.02)),
            "tail": ("body", (0, *self.tail[0][:2])),
            "tip": ("tail", (0, *self.tail[len(self.tail) // 2][:2])),
        }
        for side, x in SIDES.items():
            at = self.ear["at"]
            result[f"lid_{side}"] = ("head", self.in_head(x * self.eye.x, self.eye.d, self.eye.z))
            result[f"ear_{side}"] = ("head", self.in_head(x * at[0], at[1], at[2]))
        for name in FEET:
            leg, x = self.leg(name), SIDES[name[1]]
            parent = "chest" if name[0] == "F" else "body"
            for bone, joint in zip(JOINTS, leg.joints):
                result[f"{bone}_{name}"] = (parent, (x * leg.x, *joint))
                parent = f"{bone}_{name}"
        return result

    # ---- Poses ----

    def pose(self, body=0.0, chest=0.0, up=0.0, ahead=0.0, feet=None, **turns):
        """A pose that keeps the feet where they are, or moved by `feet`: from name to
        (ahead, up, degrees that the toes hang back). None lets go of a leg. `lids` closes the eyes
        by so many degrees."""
        feet = feet or {}
        turns.update(self.blink(turns.pop("lids", 0)))
        y, z = self.middle
        root = complex(y, z)
        shift = complex(-ahead, up)
        lean, bend = cmath.exp(1j * math.radians(body)), cmath.exp(1j * math.radians(chest))
        result = {"body": (body, 0, 0), "chest": (chest, 0, 0), "move": (0, up, ahead), **turns}
        for name in FEET:
            goal = feet.get(name, (0, 0, 0))
            if goal is None:
                continue
            points = [complex(*joint) for joint in self.leg(name).joints]
            if name[0] == "F":
                hinge = root - 0.02
                start = root + shift + (hinge - root) * lean + (points[0] - hinge) * lean * bend
                base = math.radians(body + chest)
            else:
                start = root + shift + (points[0] - root) * lean
                base = math.radians(body)
            target = points[-1] + complex(-goal[0], goal[1])
            angles = reach(points, start, base, target, math.radians(goal[2]), name[0] == "F")
            for bone, angle in zip(JOINTS, angles):
                result.setdefault(f"{bone}_{name}", (math.degrees(angle), 0, 0))
        return result

    def blink(self, angle):
        """Lids turn around the eye, which looks to the side."""
        a, result = math.radians(self.eye.outward), {}
        for side, x in SIDES.items():
            axis = Vector((math.cos(a), 0, -x * math.sin(a)))
            turn = Matrix.Rotation(math.radians(angle), 3, axis).to_euler("XYZ")
            result[f"lid_{side}"] = tuple(math.degrees(t) for t in turn)
        return result

    def gait(self, phases, length, lift, stance, move, samples):
        """Keys for a clip in which the ground passes `length` under each foot while it stands.
        `move` gives the rest of the pose at a time from 0 to 1."""
        keys = []
        for i in range(samples):
            t = i / samples
            feet = {}
            for name, phase in phases.items():
                u = (t + phase) % 1
                if u < stance:
                    feet[name] = (length * (0.5 - u / stance), 0, max(0, u / stance - 0.75) * 90)
                else:
                    v = (u - stance) / (1 - stance)
                    smooth = v * v * (3 - 2 * v)
                    high = lift * math.sin(math.pi * v) ** 0.8 * (0.8 if name[0] == "B" else 1)
                    feet[name] = (length * (smooth - 0.5), high, 22 + 60 * math.sin(math.pi * min(1, v * 1.35)) - 26 * v)
            keys.append((t, self.pose(feet=feet, **move(t))))
        return keys

    # ---- Model ----

    def build(self, name="Beast"):
        """Makes the model in the current scene. Returns the armature, for `clip`."""
        rng = random.Random(self.seed)
        bones = self.bones()
        skin = Skin(bones)
        coat = Painted(self.paint)
        middle = self.middle[0]
        reach_ = 0.35 * (self.hind.joints[0][0] - self.front.joints[0][0])
        skin.loft([((0, y, z), (w, 0, 0), (0, 0, h), mix("body", "chest", (middle - y) / reach_ + 0.5))
                   for y, z, w, h in self.trunk], coat, 16, square=self.square)  # fmt: skip
        count = len(self.neck) - 1
        rings = across([ring[:2] for ring in self.neck], [ring[2:] for ring in self.neck])
        shares = [mix("chest", "neck", 0.35 + 1.3 * i / count) for i in range(count)] + [{"neck": 0.4, "head": 0.6}]
        skin.loft([(*ring, share) for ring, share in zip(rings, shares)], coat, 14)
        for foot in FEET:
            self._leg(skin, foot, coat)
        self._tail(skin)
        if self.extras:
            self.extras(self, skin, rng)
        before = set(skin.mesh.verts)
        self._head(skin, rng)
        if self.head_extras:
            self.head_extras(self, skin, rng)
        turn = Matrix.Rotation(math.radians(self.droop), 4, "X") @ Matrix.Scale(self.head_size, 4)
        fresh = [vert for vert in skin.mesh.verts if vert not in before]
        bmesh.ops.transform(skin.mesh, matrix=Matrix.Translation((0, *self.pivot)) @ turn, verts=fresh)
        return rig(skin.build(name, 1), bones)

    def _leg(self, skin, name, coat):
        leg, sign = self.leg(name), SIDES[name[1]]
        a, b, c, d, toe = (Vector(joint) for joint in leg.joints)
        up, low, foot, tip = (f"{bone}_{name}" for bone in JOINTS)
        trunk = "chest" if name[0] == "F" else "body"
        t, s = leg.thick, leg.thick * leg.slim
        back = 1.25 if name[0] == "B" else 1.0
        rows = [
            # Where, half width, half depth, how far in, weights.
            (a + (a - b) * 0.55, 0.3 * t, 0.7 * t * back, 0.55, {trunk: 0.8, up: 0.2}),
            (a + (a - b) * 0.2, 0.75 * t, 1.35 * t * back, 0.3, {trunk: 0.5, up: 0.5}),
            (a.lerp(b, 0.25), 0.95 * t, 1.5 * t * back, 0.12, {trunk: 0.1, up: 0.9}),
            (a.lerp(b, 0.65), 0.92 * t, 1.25 * t * back, 0, {up: 1}),
            (b, 0.78 * t, 0.95 * t * back, 0, mix(up, low, 0.5)),
            (b.lerp(c, 0.35), 0.66 * t, 0.74 * t, 0, {low: 1}),
            (b.lerp(c, 0.78), 0.5 * s, 0.52 * s, 0, {low: 1}),
            (c, 0.5 * s, 0.58 * s, 0, mix(low, foot, 0.5)),
            (c.lerp(d, 0.25), 0.4 * s, 0.44 * s, 0, {foot: 1}),
            (c.lerp(d, 0.75), 0.36 * s, 0.38 * s, 0, {foot: 1}),
            (d, 0.43 * s, 0.46 * s, 0, mix(foot, tip, 0.5)),
            (d.lerp(toe, 0.45), 0.4 * s, 0.42 * s, 0, {tip: 1}),
        ]
        rings = across([row[0] for row in rows], [row[1:3] for row in rows])
        shift = [Vector((sign * (leg.x - inward * t), 0, 0)) for *_, inward, _ in rows]
        skin.loft([(at + by, side, along, row[4]) for (at, side, along), by, row in zip(rings, shift, rows)], coat, 10)
        x = sign * leg.x
        high = d.y - toe.y
        if self.foot == "hoof":
            for half in (1, -1):
                skin.loft([((x + half * 0.22 * s, d.x + (toe.x - d.x) * f, z), (0.24 * s * g, 0, 0), (0, 0.5 * s * g, 0), {tip: 1})
                           for f, z, g in ((0.45, high * 0.62, 0.9), (0.8, high * 0.3, 1.12), (0.95, 0, 1.3))],
                          self.foot_color, 7)  # fmt: skip
                # Dew claws.
                skin.ball((x + half * 0.3 * s, d.x + 0.36 * s, d.y), (0.12 * s, 0.12 * s, 0.17 * s), self.foot_color, {tip: 1}, 5, 3)
        else:
            long = abs(d.x - toe.x)
            pad = high * 0.9
            fur = Painted(lambda p: shade(self.paint(p), 0.9))
            skin.loft([((x, y, z), (w * s, 0, 0), (0, 0, h), {tip: 1}) for y, z, w, h in (
                (d.x + 0.42 * s, pad * 0.62, 0.3, pad * 0.5), (d.x + 0.2 * s, pad * 0.6, 0.56, pad * 0.6),
                (d.x - long * 0.45, pad * 0.52, 0.68, pad * 0.52), (d.x - long * 0.75, pad * 0.4, 0.6, pad * 0.4))], fur, 9)  # fmt: skip
            for i in range(4):
                off = i - 1.5
                y = toe.x + 0.16 * s * abs(off) ** 1.5
                at = (x + off * 0.36 * s, y + 0.12 * s, pad * 0.36)
                skin.ball(at, (0.22 * s, 0.36 * s, pad * 0.36), fur, {tip: 1}, 7, 4)
                claw = [(at[0], y - 0.16 * s, pad * 0.42), (at[0], y - 0.36 * s, pad * 0.36), (at[0], y - 0.5 * s, 0.004)]
                skin.tube(claw, [0.075 * s, 0.06 * s, 0.008 * s], self.foot_color, {tip: 1}, 5)

    def _tail(self, skin):
        count = len(self.tail) - 1
        path = [(0, y, z) for y, z, _ in self.tail]
        weights = [mix("tail", "tip", 2.4 * i / count - 0.7) for i in range(count + 1)]
        skin.tube(path, [r for *_, r in self.tail], Painted(self.tail_paint or self.paint), weights, 8)

    def _head(self, skin, rng):
        on, chin = {"head": 1}, {"jaw": 1}
        fur = Painted(self.face)
        skin.loft([((0, -d, z), (w, 0, 0), (0, 0, h), on) for d, z, w, h in self.head], fur, 16, square=0.92)
        skin.loft([((0, -d, z), (w, 0, 0), (0, 0, h), chin) for d, z, w, h in self.jaw], fur, 10)
        # What shows when the mouth opens: a roof, the floor and a tongue.
        first, last = self.jaw[0][0] + 0.02, self.jaw[-1][0]
        long = last - first

        def over(d):
            """Half the width and the upper side of the jaw."""
            return [float(np.interp(d, [r[0] for r in self.jaw], [f(r) for r in self.jaw]))
                    for f in (lambda r: r[2], lambda r: r[1] + r[3])]  # fmt: skip

        for lift, bone, color in ((0.004, on, "#6a1f26"), (0.0, chin, "#4a1118")):
            rings = []
            for i in range(5):
                w, z = over(first + long * (0.05 + 0.9 * i / 4))
                rings.append(((0, -(first + long * (0.05 + 0.9 * i / 4)), z + lift), (w * 0.82, 0, 0), (0, 0, 0.005), bone))
            skin.loft(rings, color, 8)
        rings = []
        for i in range(6):
            f = i / 5
            w, z = over(first + long * 0.95 * f)
            wide = w * (0.62 if f < 0.95 else 0.3)
            rings.append(((0, -(first + long * 0.97 * f), z + 0.004), (wide, 0, 0), (0, 0, 0.006 + 0.02 * w), {"tongue": 1}))
        skin.loft(rings, "#d0606a", 8)
        self._teeth(skin, over, first, long)
        self._eyes(skin)
        d, z, _, h = self.head[-1]
        wide, deep, high = self.nose
        front = -d + deep * 0.1
        skin.ball((0, front, z + h * 0.5), (wide, deep, high), self.nose_color, on, 10, 5)
        for x in (1, -1):
            skin.ball((x * wide * 0.52, front - deep * 0.72, z + h * 0.5), (wide * 0.26, deep * 0.4, high * 0.42), "#050303", on, 6, 3)
        for side, x in SIDES.items():
            self._ear(skin, side, x)

    def _teeth(self, skin, over, first, long):
        on, chin = {"head": 1}, {"jaw": 1}
        if self.fangs:
            f = self.fangs
            for x in (1, -1):
                for at, size in ((0.93, 1.0), (0.78, 0.42), (0.66, 0.5), (0.54, 0.5)):
                    d = first + long * at
                    w, z = over(d)
                    skin.tube([(x * w * 0.92, -d, z + 0.012), (x * w * 0.95, -d - 0.1 * f, z - f * size * 0.5), (x * w * 0.9, -d + 0.05 * f, z - f * size)],
                              [f * 0.24 * size ** 0.5, f * 0.17 * size**0.5, 0.001], "#efe6c8", on, 5)  # fmt: skip
                    d += 0.32 * f
                    w, z = over(min(d, first + long * 0.97))
                    skin.tube([(x * w * 0.72, -d, z - 0.01), (x * w * 0.76, -d, z + f * size * 0.7)],
                              [f * 0.2 * size**0.5, 0.001], "#e4d8b0", chin, 5)  # fmt: skip
        else:
            # Grazers: a row of blunt ones below.
            d = first + long * 0.94
            w, z = over(d)
            for i in range(4):
                x = (i - 1.5) * w * 0.42
                skin.ball((x, -d, z + 0.004), (w * 0.2, w * 0.14, w * 0.34), "#e0d3a4", chin, 5, 3)

    def _eyes(self, skin):
        eye = self.eye
        for name, x in SIDES.items():
            at = Vector((x * eye.x, -eye.d, eye.z))
            a = math.radians(eye.outward)
            look = Vector((x * math.sin(a), -math.cos(a), 0.08)).normalized()
            side = look.cross(Vector((0, 0, 1))).normalized()
            top = side.cross(look)
            bends = [0.0, eye.pupil, 0.95, 1.12, 1.5, 2.1, 3.1]
            tones = ["#0a0808", eye.iris, "#e9e0cc", "#e9e0cc", "#d8a8a0", "#d8a8a0"]
            rows = [[skin.point(at + (look * math.cos(t) + (side * math.cos(b) + top * math.sin(b)) * math.sin(t)) * eye.size, {"head": 1})
                     for b in (2 * math.pi * i / 10 for i in range(10))] for t in bends]  # fmt: skip
            skin.grid(rows, lambda row, _column, tones=tones: tones[row])
            glint = at + (look + top * 0.42 - side * 0.3 * x).normalized() * eye.size * 0.98
            skin.ball(glint, (eye.size * 0.14,) * 3, "#ffffff", {"head": 1}, 5, 3)
            fur = shade(self.face(at), 0.72)
            for upper, start, end in ((True, -0.7, 1.1 - eye.lids * 1.2), (False, 2.7, 2.0 - eye.lids * 0.2)):
                shell = []
                for j in range(5):
                    t = start + (end - start) * j / 4
                    shell.append([skin.point(at + (look * math.cos(b) * math.sin(t) + top * math.cos(b) * math.cos(t) - side * math.sin(b)) * eye.size * 1.13,
                                             {f"lid_{name}": 1} if upper else {"head": 1})
                                  for b in (-1.5 + 3 * i / 8 for i in range(9))])  # fmt: skip
                skin.grid(shell, fur, closed=False)

    def _ear(self, skin, side, x):
        """A cup: `at` and `way` are for the left one, `open` is where it listens to."""
        ear = self.ear
        at, way = Vector((x * ear["at"][0], -ear["at"][1], ear["at"][2])), Vector(ear["way"]).normalized()
        way.x *= x
        towards = Vector(ear.get("open", (0.3, -1, 0)))
        towards.x *= x
        towards = (towards - way * towards.dot(way)).normalized()
        across_ = way.cross(towards).normalized()
        long, wide = ear["long"], ear["wide"]
        profile = ear.get("profile", ((-0.12, 0.5), (0.12, 0.8), (0.4, 1.0), (0.7, 0.78), (0.9, 0.42), (1.0, 0.06)))
        for inner in (False, True):
            rows = []
            for t, w in profile:
                w *= wide * (0.8 if inner else 1)
                row = []
                for i in range(5):
                    b = (i - 2) / 2
                    cup = -0.55 * w * (1 - b * b) + (0.012 * long + 0.05 * wide if inner else 0)
                    row.append(skin.point(at + way * long * t * (0.94 if inner else 1) + across_ * w * b + towards * cup, {f"ear_{side}": 1}))
                rows.append(row)
            skin.grid(rows, ear["inner"] if inner else ear["color"], closed=False)


class Painted(dict):
    """A colour for each point, from a function of its place."""

    def __init__(self, paint):
        super().__init__()
        self.paint = paint

    def __missing__(self, vert):
        self[vert] = self.paint(vert.co)
        return self[vert]


def across(path, sizes):
    """Rings (centre, half axis, other half axis) that stand square on a path of (y, z)."""
    path = [Vector((0, *p)) for p in path]
    rings = []
    for i, (at, (wide, high)) in enumerate(zip(path, sizes)):
        way = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
        rings.append((at, Vector((wide, 0, 0)), Vector((0, -way.z, way.y)) * high))
    return rings


def reach(points, start, base, target, hang, front):
    """Angles of the four joints of a leg that put the tip of the foot on `target`."""
    bones = [b - a for a, b in zip(points, points[1:])]
    lifted = max(0, (target - points[-1]).imag) / abs(points[0] - points[-1])
    # Knees fold back and hocks forward.
    likes = np.array([-1.2, -2.0, 5.0, 0] if front else [-1.5, 2.2, -2.6, 0]) * lifted
    stiff = np.array([0.02, 0.05, 0.09 if front else 0.05, 0.002])
    scale = abs(points[0] - points[-1])

    def miss(angles):
        at, turn = start, base
        for bone, angle in zip(bones, angles):
            turn += angle
            at += bone * cmath.exp(1j * turn)
        gap = (at - target) / scale
        return np.array([gap.real * 4, gap.imag * 4, (turn - hang) * 0.25, *((angles - likes) * stiff)])

    angles = likes.copy()
    for _ in range(25):
        now = miss(angles)
        slope = np.array([(miss(angles + step) - now) / 1e-5 for step in np.eye(4) * 1e-5]).T
        angles = angles - np.clip(np.linalg.lstsq(slope, now, rcond=None)[0], -0.5, 0.5)
    return angles


# ---- Fur ----


def tuft(skin, at, way, outward, long, wide, color, weights):
    """A lock of fur: broad where it grows, and lying on what is below."""
    at, way = Vector(at), Vector(way).normalized()
    side = way.cross(outward).normalized() * wide
    root = at - way * long * 0.2
    corners = [skin.point(p, weights) for p in (root - side, root + Vector(outward) * wide * 0.7, root + side)]
    tip = skin.point(at + way * long + Vector(outward) * wide * 0.25, weights)
    middle = skin.point(at - Vector(outward) * wide * 0.4 + way * long * 0.3, weights)
    dark = {**dict.fromkeys((*corners, middle), shade(color, 0.93)), tip: shade(color, 1.08)}
    for a, b in zip(corners, corners[1:]):
        skin.face([a, b, tip], dark)
    skin.face([corners[2], middle, tip], dark)
    skin.face([middle, corners[0], tip], dark)


def shag(skin, rings, rng, amount, way, long, wide, paint, weights, span=(0, 360), grow=1.0):
    """Tufts all over a body of rings like those of the trunk. `span` is the part around it that
    they cover, in degrees from the top."""
    for i in range(amount):
        f = (i + rng.random()) / amount * (len(rings) - 1)
        j = min(int(f), len(rings) - 2)
        y, z, w, h = (p + (q - p) * (f - j) for p, q in zip(rings[j], rings[j + 1]))
        a = math.radians(rng.uniform(*span)) * rng.choice((1, -1))
        outward = Vector((math.sin(a) / w, 0, math.cos(a) / h)).normalized()
        at = Vector((math.sin(a) * w * grow, y, z + math.cos(a) * h * grow))
        flow = Vector(way) + Vector((rng.uniform(-0.25, 0.25), rng.uniform(-0.25, 0.25), 0)) + outward * 0.12
        size = rng.uniform(0.75, 1.25)
        color = shade(paint(at), rng.uniform(0.92, 1.08))
        tuft(skin, at, flow, outward, long * size, wide * size, color, weights(y) if callable(weights) else weights)


def patchy(at, size, salt=0.0):
    """Smooth noise from 0 to 1."""
    return min(1, max(0, 0.5 + 0.9 * noise.noise(Vector(at) / size + Vector((salt, salt * 1.7, 0)))))


# ---- Clips ----


def wave(t, shift=0.0):
    return math.sin(2 * math.pi * (t + shift))


def add_gaits(rig_obj, beast, *, stride, trot=False, heavy=1.0, hop=False):
    """`stride` is how far `walk` gets in its one second. The game has to know it."""
    tall = beast.front.joints[0][1]
    ears = lambda turn: {"ear_L": (turn, 0, 0), "ear_R": (turn, 0, 0)}  # noqa: E731
    if hop:
        gather = lambda t: {"body": 9 * wave(t, 0.55), "chest": -12 * wave(t, 0.5), "up": tall * 0.32 * max(0, wave(t, -0.32)),
                            "neck": (6 * wave(t), 0, 0), **ears(-18 - 10 * wave(t))}  # fmt: skip
        pairs = {"BL": 0, "BR": 0.02, "FL": 0.45, "FR": 0.53}
        animate(rig_obj, "walk", 30, beast.gait(pairs, stride * 0.45, tall * 0.4, 0.45, gather, 15), loop=True)
    else:
        stance = 0.5 if trot else 0.62
        phases = {"BL": 0, "FR": 0.04, "BR": 0.5, "FL": 0.54} if trot else {"BL": 0, "FL": 0.75, "BR": 0.5, "FR": 0.25}

        def step(t):
            return {
                "up": tall * (0.02 if trot else 0.008) * wave(2 * t), "neck": (3 * heavy * wave(2 * t), 0, 0),
                "head": (-2 * heavy * wave(2 * t, 0.1), 0, 0), "tail": (0, 0, 7 * wave(t)), "tip": (0, 0, 9 * wave(t, -0.15)),
                "body": 0.6 * wave(2 * t, 0.2), "chest": 0, **ears(4 * wave(2 * t)),
                "jaw": (1, 0, 0),
            }  # fmt: skip

        animate(rig_obj, "walk", 30, beast.gait(phases, stride * stance, tall * 0.17, stance, step, 15), loop=True)
        gather = lambda t: {  # noqa: E731
            "body": 6 * heavy * wave(t, 0.52), "chest": 8 * wave(t, 0.1) / heavy, "up": tall * 0.07 * wave(t, 0.62),
            "neck": (-9 * wave(t, 0.5) + 4, 0, 0), "head": (5 * wave(t, 0.4), 0, 0), "tail": (-34 + 8 * wave(t), 0, 0),
            "tip": (-14 * wave(t), 0, 0), "jaw": (9 + 4 * wave(t), 0, 0), "tongue": (-4, 0, 0), **ears(38),
        }  # fmt: skip
        pairs = {"BL": 0, "BR": 0.09, "FL": 0.42, "FR": 0.53}
    long = min(tall * 1.35, 1.25)
    animate(rig_obj, "run", 14, beast.gait(pairs, long, tall * 0.3, 0.32, gather, 14), loop=True)


def add_death(rig_obj, beast):
    """Falls over like a table, with its tongue out."""
    _, z, wide, _ = max(beast.trunk, key=lambda ring: ring[2])
    low = wide * 0.93 - beast.middle[1]
    side = {"chest": (0, 0, 0), "neck": (-8, -10, 0), "head": (-16, -8, 0), "jaw": (30, 0, 0), "tongue": (18, -58, 0),
            **beast.blink(-22), "tail": (30, 0, -20), "ear_L": (20, 0, 0), "ear_R": (20, 0, 0)}  # fmt: skip

    def legs(spread, bend):
        return {"leg_FL": (-10, 0, spread), "leg_BL": (12, 0, spread), "leg_FR": (-20, 0, 2), "leg_BR": (4, 0, 2),
                "foot_FL": (bend, 0, 0), "foot_BL": (-bend, 0, 0), "foot_FR": (bend * 2, 0, 0)}  # fmt: skip

    animate(rig_obj, "dead", 22, [
        (0, beast.pose()),
        (0.2, {**beast.pose(up=-0.03 * z), "body": (0, 0, -8), "jaw": (20, 0, 0), **beast.blink(-26), "head": (-14, 0, 0)}),
        (0.55, {**side, **legs(2, 0), "body": (0, 0, 92), "move": (0, low, 0)}),
        (0.7, {**side, **legs(34, 14), "body": (0, 0, 84), "move": (0, low + 0.05 * z, 0), "neck": (-8, 6, 0)}),
        (0.85, {**side, **legs(12, 4), "body": (0, 0, 88), "move": (0, low, 0)}),
        (1, {**side, **legs(17, 8), "body": (0, 0, 87), "move": (0, low, 0)}),
    ])  # fmt: skip


def blended(a, b, t):
    """Between two colours, with `t` cut off at 0 and 1."""
    return blend(a, b, min(1, max(0, t)))
