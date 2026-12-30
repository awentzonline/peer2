"""A realistic head on the same bones as the caricature in `human.py`: one sculpted surface with a
nose and lips, lids that wrap around the eyeballs, painted skin, and hair and beards of single hairs.

Everything here is in centimetres of a real head: x to its left, f to the front, and z upwards from
the chin. `at` turns that into the space that `human.py` builds a head in, where hats fit on it.
The surface is a function of the angle around the head and the height, `Face.surface`; the texture
shows the same two, so that `spot` finds the place in it for any point.
"""

import math
import random
from typing import NamedTuple

import numpy as np
from mathutils import Vector
from skin import blend, bump, curve, mix, shade

SIZE = 0.78
"""Of the head as `human.py` builds it. That of a caricature is 1.18."""
CM = 0.0138
AXIS, AXIS_Z = 0.0123, 1.69
"""The middle of the skull, in the space of `at`."""
EYE = (3.2, 7.05, 11.6)
"""The middle of the left eyeball. The bones of eyes and lids turn around this height and depth."""
BALL = 1.35
NECK_STEPS = (0.15, 0.38, 0.68, 1)
CLOSED = math.radians(62)
"""How far the clips turn the lids to close an eye."""
MOUTH = 5.3
TOP = 22.92
LOWEST = -5.0
"""Where the texture ends. Below the jaw it shows the neck."""
GAZE = {"eyes": 0.3, "head": 0.7}
"""Clips let eyes pop out of the head, which suits caricatures. Here they only bulge."""
# The texture: skin on the left, locks of hair on the right, and a white strip on top.
PIXELS = 1024
FACE_WIDE, HAIR_FROM = 0.75, 0.77
WHITE = (0.875, 0.99)


class Detail(NamedTuple):
    """How finely a head is made."""

    columns: int
    """Around the head."""
    upper: list
    """Heights of the rows from the mouth to the crown."""
    lower: list
    """And from the jaw to the mouth, from 0 to 1."""
    ball: int
    lids: int
    ears: int
    shell: int
    """Columns of the hair."""
    locks: int
    """How many hairs lie on that, and of how many points."""
    points: int
    moustache: int
    beard: int
    wide: float
    """How wide a hair is."""
    ribbons: bool
    """Whether hairs are flat, and beards have a shell below them so that they need fewer."""


# fmt: off
DETAILS = {
    # For crowds.
    "game": Detail(
        80, [5.3, 5.45, 5.65, 5.9, 6.2, 6.5, 6.8, 7.1, 7.35, 7.6, 7.85, 8.1, 8.35, 8.6, 8.9, 9.25, 9.7, 10.2, 10.7, 11.2, 11.7, 12.2, 12.7, 13.2, 13.8, 14.6,
             15.5, 16.5, 17.6, 18.8, 20, 21, 21.8, 22.5, TOP],
        [0, 0.07, 0.18, 0.31, 0.45, 0.59, 0.72, 0.83, 0.92, 1],
        ball=26, lids=32, ears=26, shell=64, locks=1000, points=4, moustache=230, beard=850, wide=1.7, ribbons=True),
    # For close-ups: two to three times as many triangles.
    "full": Detail(
        112, [5.3, 5.45, 5.65, 5.9, 6.2, 6.5, 6.8, 7.1, 7.35, 7.6, 7.85, 8.1, 8.35, 8.6, 8.9, 9.25, 9.7, 10.2, 10.7, 11.2, 11.7, 12.2, 12.7, 13.2, 13.7, 14.3,
              15, 15.7, 16.5, 17.3, 18.2, 19, 19.8, 20.6, 21.3, 21.9, 22.4, 22.75, TOP],
        [0, 0.06, 0.14, 0.24, 0.35, 0.46, 0.57, 0.68, 0.77, 0.85, 0.92, 0.97, 1],
        ball=40, lids=44, ears=44, shell=88, locks=1500, points=5, moustache=330, beard=2300, wide=1.0, ribbons=False),
}
# fmt: on

# Height, half width, front without the nose, back.
SHAPE = [(-1, 4.6, 7.9, 4.0), (0, 5.0, 8.4, 4.6), (1.5, 5.3, 9.1, 5.4), (3.5, 5.75, 9.0, 6.4), (5.3, 6.15, 9.35, 7.2), (7.5, 6.65, 9.4, 8.2), (9.5, 7.0, 9.15, 9.0),
         (11.6, 7.2, 8.95, 9.4), (13.3, 7.4, 9.4, 9.6), (15, 7.55, 9.5, 9.5), (17, 7.5, 9.1, 9.0), (19, 6.8, 7.9, 7.8), (20.6, 5.6, 6.3, 6.3), (21.9, 3.8, 4.2, 4.3),
         (22.6, 2.2, 2.5, 2.6), (23, 0.5, 0.5, 0.5)]  # fmt: skip
HEIGHTS = np.linspace(-1, 23, 241)
TABLE = np.array([curve(SHAPE, z) for z in HEIGHTS])
# The ridge of the nose: height, how far it stands out, half width.
NOSE = [(6.9, 0, 1.2), (7.3, 0.12, 1.2), (7.6, 0.75, 1.15), (7.9, 1.75, 1.1), (8.3, 2.45, 1.05), (8.8, 2.55, 1.0), (9.3, 2.2, 0.92), (10, 1.75, 0.85),
        (10.8, 1.3, 0.78), (11.6, 0.9, 0.78), (12.4, 0.5, 0.95), (13.2, 0.12, 1.3), (14, 0, 1.6)]  # fmt: skip
NOSE_AT = np.linspace(6.9, 14, 143)
NOSE_TABLE = np.array([curve(NOSE, z) for z in NOSE_AT])
HAIRLINE = [(0, 17.3), (0.3, 17.6), (0.6, 17.9), (0.85, 16.6), (1.0, 14.3), (1.2, 12.6), (1.36, 10.4), (1.5, 10.2), (1.62, 12.3), (1.85, 11.5), (2.2, 6.2), (2.5, 3.6), (3.2, 3.0)]
"""Angle and height."""


def at(x, f, z):
    return Vector((x * CM, 0.0123 - f * CM, 1.65 + (z - EYE[2]) * CM))


def hill(distance, width):
    return np.exp(-((distance / width) ** 2))


def smooth(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)


class Face:
    """The surface of a head, for arrays of places."""

    def __init__(self, h, rng, detail):
        self.h = h
        self.detail = detail
        self.crooked = rng.uniform(-0.12, 0.12)
        self.soft = 1 if h.skirt or h.bust else 0
        """Women have finer features."""
        self.mouth = 2.0 + 1.1 * h.mouth - 0.2 * self.soft
        self.eye = EYE[0] + (h.eye_spacing - 0.5) * 0.7
        self.eye_size = 0.88 + 0.24 * h.eyes + 0.06 * self.soft
        self.lips = 0.45 + 1.1 * h.lips + 0.2 * self.soft

    def section(self, z):
        half, front, back = (np.interp(z, HEIGHTS, TABLE[:, i]) for i in range(3))
        h, low = self.h, smooth((8.5 - z) / 5)
        half = half * (1 + low * ((h.jaw - 0.5) * 0.3 + h.fat * 0.08 - 0.06 - 0.09 * self.soft)) * (1 + (h.jaw_corners - 0.5) * 0.12 * hill(z - 3.6, 2))
        return half, front, back

    def base(self, a, z):
        """Without any features: the distance from the axis at angle `a`."""
        half, front, back = self.section(z)
        s, c = np.abs(np.sin(a)), np.cos(a)
        # Faces are flat in front; the more so the squarer the jaw.
        n = np.where(c > 0, 2.3 + 0.9 * (self.h.jaw_corners - 0.5) * hill(z - 2.6, 2.4), 2.05)
        return ((s / half) ** n + (np.abs(c) / np.where(c > 0, front, back)) ** n) ** (-1 / n)

    def angle(self, x, z):
        """Where in front the surface has this x."""
        a = np.clip(np.asarray(x) / 9.0, -1.5, 1.5)
        for _ in range(14):
            a = 0.5 * a + 0.5 * np.arcsin(np.clip(x / self.base(a, z), -1, 1))
        return a

    def features(self, x, z):
        """How much the skin in front is raised."""
        h, ax = self.h, np.abs(x)
        out = 0.3 * (0.4 + 1.2 * h.brow) * (1 - 0.7 * self.soft) * hill(z - 13.2 - 0.12 * ax, 0.75) * hill(ax - 2.6, 2.2)
        # Sockets, deepest next to the nose.
        ex = ax - self.eye
        out -= 0.75 * hill(ex + 0.7, 1.3) * hill(z - 11.75, 1.0) + 0.3 * hill(ex - 0.4, 1.7) * hill(z - 11.5, 1.2)
        out -= 0.13 * hill(z - 10.35 - 0.12 * ex, 0.28) * hill(ex + 0.2, 1.3) * (0.5 + h.wrinkles)
        # Nose, with its wings.
        tip = (h.nose_tip - 0.5) * 1.3
        raised = z - tip * hill(z - 8.2, 1.4)
        ridge = np.interp(raised, NOSE_AT, NOSE_TABLE[:, 0], 0, 0) * (0.72 + 0.62 * h.nose) * (1 - 0.14 * self.soft)
        ridge += (h.nose_bridge - 0.5) * 0.9 * hill(z - 10.7, 0.9)
        wide = np.interp(raised, NOSE_AT, NOSE_TABLE[:, 1]) * (0.7 + 0.6 * h.nose_width) * (1 - 0.12 * self.soft)
        own = x - self.crooked * hill(z - 9.3, 1.8)
        out += ridge * np.exp(-((np.abs(own) / wide) ** 2.3))
        wing = 1.42 * (0.72 + 0.56 * h.nose_width) * (1 - 0.12 * self.soft)
        out += 0.95 * hill(np.abs(own) - wing, 0.42) * hill(raised - 8.05, 0.5)
        out -= 0.55 * hill(np.abs(own) - wing * 0.5, 0.33) * hill(raised - 7.62, 0.2)
        # From the nose to the corners of the mouth, and the cheek that hangs over it.
        fold = 1.95 + (8.4 - z) * 0.42
        span = smooth((8.7 - z) / 0.8) * smooth((z - 4.3) / 1.2)
        smile = max(0, h.smile - 0.5)
        out -= (0.08 + 0.16 * h.wrinkles + 0.2 * smile) * hill(ax - fold, 0.46) * span
        out += (0.16 + 0.2 * h.wrinkles + 0.5 * smile) * hill(ax - fold - 0.75, 0.6) * span
        # Lips, with a bow, a groove above and a hollow below.
        inside = np.clip(1 - (ax / self.mouth) ** 2, 0, 1) ** 0.6
        full = self.lips
        bow = 5.3 + (0.36 + 0.3 * full) * (1 - 0.12 * hill(x, 0.35))
        out += 0.42 * full * hill(z - bow + 0.16, 0.34) * inside + 0.5 * full * hill(z - 4.72, 0.42) * inside
        out -= 0.3 * hill(z - MOUTH, 0.16) * np.clip(1.15 - (ax / self.mouth) ** 4, 0, 1)
        out -= 0.12 * hill(x, 0.24) * hill(z - 6.8, 0.6)
        out -= 0.4 * hill(z - 3.55, 0.6) * hill(ax, 2.2)
        out -= 0.2 * hill(ax - self.mouth - 0.25, 0.35) * hill(z - 5.2, 0.5)
        out += (0.1 + 1.1 * h.chin) * hill(z - 1.75, 1.05) * hill(ax, 1.7)
        # Cheekbones, and cheeks that are full or hollow.
        out += (0.15 + 0.75 * h.cheekbones) * hill(z - 9.7, 1.1) * hill(ax - 4.7, 1.4)
        out += (h.cheeks - 0.42 + (h.fat - 0.35) * 0.8) * 1.0 * hill(z - 6.6, 1.9) * hill(ax - 4.5, 1.6)
        out += h.wrinkles * 0.07 * np.sin((z + 0.12 * np.sin(x * 1.7)) * 7.5) * hill(z - 15.6, 1.1) * hill(ax, 4)
        return out

    def surface(self, a, z, features=True):
        """x and f of the skin at an angle and a height."""
        r = self.base(a, z)
        x, c = r * np.sin(a), np.cos(a)
        f = r * c
        if features:
            raised = self.features(x, z)
            f = f + raised * smooth(c * 1.8)
            # What is raised at the side goes outwards.
            x = x + np.sign(x) * 0.5 * np.clip(raised, 0, 1) * smooth(1.2 - c * 1.6)
        return x, f

    def normal(self, a, z):
        """The way that the skin looks, in the space of the model."""
        step = 0.06
        (x0, f0), (x1, f1) = self.surface(a - step / 9, z), self.surface(a + step / 9, z)
        (x2, f2), (x3, f3) = self.surface(a, z - step), self.surface(a, z + step)
        across, up = np.stack([x1 - x0, f1 - f0, np.zeros_like(x0)], -1), np.stack([x3 - x2, f3 - f2, np.full_like(x0, 2 * step)], -1)
        way = -np.cross(across, up)
        way = way / np.linalg.norm(way, axis=-1, keepdims=True)
        # Forwards is -y there.
        return way * [1, -1, 1]

    def lifted(self, x, z):
        """How much a smile lifts this point."""
        ax = np.abs(x)
        far = hill(np.clip(ax - self.mouth, 0, 9), 1.4)
        return (self.h.smile - 0.5) * 1.5 * np.clip(ax / self.mouth, 0, 1.4) ** 2 * hill(z - MOUTH, 1.5) * far

    def on(self, x, z):
        """The depth of the skin in front."""
        return self.surface(self.angle(x, z), z)[1]

    def jawline(self, a):
        """How high the lower edge of the head is."""
        turn = np.degrees(np.abs(a))
        return np.interp(turn, [0, 20, 40, 60, 80, 95, 120, 180], [0.25, 0.35, 0.75, 1.4, 2.3, 3.0, 3.1, 2.6])


def warp(u):
    """From the place in the texture, -1 to 1, to the angle: with more room for the front."""
    return math.pi * (0.35 * u + 0.65 * u**3)


WARP = np.linspace(-1, 1, 2001)


def spot(a, z):
    """The place in the texture."""
    u = np.interp(a, warp(WARP), WARP)
    return FACE_WIDE * (0.005 + 0.99 * (u + 1) / 2), 0.965 * (z - LOWEST) / (TOP - LOWEST) + 0.004


# ---- Paint ----


def rgb(color):
    return np.array([int(color[i : i + 2], 16) / 255 for i in (1, 3, 5)])


def cloudy(dice, shape, cells):
    """Smooth noise from -1 to 1."""
    high, wide = shape
    grid = dice.uniform(-1, 1, (cells[0] + 2, cells[1] + 2)).astype(np.float32)
    y, x = np.linspace(0, cells[0], high, dtype=np.float32), np.linspace(0, cells[1], wide, dtype=np.float32)
    j, i = y.astype(int), x.astype(int)
    t, s = smooth(y - j)[:, None], smooth(x - i)[None, :]

    def corner(dj, di):
        return grid[np.ix_(j + dj, i + di)]

    return (corner(0, 0) * (1 - s) + corner(0, 1) * s) * (1 - t) + (corner(1, 0) * (1 - s) + corner(1, 1) * s) * t


def hairs(picture, face, dice, roots, ways, long, color, strength, bend=0.0):
    """Paints single hairs from `roots` (x, z) along `ways`."""
    steps = np.linspace(0, 1, 26)[None, :]
    count = len(roots)
    turn = np.arctan2(ways[:, 1], ways[:, 0])[:, None] + dice.normal(0, 0.16, (count, 1)) + bend * steps
    size = (long * dice.uniform(0.6, 1.2, count))[:, None] / 25
    x = roots[:, :1] + np.cumsum(np.cos(turn) * size, axis=1)
    z = roots[:, 1:] + np.cumsum(np.sin(turn) * size, axis=1)
    around = face.angle(x, z)
    u, v = spot(around, z)
    high, wide, _ = picture.shape
    i = np.clip((u * PIXELS * 2).astype(int), 0, 2 * wide - 1)
    j = np.clip((v * PIXELS * 2).astype(int), 0, 2 * high - 1)
    tones = color * dice.uniform(0.6, 1.35, (count, 1, 1))
    cover = (strength * (1 - 0.75 * steps**2) * dice.uniform(0.6, 1, (count, 1)))[:, :, None]
    # Nothing beyond the side of the head, where all points would be in one line.
    cover = cover * (np.abs(around) < 1.5)[:, :, None]
    layer = np.zeros((2 * high, 2 * wide, 4), np.float32)
    layer[j, i, :3] = np.clip(tones, 0, 1) * cover
    layer[j, i, 3:] = cover
    layer = (layer[::2, ::2] + layer[1::2, ::2] + layer[::2, 1::2] + layer[1::2, 1::2]) / 4
    picture[:] = picture * (1 - layer[:, :, 3:]) + layer[:, :, :3]


def painted(h, face, dice):
    """The texture."""
    wide = int(PIXELS * FACE_WIDE)
    shape = (PIXELS, wide)
    u = (np.linspace(0, 1, wide)[None, :].repeat(PIXELS, 0) - 0.005) / 0.99 * 2 - 1
    z = (np.linspace(0, 1, PIXELS)[:, None].repeat(wide, 1) - 0.004) / 0.965 * (TOP - LOWEST) + LOWEST
    a = warp(np.clip(u, -1, 1))
    x = face.base(a, np.clip(z, -1, TOP)) * np.sin(a)
    # Half as many digits are plenty, and take half as long.
    a, x, z = (v.astype(np.float32) for v in (a, x, z))
    front = smooth(np.cos(a) * 2 + 0.4)
    ax = np.abs(x) + 20 * (1 - front)
    color = rgb(h.skin)
    tone = np.ones((*shape, 3), np.float32) * color.astype(np.float32)

    def tint(target, amount):
        tone[:] += (np.asarray(target, np.float32) - tone) * np.clip(amount, 0, 1)[:, :, None]

    red = color * [0.97, 0.7, 0.65]
    blotches = cloudy(dice, shape, (14, 22)) + 0.6 * cloudy(dice, shape, (40, 60))
    tint(red, 0.05 * blotches + 0.05)
    tint(color * [1.02, 0.99, 0.86], 0.25 * hill(z - 15.5, 2.2) * hill(ax, 5))
    warm = 0.2 * hill(ax - 4.3, 1.7) * hill(z - 8.6, 1.5) + 0.36 * hill(ax, 1.7) * hill(z - 8.4, 0.9) + 0.14 * hill(ax, 2) * hill(z - 1.7, 1)
    tint(red, warm * (1 + 0.5 * blotches))
    # Around the eyes the skin is thin.
    ex = ax - face.eye
    tint(color * [0.74, 0.58, 0.58], 0.42 * hill(ex + 0.1, 1.8) * hill(z - 11.5, 1.05) + 0.2 * hill(z - 10.3, 0.4) * hill(ex, 1.3))
    fold = hill(ax - 1.95 - (8.4 - z) * 0.42, 0.16) * smooth((8.7 - z) / 0.8) * smooth((z - 4.6) / 1.2)
    tint(color * [0.62, 0.45, 0.4], 0.35 * fold * (0.5 + h.wrinkles))

    # Wrinkles: on the forehead, between the brows, and at the corners of the eyes.
    lines = np.zeros(shape)
    for i in range(5):
        level = 14.6 + 0.62 * i + 0.13 * np.sin(x * 1.1 + i * 2) + 0.1 * np.cos(x * 2.3 + i)
        lines += hill(z - level, 0.06) * hill(ax, 3.4 - 0.2 * i) * (0.55 + 0.45 * np.sin(x * 1.9 + i * 1.7))
    lines += hill(ax - 0.55 - 0.08 * (z - 13), 0.06) * hill(z - 13.1, 0.6)
    run = ex - 1.75
    for i in range(5):
        lines += hill(z - 11.6 - (i - 2) * (0.22 + 0.3 * run) + 0.08 * run**2, 0.05) * smooth(run / 0.3) * smooth((1.3 + 0.3 * math.sin(i * 2.4) - run) / 0.9)
        lines += 0.5 * hill(z - 10.5 + 0.24 * i - 0.12 * (ex + 0.4) ** 2, 0.05) * hill(ex, 1.0)
    tint(color * [0.55, 0.38, 0.33], lines * h.wrinkles * (0.5 + 0.4 * cloudy(dice, shape, (50, 50))))

    # Lips.
    full = face.lips
    inside = np.clip(1 - (ax / (face.mouth + 0.05)) ** 2, 0, 1) ** 0.65
    high = (0.42 + 0.36 * full) * (1 - 0.16 * hill(x, 0.35)) * inside
    low = (0.55 + 0.35 * full) * inside
    lip = smooth((high - (z - MOUTH)) / 0.14) * smooth((low + (z - MOUTH)) / 0.2) * (inside > 0.02) * front
    rosy = color * [0.86, 0.62, 0.61] if color.mean() > 0.4 else color * [0.95, 0.68, 0.66]
    if h.skirt:
        rosy = rosy * [1.02, 0.8, 0.82]
    tint(rosy, lip * 0.72)
    tint(rosy * 0.8, lip * 0.18 * smooth(cloudy(dice, shape, (30, 300)) * 1.5))
    tint(rosy * 0.4, hill(z - MOUTH, 0.09) * (inside > 0.01) * front * 0.85)
    nostril = hill(np.abs(x) - 0.71 * (0.72 + 0.56 * h.nose_width), 0.3) * hill(z - 7.62 - (h.nose_tip - 0.5) * 1.1, 0.16)
    tint(color * [0.2, 0.1, 0.09], 0.92 * nostril * front)

    # Pores, and the many small things that make skin look like skin.
    grain = cloudy(dice, shape, (420, 420)) * 0.028 + cloudy(dice, shape, (180, 180)) * 0.022 + cloudy(dice, shape, (70, 70)) * 0.016
    tone *= (1 + grain * (1 - 0.5 * lip))[:, :, None]
    spots = random.Random(h.seed + 31)
    freckles = np.zeros(shape)
    for _ in range(round(h.freckles * 130)):
        a0 = face.angle(max(-6, min(6, spots.gauss(0, 3.1))), 9.4)
        u0, v0 = spot(a0, spots.gauss(9.4, 1.5))
        # A column is wider than a row is high, the more so at the sides.
        squeeze = (spot(a0 + 0.02, 9.4)[0] - u0) / 0.02 / 9 * (TOP - LOWEST) / 0.965
        j, i, r = int(v0 * PIXELS), int(u0 * PIXELS), spots.uniform(2, 5)
        y0, x0 = max(0, j - 8), max(0, i - 8)
        rows, columns = np.ogrid[y0 : j + 9, x0 : i + 9]
        patch = freckles[y0 : j + 9, x0 : i + 9]
        np.maximum(patch, smooth(1.6 - np.hypot(rows - j, (columns - i) / squeeze) / r) * spots.uniform(0.3, 0.75), out=patch)
    tint(color * [0.7, 0.5, 0.38], freckles)

    # Where hair and beard grow, the skin is darker.
    dye = rgb(h.hair_color)
    if h.hair != "none":
        bald = smooth((17.4 - z) / 2.6) if h.hair == "fringe" else 1
        tint(dye * 0.75 + color * 0.1, 0.94 * smooth(scalp_cover(a, z) / 0.7 + 0.25 * cloudy(dice, shape, (60, 200))) * bald)
    area = stubble_cover(face, x, z, a)
    if h.beard in ("stubble", "full", "long"):
        tint(color * 0.45 + dye * 0.4, (0.42 if h.beard == "stubble" else 0.5) * area)
        roots = np.column_stack([dice.uniform(-6.5, 6.5, 12000), dice.uniform(-2.8, 8.5, 12000)])
        grown = stubble_cover(face, roots[:, 0], roots[:, 1], face.angle(roots[:, 0], roots[:, 1]))
        roots = roots[grown > dice.uniform(0, 1, 12000)]
        ways = np.column_stack([roots[:, 0] * 0.12, -np.ones(len(roots))])
        hairs(tone, face, dice, roots, ways, 0.22 if h.beard == "stubble" else 0.5, dye * 0.8, 0.75)
    elif not h.skirt and not h.bust:
        # Shaved this morning.
        tint(color * [0.72, 0.68, 0.68], 0.22 * area)
    # Eyebrows: upwards next to the nose, then along the brow.
    bushy = 0.45 + 1.1 * h.eyebrows
    for side in (1, -1):
        count = int(2600 * bushy)
        t = dice.beta(1.2, 1.35, count)
        thick = 0.34 * bushy * (1 - 0.75 * t) * (0.75 + 0.5 * smooth(t * 4))
        px, pz = brow_line(face, t)
        lean = 1.25 * (1 - t) ** 2.2 - 0.12
        ways = np.column_stack([side * np.cos(lean), np.sin(lean)])
        roots = np.column_stack([side * px, pz + dice.normal(0, 0.42, count) * thick])
        hairs(tone, face, dice, roots, ways, 0.62, dye * 0.62, 0.9, side * -0.2)

    # Both edges meet at the back of the head.
    seam = 60
    fade = (0.5 * (1 - smooth(np.arange(seam) / seam)))[None, :, None]
    left, right = tone[:, :seam].copy(), tone[:, ::-1][:, :seam].copy()
    tone[:, :seam] = left + (right - left) * fade
    tone[:, ::-1][:, :seam] = right + (left - right) * fade

    # Locks of hair: streaks along v, which the colour of the points dyes.
    out = np.ones((PIXELS, PIXELS, 3))
    out[:, :wide] = np.clip(tone, 0, 1)
    room = (PIXELS, PIXELS - wide)
    streaks = 0.78 + 0.13 * cloudy(dice, room, (5, 150)) + 0.12 * cloudy(dice, room, (9, 60)) + 0.12 * cloudy(dice, room, (3, 22))
    out[:, wide:] = np.clip(streaks, 0.2, 1)[:, :, None]
    out[int(PIXELS * 0.975) :] = 1
    return out


def brow_line(face, t):
    """x and z of the left eyebrow, from the nose outwards."""
    tilt = face.h.brow_tilt - 0.5
    z = 13.15 + 0.75 * np.sin(t * 2.35) - 0.25 * t
    # Whoever squints also lowers the brows.
    z = z - (0.5 * (1 - t) + 0.25) * face.h.squint
    return face.eye - 1.75 + 4.15 * t, z - tilt * 1.5 * (1 - t) ** 1.3 + tilt * 0.7 * t


def beard_cover(face, x, z, a):
    """From 0 to 1: where men have a beard."""
    turn, ax = np.abs(a), np.abs(x)
    top = np.interp(turn, [0, 0.25, 0.42, 0.7, 1.0, 1.35, 1.6], [7.35, 7.3, 6.2, 6.3, 7.8, 10.5, 11])
    cover = smooth((top - z) / 0.6) * smooth((1.62 - turn) / 0.2)
    lips = 1.25 - ((ax / (face.mouth + 0.15)) ** 2 + ((z - 5.2) / 0.85) ** 2) ** 0.5
    return cover * (1 - smooth(lips * 4)) * (1 - 0.8 * hill(ax - 1.5, 0.5) * hill(z - 3.6, 0.5))


def stubble_cover(face, x, z, a):
    """The same for what is painted, which thins out on the neck."""
    side = 1.62 - 0.9 * smooth((3.2 - z) / 5)
    return beard_cover(face, x, z, a) * smooth((z + 3) / 3.5) * smooth((side - np.abs(a)) / 0.4)


def hairline(a):
    return np.interp(np.abs(a), [p[0] for p in HAIRLINE], [p[1] for p in HAIRLINE])


def scalp_cover(a, z):
    """How far above the hairline, in centimetres."""
    return z - hairline(a)


# ---- Shape ----


def head(skin, h, face, thick):
    columns, upper, lower = face.detail[:3]
    half = columns // 2
    a = warp(np.arange(-half, half) / half)
    jaw = face.jawline(a)
    z = np.array([jaw + (MOUTH - jaw) * t for t in lower] + [np.full(columns, z) for z in upper])
    split = len(lower) - 1
    aa = np.broadcast_to(a, z.shape)
    x, f = face.surface(aa, z)
    ax = np.abs(x)
    in_front = np.cos(aa) > 0.2
    lifted = z + face.lifted(x, z) * in_front
    # Pits below the lids, which are surfaces of their own.
    for side in (1, -1):
        px, pz = (x - side * face.eye) / (1.95 * face.eye_size), (z - EYE[2] - 0.12) / (1.5 * face.eye_size)
        f = f - 2.4 * smooth((0.8 - np.hypot(px, pz)) / 0.12) * in_front
    mouth = in_front & (ax < face.mouth)
    share = jaw_share(face, x, z, aa)
    # The lower lip, the upper one, and between them the corner that both share.
    share[split + 1] = 0
    both = (jaw_share(face, x[split], MOUTH + up, a) for up in (-0.001, 0.001))
    share[split] = np.where(mouth[split], share[split], 0.5 * sum(both))
    pu, pv = spot(aa, z)

    def point(j, i, px, pf, pz, part):
        vert = skin.point(at(px, pf, pz), mix("head", "jaw", part))
        skin.places[vert] = (pu[j, i], pv[j, i])
        return vert

    points = []
    for j in range(len(z)):
        looks = face.normal(aa[j], z[j])
        points.append([points[split][i] if j == split + 1 and not mouth[j, i] else point(j, i, x[j, i], f[j, i], lifted[j, i], share[j, i])
                       for i in range(columns)])  # fmt: skip
        if 0 < j < len(z) - 1 and j not in (split, split + 1):
            skin.normals.update((vert, (Vector(way), 1)) for vert, way in zip(points[-1], looks))
    # Two parts, or the mouth would be sewn up.
    skin.grid(points[: split + 1], "#ffffff")
    skin.grid(points[split + 1 :], "#ffffff", caps=(False, True))
    neck(skin, face, points[0], points[1], a, share[0], thick)
    # The lips turn inwards.
    for j, up in ((split, -1), (split + 1, 1)):
        within = [i for i in range(columns) if mouth[j, i]]
        within = [within[0] - 1, *within, within[-1] + 1]
        rows = [[points[j][i] for i in within]]
        for back, away in ((0.35, 0.1), (1.0, 0.25)):
            rows.append([point(j, i, x[j, i] * 0.98, f[j, i] - back, lifted[j, i] + up * away, share[j, i]) for i in within])
        skin.grid(rows, "#b08080", closed=False)


def neck_weights(z):
    """The bones that the neck follows at a height of the body."""
    if z < 1.45:
        return mix("chest", "neck", (z - 1.4) / 0.05)
    return mix("neck", "head", (z - 1.46) / 0.066)


def neck(skin, face, edge, above, angles, share, thick):
    """Goes on from the lower edge of the head, below the chin and down into the collar, with the same
    points and texture, so that there is no seam. `above` is the row over that edge. A neck is as big
    whatever the size of the head: this is in the space of the body, and `thick` its radius."""
    space = skin.about, skin.scale, skin.stretch
    skin.about, skin.scale, skin.stretch = Vector((0, 0, 0)), 1.0, 1.0
    # It leans forwards, from below the back of the head, and thick ones do not stick out there.
    middle = min(0.024, 0.076 - thick)

    def centre(z):
        """The collar is further in front."""
        return 0.012 + (middle - 0.012) * min(1, max(0, (z - 1.47) / 0.03))

    columns = []
    for vert, over, a, jaw in zip(edge, above, angles.tolist(), share.tolist()):
        start, ahead = vert.co.copy(), float(smooth((math.cos(a) + 0.35) / 0.9))

        def around(z, wide=1.0, a=a):
            return Vector((math.sin(a) * thick * wide, centre(z) - math.cos(a) * thick * wide, z))

        # Not wider than the head where it begins, or it would have a ledge.
        slim = min(1, 0.97 * math.hypot(start.x, start.y - middle) / thick)
        end = around(start.z - 0.03 + 0.012 * ahead, slim)
        far = (end - start).length
        # The jaw has an edge in front; behind, the head runs straight on into the neck.
        inwards = Vector((end.x - start.x, end.y - start.y, -0.12 * far)).normalized()
        way = (start - over.co).normalized().lerp(inwards, 0.75 * ahead).normalized()
        one, two = start + way * 0.4 * far, end + Vector((0, 0, 0.3 * far))
        path = [start * (1 - t) ** 3 + one * 3 * t * (1 - t) ** 2 + two * 3 * t * t * (1 - t) + end * t**3 for t in NECK_STEPS]
        # Its end is inside the shirt.
        path += [around(end.z + (1.45 - end.z) * 0.5, (1 + slim) / 2), around(1.45), around(1.405, 0.75)]
        long = np.cumsum([(q - p).length for p, q in zip([start, *path], path)])
        top = float(face.jawline(a))
        column = []
        for i, (p, down) in enumerate(zip(path, (long / long[-1]).tolist())):
            own = float(smooth((i + 1) / len(NECK_STEPS)))
            weights = {bone: part * own for bone, part in neck_weights(p.z).items()}
            for bone, part in mix("head", "jaw", jaw).items():
                weights[bone] = weights.get(bone, 0) + part * (1 - own)
            made = skin.point(p, weights)
            u, v = spot(a, top + (LOWEST + 0.1 - top) * down)
            skin.places[made] = (float(u), float(v))
            column.append(made)
        columns.append(column)
    skin.grid([*[list(row) for row in zip(*columns)][::-1], edge], "#ffffff")
    skin.about, skin.scale, skin.stretch = space


def jaw_share(face, x, z, a):
    """How much of a point belongs to the lower jaw."""
    front = np.clip(np.clip(np.cos(a * 0.82), 0, 1) ** 0.7 * 1.25, 0, 1)
    soft = 1 - smooth((z - 3.4) / 5)
    hard = np.where(z < MOUTH + 1e-6, 1.0, 0.0)
    away = smooth((np.abs(x) - face.mouth) / 1.3)
    # It ends gently below the ears, or the skin would fold there when the mouth opens.
    return front * (hard * (1 - away) + soft * away) * smooth((1.8 - np.abs(a)) / 0.8)


def inside_mouth(skin, h, face, rng):
    front = face.on(0, MOUTH)
    skin.ball(at(0, front - 4.6, MOUTH), (3.6 * CM, 3.7 * CM, 2.4 * CM), "#2c0b0d", mix("head", "jaw", 0.45), 14, 8)
    skin.tube([at(0, 3.0, 4.2), at(0, 6.4, 4.75), at(0, front - 1.5, 4.6)], [0.022, 0.024, 0.014], "#b0525a", {"jaw": 1}, 10, flat=0.45)
    gaps = set(rng.sample(range(20), min(18, h.missing_teeth * 2)))
    for i in range(20):
        if i in gaps:
            continue
        upper, place = i < 10, (i % 10) - 4.5
        # An arch that ends within the corners of the mouth.
        x = place * (0.72 if upper else 0.6) * min(1, face.mouth / 2.9)
        f = front - 0.8 - 0.13 * x * x
        high = 0.95 if abs(place) < 1 else 0.82
        z, up = (MOUTH + 0.28, 1) if upper else (MOUTH - 0.35, -1)
        rings = [(at(x, f - back, z + up * away), Vector((0.34 * CM * size, -0.05 * x * CM, 0)), Vector((0, 0.17 * CM * size, 0)), {"head" if upper else "jaw": 1})
                 for away, back, size in ((0.75, 0.12, 0.8), (0.2, 0, 1.0), (-high * 0.5, 0, 0.9))]  # fmt: skip
        skin.loft(rings, rng.choice(["#e6dcc4", "#ddd0b0", "#ebe3cf"]), 6)


def opening(h):
    """How far the lids are from the middle of the eye, above and below."""
    high = max(0.03, 0.73 - 0.72 * h.lids - 0.3 * h.squint)
    return high, 0.5 - 0.32 * h.squint - 0.08 * h.lids - 0.1 * max(0, h.smile - 0.5)


def eyes(skin, h, face, rng):
    for side in (1, -1):
        eyeball(skin, h, face, rng, side)
        margin = lids(skin, h, face, side)
        lashes(skin, h, face, rng, side, margin)


def eyeball(skin, h, face, rng, side):
    """Pupil, iris with fibres and a dark rim, and a white with some red in the corners."""
    ball, sides = (BALL - 0.05) * face.eye_size, face.detail.ball

    def looking(t, b, r=1.0):
        return at(side * face.eye + math.cos(b) * math.sin(t) * ball * r, EYE[1] + math.cos(t) * ball * r, EYE[2] + math.sin(b) * math.sin(t) * ball * r)

    rings = [0.02, 0.17, 0.2, 0.27, 0.35, 0.43, 0.475, 0.52, 0.8, 1.15, 1.6]
    fibre = [rng.uniform(0.75, 1.3) for _ in range(sides)]
    rows, tones = [], {}
    for j, t in enumerate(rings):
        row = []
        for i in range(sides):
            b = 2 * math.pi * i / sides
            if j < 2:
                tone = "#090808"
            elif j < 6:
                # The upper lid shades it.
                tone = shade(blend(shade(h.iris, fibre[(i * (1 + j // 4)) % sides]), "#b89a5a", 0.3 * (j == 3)), 0.95 - 0.25 * math.sin(b))
            elif j == 6:
                tone = shade(h.iris, 0.38)
            else:
                tone = shade(blend("#e9e2d6", "#c98a80", (0.05, 0.15, 0.45, 0.7)[j - 7]), 0.94 - 0.16 * max(0, math.sin(b)))
            vert = skin.point(looking(t, b), GAZE)
            tones[vert] = tone
            row.append(vert)
        rows.append(row)
    skin.grid(rows, tones)
    skin.ball(looking(0.33, 2.2, 1.01), (0.1 * CM, 0.03 * CM, 0.11 * CM), "#ffffff", GAZE, 7, 2, front=True)


def lids(skin, h, face, side):
    """From the slit around the eyeball out to the face, on which they lie. Returns the edge."""
    size, count = face.eye_size, face.detail.lids
    high, low = opening(h)
    steps = [-0.12, -0.05, 0.0, 0.06, 0.14, 0.22, 0.29, 0.35, 0.42, 0.52, 0.64, 0.78, 0.9, 1.0]
    s = np.array(steps)[:, None].repeat(count, 1)
    t = np.maximum(0, s)
    b = np.linspace(0, 2 * math.pi, count, endpoint=False)[None, :]
    c, sn = np.cos(b), np.sin(b)
    upper = np.maximum(0, sn)
    # An almond, highest next to the nose, and with its outer corner a bit higher.
    rim = np.maximum(0, 1 - np.abs(c) ** 2.3) ** 0.85
    mx = 1.46 * c * size
    mz = np.where(sn > 0, high * (1 - 0.12 * c), -low * (1 + 0.12 * c)) * rim * size + 0.06 * c
    lx, lz = mx + (2.0 * c * size - mx) * t, mz + (0.12 + 1.56 * sn * size - mz) * t
    far = lx**2 + lz**2
    wrap = EYE[1] + np.sqrt(np.maximum((BALL * size + 0.05) ** 2 - far, 0.42))
    gx, gz = side * (face.eye + lx), EYE[2] + lz
    f = wrap + (face.on(gx, gz) + np.where(t < 0.95, 0.03, -0.03) - wrap) * smooth(t * 1.15)
    f += 0.1 * hill(t - 0.5, 0.12) * upper - 0.2 * hill(t - 0.32, 0.075) * upper**0.5
    f -= 0.05 * hill(t - 0.3, 0.08) * np.maximum(0, -sn)
    share = np.maximum(0, 1 - t / 0.42) ** 0.8 * upper**0.5 * 0.9
    # Never below the eyeball. Points that follow the lid only in part get nearer to its axis when it
    # closes, so they have to start further out.
    nearer = 1 - 2 * share * (1 - share) * (1 - math.cos(CLOSED))
    needed = ((BALL * size) ** 2 - lx**2) / nearer - lz**2
    f = np.maximum(f, EYE[1] + 0.04 + np.sqrt(np.maximum(needed, 0))) + np.minimum(0, s) * 1.6
    around = face.angle(gx, gz)
    u, v = spot(around, gz)
    looks, own = face.normal(around, gz), smooth((t - 0.45) / 0.4)
    rows, tones = [], {}
    for j, step in enumerate(steps):
        row = []
        for i in range(count):
            vert = skin.point(at(gx[j, i], f[j, i], gz[j, i]), mix("head", "lids", float(share[j, i])))
            skin.places[vert] = (u[j, i], v[j, i])
            skin.normals[vert] = (Vector(looks[j, i]), float(own[j, i]))
            tones[vert] = "#ffffff" if step > 0.03 else "#d99a90" if step < 0 else "#c08a80"
            if 0.26 < step < 0.4 and sn[0, i] > 0:
                tones[vert] = "#d0c8c4"
            row.append(vert)
        rows.append(row)
    skin.grid(rows, tones)
    skin.sheets.append(([vert for row in rows[4:] for vert in row], Vector((0, -1, 0))))
    # Wet, in the corner next to the nose.
    skin.ball(at(side * (face.eye - 1.34 * size), EYE[1] + 0.66, EYE[2] - 0.07), (0.14 * CM, 0.12 * CM, 0.1 * CM), "#c4766c", {"head": 1}, 6, 4)
    return rows[2]


def lashes(skin, h, face, rng, side, margin):
    color = blend(shade(h.hair_color, 0.4), "#1a1210", 0.5)
    unit = skin.scale * CM
    for i in range(46):
        upper = i < 32
        b = math.pi * (0.06 + 0.88 * (i + rng.random()) / 32) if upper else -math.pi * (0.1 + 0.8 * (i - 32 + rng.random()) / 14)
        root = margin[round(b / (2 * math.pi) * len(margin)) % len(margin)].co.copy()
        c = math.cos(b)
        long = ((0.95 if h.skirt or h.bust else 0.62) * (0.75 + 0.35 * c) if upper else 0.28) * unit
        way = Vector((side * c * 0.55, -0.75, 0.25 if upper else -0.45)) * long
        path = [root, root + way * 0.55, root + way + Vector((0, 0, 0.28 * long * upper))]
        strand(skin, face, path, 0.028 * unit, color, {"lids": 0.9, "head": 0.1} if upper else {"head": 1}, placed=True)


# An ear from the side, half as high as one: how far behind the middle, and how far above it.
# fmt: off
EAR = [(-0.4, 0.12), (-0.42, 0.42), (-0.4, 0.68), (-0.25, 0.9), (0, 1), (0.29, 0.94), (0.51, 0.72), (0.6, 0.4), (0.55, 0.06), (0.42, -0.29), (0.27, -0.6),
       (0.13, -0.88), (-0.1, -1), (-0.29, -0.86), (-0.35, -0.6), (-0.39, -0.36), (-0.43, -0.12)]
HELIX = [(-0.12, 0.03), (-0.3, 0.14), (-0.36, 0.42), (-0.33, 0.65), (-0.2, 0.82), (0.01, 0.9), (0.26, 0.84), (0.44, 0.65), (0.51, 0.38), (0.46, 0.06),
         (0.35, -0.25), (0.23, -0.52)]
"""The rolled rim, which begins in the bowl."""
# fmt: on
ANTIHELIX = [(-0.04, -0.5), (0.1, -0.44), (0.21, -0.24), (0.25, 0.04), (0.21, 0.3), (0.08, 0.6)]
"""The fold around the bowl, up from the notch below it."""
BRANCH = [(0.21, 0.3), (0.05, 0.42), (-0.2, 0.46)]
EAR_MIDDLE = (-0.03, -0.08)


def near(p, q, line):
    """How far points are from a line, and where on it that is, from 0 to 1."""
    best, where = np.full(p.shape, 9.0), np.zeros(p.shape)
    for i, ((x0, y0), (x1, y1)) in enumerate(zip(line, line[1:])):
        dx, dy = x1 - x0, y1 - y0
        t = np.clip(((p - x0) * dx + (q - y0) * dy) / (dx * dx + dy * dy), 0, 1)
        far = np.hypot(p - x0 - t * dx, q - y0 - t * dy)
        where = np.where(far < best, (i + t) / (len(line) - 1), where)
        best = np.minimum(best, far)
    return best, where


def ear_relief(p, q):
    """How far an ear stands out from its plane, in the unit of `EAR`."""
    rim, along = near(p, q, HELIX)
    out = 0.17 * hill(rim, 0.095) * smooth(0.25 + along * 6) * smooth((1.08 - along) / 0.3)
    fold, along = near(p, q, ANTIHELIX)
    out = np.maximum(out, 0.15 * hill(fold, 0.1) * smooth((1.15 - along) / 0.5))
    out = np.maximum(out, 0.09 * hill(near(p, q, BRANCH)[0], 0.09))
    # The bowl, with the way into the head behind the small flap in front.
    out -= 0.24 * hill(np.hypot((p + 0.06) / 0.24, (q + 0.12) / 0.3), 1) + 0.12 * hill(np.hypot((p + 0.1) / 0.17, (q - 0.24) / 0.13), 1)
    out += 0.24 * hill(np.hypot((p + 0.34) / 0.11, (q + 0.14) / 0.16), 1)
    return out + 0.06 * hill(np.hypot((p + 0.06) / 0.2, (q + 0.76) / 0.18), 1)


def side_of(face, f, z):
    """How far out the side of the head is, at a depth and a height."""
    half, front, back = face.section(z)
    n = np.where(f > 0, 2.3, 2.05)
    return half * np.maximum(0, 1 - (np.abs(f) / np.where(f > 0, front, back)) ** n) ** (1 / n)


def ears(skin, h, face):
    """Rings around the bowl, out to the rim, and from there back to the head."""
    big = (0.8 + 0.4 * h.ears) * 2.95
    count = face.detail.ears
    # Evenly spread along the outline.
    outline = [(i, *pair) for i, pair in enumerate([*EAR, EAR[0]])]
    fine = np.array([curve(outline, t) for t in np.linspace(0, len(EAR), 400)])
    walked = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(fine, axis=0).T))])
    edge = np.array([np.interp(np.linspace(0, walked[-1], count, endpoint=False), walked, fine[:, k]) for k in (0, 1)])
    middle = np.array(EAR_MIDDLE)[:, None]
    # How far out, and how far behind the front.
    front = [0.05, 0.24, 0.4, 0.52, 0.62, 0.71, 0.79, 0.86, 0.93, 0.98]
    rings = [(r, 0) for r in front] + [(1.0, 0.07), (0.9, 0.17), (0.6, 0.3)]
    r, behind = (np.array(v)[:, None] for v in zip(*rings))
    p, q = (middle[k] + (edge[k] - middle[k]) * r for k in (0, 1))
    seen = np.arange(len(rings))[:, None] < len(front)
    relief = np.where(seen, ear_relief(p, q), ear_relief(*(middle + (edge - middle) * front[-1])) - behind)
    # It leans back, and is hinged on the head in front, from where it stands off.
    f, z = -0.75 - (p + 0.16 * q) * big * 0.98, 10.3 + (q - 0.16 * p) * big * 0.98
    hinge = side_of(face, -0.75 + 0.42 * big - 0.16 * q * big, z)
    x = hinge + (p + 0.42) * big * (0.17 + 0.32 * h.ears) + relief * big * smooth((p + 0.5) / 0.14)
    # The bowl does not go into the head, only the edge in front does.
    x = np.where(seen, np.maximum(x, side_of(face, f, z) + 0.15 - 0.25 * smooth((r - 0.7) / 0.3)), x)
    # The last ring is inside the head.
    x[-1] = side_of(face, f[-1], z[-1]) - 0.25
    red = blend(h.skin, "#b04a3c", 0.5)
    # Blood shines through where it is thin, and little light gets into the bowl.
    thin = 0.16 + 0.3 * smooth((r - 0.5) / 0.5) * smooth((p + 0.4) / 0.25)
    deep = np.where(seen, np.clip(-relief / 0.3, 0, 1), 0)
    for side in (1, -1):
        rows, tones = [], {}
        for j in range(len(rings)):
            row = []
            for i in range(count):
                vert = skin.point(at(side * x[j, i], f[j, i], z[j, i]), {"head": 1})
                tones[vert] = shade(blend(h.skin, red, float(thin[j, i] + 0.35 * deep[j, i])), 1 - 0.5 * float(deep[j, i]))
                row.append(vert)
            rows.append(row)
        skin.grid(rows, tones)
        skin.face(rows[0], tones)
        skin.sheets.append(([vert for row in rows for vert in row], Vector((side, 0, 0))))


# ---- Hair ----


def strand(skin, face, path, thick, color, weights, placed=False):
    """One hair, or a few that stick together, which end in a tip: a blade with three sides, or a
    ribbon that is lit like the head below it. With `placed`, the path is where it will be, and not in
    the space of the head."""
    space = skin.about, skin.scale, skin.stretch
    if placed:
        skin.about, skin.scale, skin.stretch = Vector((0, 0, 0)), 1.0, 1.0
    thick *= face.detail.wide
    ribbon = face.detail.ribbons
    above = 0 if placed else path[0].z - AXIS_Z
    # Not down below the middle, or beards would be dark.
    looks = Vector((path[0].x, path[0].y - AXIS, 0.6 * max(0, above))).normalized()
    rows = []
    for i, p in enumerate(path[:-1]):
        way, r = (path[i + 1] - p).normalized(), thick * (1 - 0.5 * i / len(path)) * (1 if i else 0.45)
        if ribbon:
            across = way.cross(looks).normalized() * r
            around = [across, -across]
        else:
            across = way.cross(Vector((0, 1, 0) if abs(way.y) < 0.8 else (0, 0, 1))).normalized() * r
            around = [across * math.cos(t) + way.cross(across) * math.sin(t) for t in (0, 2.1, 4.2)]
        rows.append([skin.point(p + side, weights) for side in around])
    tip = skin.point(path[-1], weights)
    skin.fine.update((tip, *(vert for row in rows for vert in row)))
    if ribbon:
        skin.normals.update((vert, (looks, 1)) for vert in (tip, *(vert for row in rows for vert in row)))
    skin.grid(rows, color, closed=not ribbon)
    last = rows[-1]
    for i in range(1 if ribbon else 3):
        skin.face([last[i], last[(i + 1) % len(last)], tip], color)
    skin.about, skin.scale, skin.stretch = space


def outside(face, a, z, grow):
    """x and f of a point at this height above the bare head."""
    r = face.base(a, z) + grow
    return r * np.sin(a), r * np.cos(a)


def hair(skin, h, face, rng):
    """A thick shell with painted locks, and over it loose ones, which are combed."""
    if h.hair == "none":
        return
    columns = face.detail.shell
    levels = [3.0, 4.2, 5.5, 7, 8.5, 10, 11.2, 12.4, 13.6, 14.8, 16, 17, 17.8, 18.6, 19.4, 20.2, 21, 21.7, 22.3, 22.7, TOP]
    hatted = h.hat not in ("none", "bonnet")
    if hatted:
        levels = [z for z in levels if z < 20.5]
    thick = {"short": 0.6, "swept": 0.9, "curly": 1.4, "fringe": 0.4}.get(h.hair, 0.8)
    lock = np.array([rng.random() for _ in range(columns + 1)])

    def deep_at(a, z):
        """How far inside the hair, in centimetres."""
        ragged = 0.35 * np.sin(a * 11 + h.seed) * np.sin(a * 5.3 + 1)
        deep = scalp_cover(a, z) + ragged
        return np.minimum(deep, 17.2 - z) if h.hair == "fringe" else deep

    def height_at(a, z):
        """How far it stands off the skin."""
        ahead, deep, place = np.maximum(0, np.cos(a)), deep_at(a, z), (a + math.pi) / (2 * math.pi) * columns
        # Thin where it begins and at the sides, and thick on top.
        # The shell begins behind the first loose locks, which hide its edge.
        cover = np.clip((deep - 0.45) / (1.4 + 3.4 * ahead), -0.5, 1)
        own = thick * (0.3 + 0.7 * smooth((z - 9) / 8)) * (0.75 + 0.45 * np.interp(place, np.arange(columns + 1), lock) * smooth((22.5 - z) / 3))
        if h.hair == "swept":
            own = own + 1.1 * ahead * hill(z - 20, 2.4) * (1 + 0.25 * np.sin(a * 2 + 1))
        if h.hair == "curly":
            own = own + 0.55 * np.sin(place * 1.9 + z * 2.6) * np.cos(z * 2.1 + place * 0.7) * smooth((22.8 - z) / 2)
        # It ends under the skin, so that the edge is a line and not a staircase.
        grow = own * np.maximum(0, cover) ** 0.8 + np.minimum(0, cover) * 0.4
        if h.hat == "bonnet":
            # Flat below the crown, but not in front, where one sees it.
            return np.where(z > 17, np.minimum(grow, 0.7 * smooth((ahead - 0.6) / 0.3) * smooth((21.5 - z) / 2)), grow)
        return np.where(z > 15, np.minimum(grow, 0.25), grow) if hatted else grow

    a, z = np.meshgrid(2 * math.pi * np.arange(columns) / columns - math.pi, levels)
    grow = height_at(a, z)
    x, f = outside(face, a, z, grow)
    height = z + grow * np.maximum(0, (z - 14) / 9)
    inside = deep_at(a, z) > 0.15
    rows = []
    for j in range(len(levels)):
        row = []
        for i in range(columns):
            vert = skin.point(at(x[j, i], f[j, i], height[j, i]), {"head": 1})
            skin.places[vert] = (HAIR_FROM + (0.98 - HAIR_FROM) * abs(i / columns * 2 - 1), 0.02 + 0.93 * (levels[j] - 3) / 20)
            row.append(vert)
        rows.append(row)
    tone = shade(h.hair_color, 1.12)
    for j in range(len(rows) - 1):
        for i in range(columns):
            n = (i + 1) % columns
            if inside[j][i] or inside[j][n] or inside[j + 1][i] or inside[j + 1][n]:
                skin.face([rows[j][i], rows[j][n], rows[j + 1][n], rows[j + 1][i]], tone)
    if h.hair != "fringe":
        skin.face(rows[-1], tone)

    # Loose locks: half of them where the hair begins, the others all over it.
    count, dice = face.detail.locks, np.random.default_rng(h.seed + 5)
    a = np.concatenate([dice.uniform(-math.pi, math.pi, count // 4), dice.uniform(-1.1, 1.1, count // 4), dice.uniform(-math.pi, math.pi, count // 2)])
    edge = np.arange(count) < count // 2
    z = np.where(edge, hairline(a) + dice.uniform(-0.3, 1.3, count), hairline(a) + (22.4 - hairline(a)) * dice.uniform(0, 1, count) ** 0.8)
    keep = deep_at(a, z) > (0.3 if h.hair == "fringe" else -0.4)
    # Not across the ears.
    keep &= (np.abs(np.abs(a) - 1.62) > 0.36) | (z > 14.6)
    if hatted:
        keep &= z < 14.5
    a, z = a[keep][:, None], z[keep][:, None]
    t, ahead = np.linspace(0, 1, face.detail.points)[None, :], smooth((np.cos(a) - 0.35) / 0.4)
    long = dice.uniform(1.2, 2.8, a.shape)
    # Swept hair rises from the forehead; other hair falls to one side there. Behind, all of it falls.
    back = h.hair in ("swept", "long", "bun", "braids")
    rise = ahead * (1.5 if back else -0.35) - (1 - ahead) * 0.9
    drift = ahead * (0.03 if back else 0.16) + (1 - ahead) * np.sign(a) * 0.07 + dice.normal(0, 0.03, a.shape)
    level = np.minimum(z + rise * long * t, 22.7)
    turn = a + drift * long * t * np.clip(8 / np.maximum(face.base(a, z), 2), 1, 3)
    loose = np.where(level > 19, 0, 0.22) if h.hat == "bonnet" else 0.22
    lift = np.maximum(height_at(turn, level), 0) + 0.05 + loose * dice.uniform(0, 1, a.shape) * np.sin(t * 2.4)
    if h.hair == "curly":
        turn, lift = turn + 0.05 * np.sin(t * 9 + z), lift + 0.3 * np.sin(t * 8 + z * 3)
    x, f = outside(face, turn, level, lift)
    height = level + lift * np.maximum(0, (level - 14) / 9)
    for path in np.dstack([x, f, height]):
        strand(skin, face, [at(*p) for p in path], rng.uniform(0.035, 0.085) * CM, shade(h.hair_color, rng.uniform(0.7, 1.2)), {"head": 1})


def moustache(skin, h, face, rng):
    """Combed hairs around a dark core. It hangs over the lip, and its ends turn up or down."""
    big, droop = 0.5 + 1.1 * h.moustache, h.moustache_droop - 0.5

    def line(t):
        z = 6.75 - 0.32 * big - (1.9 + 1.2 * droop) * float(smooth(t * 1.05)) ** 1.3 - droop * 3.2 * max(0, t - 0.55) ** 1.5
        return 0.02 + (3.2 + 0.9 * h.moustache) * t, z

    def size(t):
        return big * (0.5 + 0.28 * bump(t - 0.25, 0.3)) * (1 - t**2.6) + 0.03

    depth = [float(f) for f in face.on(*np.array([line(i / 40) for i in range(45)]).T)]
    for side in (1, -1):
        core = [line(i / 11) for i in range(12)]
        radii = [size(i / 11) for i in range(12)]
        middle = [at(side * x, face.on(x, z) + r * 0.35, z) for (x, z), r in zip(core, radii)]
        skin.tube(middle, [r * 0.68 * CM for r in radii], shade(h.hair_color, 0.75), {"head": 1}, 10, flat=0.8)
        for _ in range(int(face.detail.moustache * (0.7 + 0.6 * h.moustache))):
            start, around = rng.uniform(-0.05, 0.8), rng.uniform(-1.5, 2.5)
            reach, slip = rng.uniform(0.2, 0.34), rng.gauss(0, 0.015)
            path = []
            for k in np.linspace(0, 4, face.detail.points).tolist():
                t = min(max(0.0, start + reach * k / 4), 1.06)
                x, z = line(t)
                r = size(min(t, 1)) * (1.02 + 0.03 * k)
                # They grow downwards first, and are then combed to the side.
                turn = around - 0.5 * k / 4
                path.append(at(side * (x + slip * k), depth[round(t * 40)] + r * (0.35 + 0.85 * math.cos(turn)), z + math.sin(turn) * r - 0.05 * k * big * (1 - t)))
            strand(skin, face, path, rng.uniform(0.045, 0.08) * CM, shade(h.hair_color, rng.uniform(0.7, 1.45)), {"head": 1})


def beard_shell(skin, h, face, thick, drop):
    """The body of a beard, which hangs from the jaw."""
    columns = 44
    a = np.linspace(-1.6, 1.6, columns)
    jaw = face.jawline(a)
    levels = [jaw + (10.4 - jaw) * t for t in (1, 0.9, 0.8, 0.7, 0.6, 0.5, 0.42, 0.34, 0.26, 0.18, 0.1, 0.03)]
    rows, covers = [], []

    def add(x, f, z, share, down):
        row = []
        for i in range(columns):
            row.append(skin.point(at(x[i], f[i], z[i]), mix("head", "jaw", float(share[i]))))
            skin.places[row[-1]] = (HAIR_FROM + (0.98 - HAIR_FROM) * i / columns, 0.9 - 0.8 * down)
            # Lit like the hairs on it, which are gone when somebody is far away.
            skin.normals[row[-1]] = (Vector((math.sin(a[i]), -math.cos(a[i]), 0)), 1)
        rows.append(row)

    for j, z in enumerate(levels):
        x, f = face.surface(a, z)
        cover = beard_cover(face, x, z, a)
        grow = thick * cover * (0.8 + 0.2 * np.sin(np.arange(columns) * 2.1 + j)) - 0.35 * (1 - cover)
        add(x + np.sin(a) * grow, f + np.cos(a) * grow, z + face.lifted(x, z), jaw_share(face, x, z, a), j / 16)
        covers.append(cover > 0.12)
    # Below the jaw it gets narrower, and longest in the middle.
    x, f = face.surface(a, levels[-1])
    ahead = np.maximum(0, np.cos(a))
    for t in (0.35, 0.7, 1):
        ragged = 1 + 0.12 * np.sin(np.arange(columns) * 2.7)
        add(x * (1 - 0.45 * t), f * (1 - 0.18 * t) + thick * (1 - t), jaw - drop * t * ahead * ragged - 0.2, jaw_share(face, x, levels[-1], a), 0.75 + 0.25 * t)
        covers.append(covers[len(levels) - 1])
    tone = shade(h.hair_color, 1.12)
    for j in range(len(rows) - 1):
        for i in range(columns - 1):
            if covers[j][i] or covers[j + 1][i] or covers[j][i + 1] or covers[j + 1][i + 1]:
                skin.face([rows[j][i], rows[j][i + 1], rows[j + 1][i + 1], rows[j + 1][i]], tone)
    skin.sheets.append(([vert for row in rows[: len(levels)] for vert in row], Vector((0, -1, 0))))


def beard(skin, h, face, rng):
    """Hairs all over the jaw."""
    ribbons, left = face.detail.ribbons, face.detail.beard
    long, thick = (1.7, 0.55) if h.beard == "full" else (7.0, 0.7)
    if ribbons:
        beard_shell(skin, h, face, thick, 0.9 if h.beard == "full" else 6.5)
        # The shell is as long as the beard already.
        long = min(long, 4.5)
    x, z, luck = (np.array([rng.uniform(low, high) for _ in range(left * 8)]) for low, high in ((-6.2, 6.2), (0.3, 10), (0, 1)))
    a = face.angle(x, z)
    chosen = np.flatnonzero((z > face.jawline(a)) & ((np.abs(a) > 0.4) | (z < 6)) & (beard_cover(face, x, z, a) > luck))[:left]
    x, z, a = x[chosen], z[chosen], a[chosen]
    # Hairs lie on the shell, which is thin where it begins.
    thicks = thick * beard_cover(face, x, z, a)
    for x, z, a, f, part, thick in zip(*(v.tolist() for v in (x, z + face.lifted(x, z), a, face.on(x, z), jaw_share(face, x, z, a), thicks))):
        own = long * rng.uniform(0.7, 1.15) * (0.35 + 0.65 * max(0, math.cos(a)) * max(0, 1 - z / 9))
        out, root = Vector((math.sin(a), -math.cos(a), 0)), at(x, f, z)
        path = []
        for t in (0, 0.35, 0.7, 1):
            off = 0.08 + thick * (0.6 + 0.6 * min(1, 2 * t)) if ribbons else 0.4 * (t * own) ** 0.6 * (1 - 0.35 * t)
            path.append(root + (out * off - Vector((0.03 * x * t * own, 0, t * own * 0.9))) * CM)
        strand(skin, face, path, rng.uniform(0.05, 0.1) * CM, shade(h.hair_color, rng.uniform(0.7, 1.3)), mix("head", "jaw", part))


def brows(skin, h, face, rng):
    """Some hairs that stand out from the painted ones."""
    bushy = 0.45 + 1.1 * h.eyebrows
    for side in (1, -1):
        count = int(150 * bushy)
        t = np.array([rng.betavariate(1.2, 1.4) for _ in range(count)])[:, None]
        slip, own = np.array([(rng.gauss(0, 0.13), rng.uniform(0.45, 0.8)) for _ in range(count)]).T[:, :, None]
        k = np.arange(3)[None, :]
        lean = 1.2 * (1 - t) ** 2.2 - 0.02 - 0.08 * k
        x, z = brow_line(face, t)
        x, z = x + np.cos(lean) * own * k / 2, z + slip * bushy * (1 - 0.6 * t) + np.sin(lean) * own * k / 2
        f = face.on(x, z) + 0.03 + 0.09 * bushy * np.sin(k * 1.2)
        for path in np.dstack([side * x, f, z]):
            strand(skin, face, [at(*p) for p in path], 0.028 * CM, shade(h.hair_color, rng.uniform(0.45, 0.95)), {"head": 1})


def mask(skin, h, face):
    """A cloth over nose and mouth, tied behind, with a tip that hangs down in front."""
    rows = []
    for j, z in enumerate((-3.4, -1.8, -0.4, 1, 2.6, 4.2, 5.8, 7.2, 8.4, 9.4, 9.7)):
        row = []
        for i in range(40):
            a = 2 * math.pi * i / 40 - math.pi
            low, ahead = max(z, 0.4), max(0, math.cos(a))
            grow = 1.0 + 0.25 * math.sin(i * 1.9 + j * 0.8) - 0.5 * (j == 10)
            if h.hair == "long":
                grow -= 0.9 * smooth(-math.cos(a) * 1.5)  # below the hair that hangs down
            x, f = (float(v) for v in outside(face, a, low, float(grow)))
            # Over the nose it is a tent.
            f += 2.5 * bump(x, 2.6) * bump(z - 8.4, 2.6) * ahead
            height = z - 3.6 * ahead**3 * max(0, 1 - z) / 4.4 + 0.5 * (1 - ahead) * (z < 1) * (1 - z)
            row.append(skin.point(at(x, f, height), mix("head", "jaw", 0.5 * float(jaw_share(face, x, np.array(low), a)))))
        rows.append(row)
    light = blend(h.mask, "#efe6d2", 0.45)
    skin.grid(rows, lambda row, _column: light if row in (1, 8) else h.mask)


def glasses_at(h):
    """How far apart the lenses are, how big, and how far in front."""
    return (EYE[0] + (h.eye_spacing - 0.5) * 0.7 + 0.1) * CM, 2.3 * CM, 0.0123 - 9.9 * CM


def draw(skin, h, rng, detail, neck_thick):
    """Everything but hats and glasses, with the neck down to the collar. Tails and braids are those of `human.py`."""
    face = Face(h, rng, DETAILS[detail])
    skin.paint(painted(h, face, np.random.default_rng(h.seed)), WHITE, FACE_WIDE)
    head(skin, h, face, neck_thick)
    inside_mouth(skin, h, face, rng)
    eyes(skin, h, face, rng)
    ears(skin, h, face)
    brows(skin, h, face, rng)
    hair(skin, h, face, rng)
    if h.beard in ("full", "long"):
        beard(skin, h, face, rng)
    if h.beard in ("moustache", "full", "long"):
        moustache(skin, h, face, rng)
    if h.mask:
        mask(skin, h, face)
    for _ in range(h.warts):
        x, z, r = rng.uniform(-5, 5), rng.uniform(2, 15), rng.uniform(0.1, 0.24) * CM
        skin.ball(at(x, face.on(x, z), z), (r, r * 0.7, r), shade(blend(h.skin, "#7a4436", 0.4), 0.95), {"head": 1}, 8, 5)
