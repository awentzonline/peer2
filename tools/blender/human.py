"""Generates rigged humans: from a description, a skinned mesh with a face, clothes and a skeleton.

A `Human` is all numbers, colours and names of clothes, which `traits.py` describes for the designer. `Human.random(seed)` makes one up, and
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

import portrait
from mathutils import Vector
from modeling import export, reset, rig
from skin import Skin, blend, bump, curve, mix, shade
from traits import amount, choice, color, count, flag

HEIGHT = 1.75
HEAD_PIVOT = (0, 0.01, 1.47)

SKINS = ["#f0c8a8", "#e3b08a", "#d9a07a", "#c98f6a", "#a9714d", "#8a5a3c", "#6b4530"]
UNDEAD = ["#86a45f", "#8fae9a", "#a3a88a", "#9a9fb5"]
"""Of those who were put together from others."""
HAIRS = ["#2a1c14", "#4a2f1a", "#6b4423", "#a4602c", "#c98f4a", "#d8c080", "#8c8880", "#dcd8ce"]
CLOTHS = ["#a04a38", "#5b7a94", "#c9b68c", "#7fa06a", "#7d4a5e", "#c98a3c", "#6d7f8a", "#8a6a9a"]
IRISES = ["#5a7a8a", "#6b4a2b", "#5f7a45", "#3a2a1c"]
HAT_COLORS = ["#7a5c3a", "#4e4438", "#2a2628", "#8a7a5c"]
EARTHS = ["#4b5a6e", "#54483a", "#6b5236", "#3a3a44", "#5d5140", "#46543f"]


STYLES = ["cartoon", "realistic"]
HAIRSTYLES = ["none", "fringe", "short", "swept", "curly", "long", "bun", "braids", "mullet", "flat", "beehive"]
PATTERNS = ["plain", "stripes", "pinstripes", "checks", "plaid", "camouflage"]
HATS = ["none", "wide", "cap", "bonnet", "coonskin", "top", "trucker"]


@dataclass
class Human:
    style: str = choice("cartoon", "Style", STYLES, "Realistic has a finer head, painted skin and single hairs")

    # Without other limits: from 0 to 1, with 0.5 for nobody in particular.
    height: float = amount(1.75, "Body", "In metres. Nobody is born with more than 2.05", 1.4, 2.4)
    fat: float = amount(0.3, "Body")
    muscle: float = amount(0.4, "Body")
    bust: float = amount(0.0, "Body")
    skin: str = color("#d9a07a", "Body", [*SKINS, *UNDEAD])

    head: float = amount(1.18, "Face", "Size of the head. Above 1.1 is a caricature", 0.95, 1.4)
    face_length: float = amount(0.5, "Face")
    jaw: float = amount(0.5, "Face", "How wide it is")
    jaw_corners: float = amount(0.5, "Face", "From round to square")
    chin: float = amount(0.4, "Face")
    cheeks: float = amount(0.4, "Face", "How full they are")
    cheekbones: float = amount(0.5, "Face")
    brow: float = amount(0.5, "Face", "How far it stands out")
    brow_tilt: float = amount(0.5, "Face", "From worried to angry")
    eyebrows: float = amount(0.5, "Face", "How bushy they are")
    nose: float = amount(0.5, "Face", "How long it is")
    nose_width: float = amount(0.5, "Face")
    nose_bridge: float = amount(0.5, "Face", "From a hollow to a hump")
    nose_tip: float = amount(0.5, "Face", "From drooping to turned up")
    ears: float = amount(0.5, "Face")
    eyes: float = amount(0.5, "Face")
    eye_spacing: float = amount(0.5, "Face")
    squint: float = amount(0.0, "Face", "Narrows the eyes from below as well, as in the sun")
    iris: str = color("#5a7a8a", "Face", IRISES)
    lids: float = amount(0.35, "Face", "How sleepy: 0 is wide awake, 1 is nearly asleep")
    mouth: float = amount(0.5, "Face", "How wide it is")
    lips: float = amount(0.5, "Face", "How full they are")
    smile: float = amount(0.5, "Face", "Below the middle it is a frown")
    wrinkles: float = amount(0.0, "Face")
    freckles: float = amount(0.0, "Face")
    missing_teeth: int = count(0, "Face", 9)
    warts: int = count(0, "Face", 12)

    hair: str = choice("short", "Hair", HAIRSTYLES, "Fringe is a bald top")
    hair_color: str = color("#4a2f1a", "Hair", HAIRS)
    beard: str = choice("none", "Hair", ["none", "stubble", "moustache", "full", "long"])
    moustache: float = amount(0.5, "Hair", "How thick it is, also as part of a beard")
    moustache_droop: float = amount(0.5, "Hair", "From turned up to hanging down")

    shirt: str = color("#c9b68c", "Clothes", CLOTHS)
    pattern: str = choice("plain", "Clothes", PATTERNS)
    collar: str = choice("folded", "Clothes", ["folded", "band"], "Not visible under a scarf")
    rolled: bool = flag(False, "Clothes", "Sleeves up. Not with a skirt or fringes")
    sleeveless: bool = flag(False, "Clothes", "Bare arms, up to the shoulders. Not with a skirt or fringes")
    trousers: str = color("#4b5a6e", "Clothes", EARTHS)
    boots: str = color("#33241a", "Clothes", ["#33241a", "#1f1a18", "#5a3d26"])
    patches: int = count(2, "Clothes", 8)

    hat: str = choice("none", "Extras", HATS)
    hat_color: str = color("#7a5c3a", "Extras", HAT_COLORS)
    hat_front: str = color("#e9e3d2", "Extras", ["#e9e3d2", "#d8a53a", "#c8683a"], "The front of a trucker hat")
    vest: str | None = color(None, "Extras", EARTHS)
    braces: str | None = color(None, "Extras", EARTHS, "Not visible under a vest")
    overalls: str | None = color(None, "Extras", ["#4a6486", "#38495f", "#6b5a42"], "A bib with straps, for trousers of the same colour")
    scarf: str | None = color(None, "Extras", CLOTHS)
    skirt: str | None = color(None, "Extras", CLOTHS, "Makes a dress, with the shirt in the same colour")
    apron: str | None = color(None, "Extras", ["#e6dcc4", "#b9a98a"], "Only over a skirt")
    coat: str | None = color(None, "Extras", ["#2b2a33", "#3d3028", "#34402f", "#5a2a30"], "Open in front, and too short in the sleeves. Not with a skirt")
    fringe: str | None = color(None, "Extras", ["#8f6535", "#6b4a2b"], "On shirt and trousers, as on buckskin")
    mask: str | None = color(None, "Extras", CLOTHS)
    glasses: str | None = color(None, "Extras", ["#c9a24a", "#8c8880", "#2a2628"], "The colour of the wire")
    lenses: str | None = color(None, "Extras", ["#15171a", "#4a3a1c", "#2c4a5c"], "Makes sunglasses, if there are glasses")

    stitches: int = count(0, "Quirks", 5, "Where somebody was sewn together: three on the face, which has to be a cartoon, then the wrists")
    bolts: str | None = color(None, "Quirks", ["#9aa3ad", "#a5613a"], "In the neck, for the lightning. Only cartoons have them")

    seed: int = count(1, "Quirks", 9999, "For everything not worth a number: crooked noses, tempers, where warts and patches are")

    @staticmethod
    def random(seed, **fixed):
        """Somebody new. The same seed is the same person; `fixed` decides what matters to you."""
        rng = random.Random(seed)
        woman = fixed.pop("woman", rng.random() < 0.45)
        old = fixed.pop("old", rng.random() < 0.25)
        realistic = fixed.pop("realistic", random.Random(seed + 31).random() < 0.5)
        redneck = fixed.pop("redneck", False)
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
            iris=rng.choice(IRISES),
            hair_color=hair if old or SKINS.index(skin) < 4 else rng.choice(HAIRS[:2]),
            hair=rng.choice(["long", "bun", "braids"] if woman else ["none", "fringe", "short", "short", "long"]),
            beard="none" if woman else rng.choice(["none", "stubble", "moustache", "full", "long"]),
            shirt=rng.choice(CLOTHS),
            trousers=rng.choice(EARTHS),
            hat=rng.choice(["none", "bonnet", "bonnet"] if woman else ["none", "wide", "wide", "cap", "top"]),
            hat_color=rng.choice(HAT_COLORS),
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
        # With dice of their own: they came later, and nobody should change for them.
        taste = random.Random(seed + 7919)
        person.pattern = taste.choice(["plain", "stripes", "checks", "plain"])
        person.rolled = not woman and taste.random() < 0.4
        face = random.Random(seed + 104729)
        for trait in ("face_length", "jaw_corners", "cheekbones", "brow_tilt", "eyebrows", "nose_bridge", "nose_tip", "eye_spacing", "lips", "smile"):
            setattr(person, trait, min(1, max(0, face.gauss(0.5, 0.13 if realistic else 0.22))))
        person.eyebrows *= 0.7 if woman else 1.1
        person.eyebrows = min(1, person.eyebrows)
        person.wrinkles = face.uniform(0.5, 1) if old else face.choice([0, 0, 0.15, 0.3])
        person.freckles = face.uniform(0.2, 0.9) if SKINS.index(skin) < 3 and face.random() < 0.3 else 0
        person.moustache, person.moustache_droop = face.random(), face.random()
        if person.hair == "short":
            person.hair = face.choice(["short", "swept", "curly"])
        person.collar = face.choice(["folded", "folded", "band"])
        if face.random() < (0.35 if old else 0.08):
            person.glasses = face.choice(["#c9a24a", "#8c8880", "#2a2628"])
        if redneck:
            person = person.countrified(woman)
        if realistic:
            person = person.toned_down()
        return replace(person, **fixed)

    def countrified(self, woman=False):
        """The same person, had they grown up with pickup trucks."""
        dice = random.Random(self.seed + 6151)
        denim, loud = ["#4a6486", "#38495f", "#5c7391"], ["#a8322a", "#2f5a3c", "#c07a2c", "#3b4f7a", "#7a2f3a"]
        sleeveless = dice.random() < 0.45
        shirt = dice.choice(["#e6e0d0", "#b9b4a6", *loud]) if sleeveless else dice.choice(loud)
        person = replace(
            self, skirt=None, apron=None, vest=None, braces=None, scarf=None, collar="band" if sleeveless else "folded",
            shirt=shirt, sleeveless=sleeveless, rolled=dice.random() < 0.6,
            pattern=dice.choice(["plain", "plain", "camouflage"] if sleeveless else ["plaid", "plaid", "camouflage", "checks"]),
            trousers=dice.choice(denim), overalls=dice.choice([None, None, *denim]),
            hat=dice.choice(["trucker", "trucker", "trucker", "none", "wide", "coonskin"]),
            hat_color=dice.choice(["#a8322a", "#2f4a3a", "#2b3550", "#23211f", "#7a5a2c"]),
            hat_front=dice.choice(["#e9e3d2", "#e9e3d2", "#d8a53a", "#c8683a"]),
            hair=dice.choice(["long", "braids", "curly"] if woman else ["mullet", "mullet", "long", "short", "none"]),
            beard="none" if woman else dice.choice(["stubble", "moustache", "full", "long", "long"]),
            moustache_droop=dice.uniform(0.6, 1),
            missing_teeth=max(self.missing_teeth, dice.choice([1, 2, 4])),
            glasses="#2a2628" if (shades := dice.random() < 0.3) else self.glasses,
            lenses="#15171a" if shades else None,
        )  # fmt: skip
        if person.pattern == "camouflage":
            person.shirt = "#6f7350"
        return person

    def toned_down(self):
        """The realistic version of a caricature, which exaggerates what people have."""
        middles = dict.fromkeys(("fat", "jaw", "chin", "cheeks", "brow", "nose", "nose_width", "ears", "eyes", "mouth"), 0.45)
        softer = {trait: middle + (getattr(self, trait) - middle) * 0.6 for trait, middle in {**middles, "lids": 0.35}.items()}
        return replace(self, style="realistic", head=1.18, warts=self.warts // 3, missing_teeth=self.missing_teeth // 3, **softer)


# What the character designer asks a generator for; see casting.py.
Design = Human
LEANINGS = {"woman": ("Man", "Woman"), "old": ("Young", "Old"), "realistic": ("Cartoon", "Realistic"), "redneck": ("Townsfolk", "Redneck")}
ROOT, FACE = "hips", "eyes"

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
            x, y, z = (p + (v - p) * head_size(human) for v, p in zip((x, y, z), HEAD_PIVOT))
            z = HEAD_PIVOT[2] + (z - HEAD_PIVOT[2]) * stretch_of(human)
        found[name] = (parent, (x * k, y * k, z * k))
    return found


def head_size(human):
    """How much bigger than its model, which `head` measures. A realistic one is as big as in life."""
    return human.head * (portrait.SIZE / 1.18 if human.style == "realistic" else 1)


def stretch_of(human):
    """How much longer the head is than usual."""
    return 1 + (human.face_length - 0.5) * 0.3


def shoulder_of(human):
    """Far enough out for the arms to hang next to the belly."""
    if human.style == "realistic":
        # Caricatures have big heads, and shoulders to carry them.
        return max(0.158 - 0.012 * bool(human.skirt or human.bust) + 0.035 * human.muscle, belly_of(human)[0] + 0.01)
    return max(0.178 + 0.05 * human.muscle, belly_of(human)[0] + 0.012)


def belly_of(human):
    """Half the width, and how far it hangs out in front."""
    slim = 0.014 if human.style == "realistic" else 0
    return 0.145 - slim + 0.1 * human.fat, 0.1 + 0.24 * human.fat**1.5


def neck_of(human):
    """Its radius."""
    if human.style == "realistic":
        return 0.045 - 0.006 * bool(human.skirt or human.bust) + 0.014 * human.muscle + 0.013 * human.fat
    return 0.052 + 0.016 * human.muscle + 0.014 * human.fat


def flushed(skin, amount):
    """Skin with more blood in it. What is red on pale skin is hardly warmer on dark skin."""
    red, green, blue = (int(skin[i : i + 2], 16) for i in (1, 3, 5))
    if green > red or blue > red:
        # The blood of the undead has seen better days.
        return blend(skin, shade(skin, 0.72), amount)
    light = (red + green + blue) / 765
    pale = min(1, max(0, (light - 0.3) / 0.45))
    warm = blend(shade(skin, 0.88), "#b8463a", 0.12 + 0.88 * pale)
    return blend(skin, warm, amount * (0.55 + 0.45 * pale))


# ---- Body ----


def cloth(color, pattern, row, column):
    """What a piece of a shirt or dress is dyed like."""
    if pattern == "stripes":
        return shade(color, 0.76) if column % 3 == 0 else color
    if pattern == "checks":
        return shade(color, 1.12 - 0.2 * ((row % 2) + (column % 2)))
    if pattern == "plaid":
        # Dark bands both ways, darkest where they cross, and a thin pale line between them.
        across, along = row % 4 < 2, column % 4 < 2
        if across and along:
            return shade(color, 0.3)
        if across or along:
            return shade(color, 0.62)
        return blend(color, "#efe6d2", 0.3) if (row + column) % 4 == 1 else color
    if pattern == "camouflage":
        spot = math.sin(row * 1.9 + column * 0.8) + math.sin(column * 1.7 - row * 0.6 + 2) + 0.6 * math.sin(row * 3.1 + column * 2.3)
        return blend(color, "#2f2a20", 0.75) if spot > 1.05 else blend(color, "#3f5230", 0.8) if spot > 0.1 else blend(color, "#b3a57c", 0.55) if spot < -1.2 else color
    return color


def coat_of(h):
    return None if h.skirt or h.fringe else h.coat


def bare_arms(h):
    return h.sleeveless and not h.fringe and not h.skirt and not coat_of(h)


def shares(z):
    """Which bones a point of the trunk at this height follows."""
    if z < 0.98:
        return mix("hips", "spine", (z - 0.84) / 0.12)
    return mix("spine", "chest", (z - 1.06) / 0.14)


SIDES = 24


def trunk(h):
    """The surface of the body with a shirt on: a function of the height, the angle around it (0 in
    front, growing to its left) and how far above the surface."""
    wide, front = belly_of(h)
    s, waist = (0.9 if h.style == "realistic" else 1) * (1 + 0.22 * h.muscle), 0.93 if h.skirt else 1
    broad = shoulder_of(h)
    # Height, half width, front, back.
    profile = [
        (0.785, 0.05, 0.045, 0.05),
        (0.81, 0.1 + 0.03 * h.fat, 0.08, 0.1 + 0.03 * h.fat),
        (0.85, 0.148 + 0.06 * h.fat, 0.105 + 0.03 * h.fat, 0.13 + 0.05 * h.fat),
        (0.9, 0.152 + 0.07 * h.fat, 0.105 + 0.1 * h.fat, 0.125 + 0.05 * h.fat),
        (0.96, wide * 0.97 * waist, front * 0.92, 0.104 + 0.03 * h.fat),
        (1.04, wide * waist, front, 0.1 + 0.03 * h.fat),
        (1.13, 0.5 * (wide + 0.165 * s), 0.55 * front + 0.055, 0.108),
        (1.22, 0.166 * s, 0.112 + 0.055 * h.bust + 0.04 * h.fat, 0.118),
        (1.3, 0.174 * s, 0.108 + 0.03 * h.bust, 0.12),
        (1.35, broad * 0.93, 0.092, 0.11),
        (1.385, broad * 0.76, 0.08, 0.096),
        (1.415, broad * 0.5, 0.072, 0.082),
        (1.435, 0.078, 0.066, 0.07),
        (1.455, 0.064, 0.058, 0.062),
    ]

    def surface(z, a, grow=0.0):
        half, fore, back = curve(profile, z)
        x, y = math.sin(a), -math.cos(a)
        return Vector((x * (half + grow), y * ((fore if y < 0 else back) + grow), z))

    return surface


def torso(skin, h, rng):
    surface = trunk(h)

    def strip(heights, angles, color, grow=0.0, closed=False, thick=0.0):
        """A piece of cloth on the trunk. With `thick`, its edges are turned in."""
        rows = [[skin.point(surface(z, a, grow), shares(z)) for a in angles(z)] for z in heights]
        skin.grid(rows, color, closed=closed)
        if thick:
            around = [*rows[0], *(row[-1] for row in rows[1:]), *reversed(rows[-1][:-1]), *(row[0] for row in reversed(rows[1:-1]))]
            under = []
            for vert in around:
                x, y, z = vert.co
                under.append(skin.point((x * (1 - thick * 8), y * (1 - thick * 8), z), shares(z)))
            tone = color(0, 0) if callable(color) else color
            skin.grid([around, under], shade(tone, 0.8))
        return rows

    def circle(_z, sides=SIDES):
        return [2 * math.pi * i / sides for i in range(sides)]

    def between(low, high, count):
        return lambda _z=0: [low + (high - low) * i / count for i in range(count + 1)]

    heights = [0.785, 0.81, 0.84, 0.88, 0.925, 0.96, 0.985, 1.01, 1.045, 1.08, 1.115, 1.15, 1.185, 1.22, 1.255, 1.29, 1.325, 1.355,
               1.38, 1.4, 1.42, 1.438, 1.455]  # fmt: skip
    rows = []
    for j, z in enumerate(heights):
        # A shirt bulges over the belt and falls in folds from there.
        loose = 0.007 * bump(z - 0.985, 0.022) + 0.0
        row = []
        for i, a in enumerate(circle(z)):
            fold = 0.005 * math.sin(i * 2.4 + h.seed) * bump(z - 1.03, 0.07) + 0.0035 * math.sin(i * 1.7 + z * 60) * bump(z - 1.3, 0.09)
            row.append(skin.point(surface(z, a, loose + fold), shares(z)))
        rows.append(row)

    pattern = "plain" if h.fringe else h.pattern

    def dyed(row, column):
        if heights[row] < 0.925 and not h.skirt:
            return h.overalls or h.trousers
        return cloth(h.shirt, pattern, row, column)

    skin.grid(rows, dyed, caps=(True, True))

    if pattern == "pinstripes":
        ends = heights[4 if not h.skirt else 0 : -3]
        for i in range(18):
            a = 2 * math.pi * (i + 0.5) / 18
            strip(ends, between(a - 0.011, a + 0.011, 1), shade(h.shirt, 0.35), 0.0035)

    for _ in range(h.patches):
        z, a = rng.uniform(1.0, 1.24), rng.uniform(0.3, 1.1) * rng.choice([1, -1]) + rng.choice([0, math.pi])
        tone = rng.choice([blend(h.shirt, "#8a7a5c", 0.6), shade(h.shirt, 0.7), "#8d6f4a"])
        strip([z - 0.035, z, z + 0.035], between(a - 0.24, a + 0.24, 3), tone, 0.008, thick=0.01)

    if h.overalls and not h.skirt:
        # A bib with a pocket, and straps that cross on the back.
        denim, brass, seam = h.overalls, "#c9a24a", shade(h.overalls, 1.35)
        strip([0.9, 0.93, 0.965, 0.985], circle, denim, 0.012, True)
        strip([0.98, 1.02, 1.06, 1.1, 1.14, 1.18, 1.215, 1.24], lambda z: [x * (0.86 - 1.05 * (z - 0.98)) for x in (-1, -0.66, -0.33, 0, 0.33, 0.66, 1)],
              lambda row, _column: seam if row == 6 else denim, 0.014, thick=0.006)  # fmt: skip
        strip([1.1, 1.14, 1.18, 1.2], between(-0.3, 0.3, 4), lambda row, _column: seam if row == 2 else shade(denim, 0.86), 0.02, thick=0.004)
        for sign in (1, -1):
            for ends in (((1.2, 0.5), (1.393, 0.62)), ((0.97, math.pi + 0.12), (1.393, math.pi - 0.62))):
                (low, start), (high, end) = ends

                def band(z, low=low, high=high, start=start, end=end, sign=sign):
                    middle = start + (end - start) * (z - low) / (high - low)
                    return [sign * (middle + side * 0.1) for side in (-1, 0, 1)]

                strip([low + (high - low) * i / 7 for i in range(8)], band, shade(denim, 0.9), 0.019, thick=0.005)
            skin.ball(surface(1.215, sign * 0.5, 0.026), (0.013, 0.006, 0.013), brass, shares(1.215), 8, 3)
    else:
        # Belt, buckle and loops.
        strip([0.922, 0.93, 0.962, 0.97], circle, "#3b2616", 0.012, True)
        if not h.skirt:
            front = surface(0.946, 0, 0.014).y
            skin.tube([(x * 0.024, front - 0.004, 0.946 + z * 0.02) for x, z in ((-1, -1), (1, -1), (1, 1), (-1, 1), (-1, -1))],
                      [0.0045] * 5, "#d0a94c", {"spine": 1}, 5)  # fmt: skip
            skin.tube([(0, front - 0.004, 0.948), (0.022, front - 0.007, 0.946)], [0.003, 0.003], "#d0a94c", {"spine": 1}, 4)
            for a in (0.5, 1.6, 2.6, -0.5, -1.6, -2.6):
                strip([0.915, 0.976], between(a - 0.05, a + 0.05, 1), shade(h.trousers, 0.85), 0.017)

    buttons = "#e6dcc4"
    if h.vest:
        # Buttoned over the belly, with a collar that opens above it.
        def open_front(z):
            gap = 0.05 + 0.62 * max(0, (z - 1.13) / 0.25) ** 0.8 + 0.3 * max(0, (0.96 - z) / 0.05) ** 1.5
            return [gap + (2 * math.pi - 2 * gap) * i / 24 for i in range(25)]

        tall = [0.905, 0.93, 0.96, 1.0, 1.045, 1.09, 1.13, 1.17, 1.21, 1.25, 1.29, 1.33, 1.36, 1.385]
        back = shade(h.vest, 0.82)
        strip(tall, open_front, lambda _row, column: back if 7 <= column <= 16 else h.vest, 0.017, thick=0.008)
        for sign in (1, -1):
            lapel = [[skin.point(surface(z, sign * (open_front(z)[0] + f * wide), 0.021 + f * 0.004), shares(z)) for f in (0, 0.5, 1)]
                     for z, wide in ((1.13, 0.02), (1.19, 0.2), (1.25, 0.32), (1.31, 0.34), (1.36, 0.3), (1.385, 0.24))]  # fmt: skip
            skin.grid(lapel, shade(h.vest, 1.25), closed=False)
            strip([1.0, 1.012], between(sign * 0.45, sign * 0.95, 3), shade(h.vest, 0.6), 0.022)
        for i in range(4):
            z = 0.965 + i * 0.05
            skin.ball(surface(z, 0.1, 0.02), (0.008, 0.005, 0.008), "#c9a24a", shares(z), 6, 3)
        chain = [surface(z, a, 0.026) for a, z in ((0.1, 1.06), (0.3, 1.028), (0.5, 1.018), (0.7, 1.012))]
        skin.tube(chain, [0.0035] * 4, "#d8b34f", [shares(1.03)] * 4, 4)
    if coat_of(h):
        # Hangs open, over whatever is below, with wide lapels.
        def hanging(z):
            gap = 0.3 + 0.32 * max(0, (z - 1.13) / 0.25) ** 0.8 + 0.35 * max(0, (0.98 - z) / 0.2)
            return [gap + (2 * math.pi - 2 * gap) * i / 24 for i in range(25)]

        tall = [0.78, 0.81, 0.85, 0.89, 0.93, 0.97, 1.01, 1.05, 1.09, 1.13, 1.17, 1.21, 1.25, 1.29, 1.33, 1.36, 1.39]
        rows = [[skin.point(surface(max(z, 0.87), a, 0.026 + 0.16 * max(0, 0.95 - z) + 0.004 * math.sin(i * 2.1 + z * 9)) + Vector((0, 0, min(0, z - 0.87))), shares(z))
                 for i, a in enumerate(hanging(z))] for z in tall]  # fmt: skip
        skin.grid(rows, lambda _row, column: shade(h.coat, 0.86) if column in (0, 23) else h.coat, closed=False)
        for sign in (1, -1):
            lapel = [[skin.point(surface(z, sign * (hanging(z)[0] + f * wide), 0.031 + f * 0.006), shares(z)) for f in (-0.1, 0.5, 1)]
                     for z, wide in ((1.05, 0.03), (1.12, 0.22), (1.19, 0.36), (1.26, 0.42), (1.32, 0.4), (1.36, 0.34), (1.39, 0.26))]  # fmt: skip
            skin.grid(lapel, shade(h.coat, 1.5), closed=False)
            strip([0.965, 0.98, 1.0], between(sign * 0.75, sign * 1.2, 3), shade(h.coat, 0.7), 0.034, thick=0.005)
            for z in (0.98, 1.05):
                skin.ball(surface(z, sign * (hanging(z)[0] + 0.07), 0.031), (0.012, 0.007, 0.012), "#8c8880", shares(z), 8, 3)
    if h.braces:
        for sign in (1, -1):
            for near, far in ((0.52, 0.62), (math.pi - 0.3, math.pi - 0.62)):
                def band(z, near=near, far=far, sign=sign):  # fmt: skip
                    middle = near + (far - near) * (z - 0.96) / 0.43
                    return [sign * (middle + side * 0.085) for side in (-1, 0, 1)]

                strip([0.955, 1.0, 1.05, 1.1, 1.15, 1.2, 1.25, 1.3, 1.34, 1.37, 1.393], band, h.braces, 0.011, thick=0.006)
                skin.ball(surface(0.985, sign * near, 0.014), (0.01, 0.006, 0.01), "#c9a24a", {"spine": 1}, 6, 3)
    if not h.vest and not h.fringe and not bare_arms(h):
        # The strip that the buttons are on.
        strip([0.99, 1.06, 1.12, 1.18, 1.24, 1.3, 1.36, 1.4], between(-0.12, 0.12, 2), shade(h.shirt, 0.88), 0.006, thick=0.004)
        for i in range(5):
            z = 1.05 + i * 0.075
            skin.ball(surface(z, 0, 0.009), (0.008, 0.005, 0.008), buttons, shares(z), 6, 3)
        if not h.skirt and not h.braces and not h.overalls:
            a = 0.62
            strip([1.17, 1.2, 1.245], between(a - 0.24, a + 0.24, 3), shade(h.shirt, 0.9), 0.007, thick=0.006)
            strip([1.228, 1.25], between(a - 0.26, a + 0.26, 3), shade(h.shirt, 0.78), 0.011, thick=0.006)
    if h.fringe:
        # A yoke with fringes all around, and laces at the neck.
        for i in range(30):
            a = 2 * math.pi * i / 30
            z = 1.23 - 0.03 * abs(math.cos(a))
            corners = [surface(z, a - 0.09, 0.006), surface(z, a + 0.09, 0.006), surface(z - 0.085, a, 0.014)]
            skin.face([skin.point(p, shares(z)) for p in corners], h.fringe if i % 2 else shade(h.fringe, 0.85), False)
        strip([1.36, 1.3, 1.25], lambda z: [x * (1.365 - z) * 1.4 for x in (-1, 0, 1)], shade(h.shirt, 0.5), 0.004)
        for i in range(3):
            z = 1.27 + i * 0.03
            skin.tube([surface(z, -0.12, 0.007), surface(z + 0.018, 0.12, 0.007)], [0.003, 0.003], "#e0cfa4", shares(z), 4)
    real = h.style == "realistic"
    neck = neck_of(h)
    if h.scarf:
        rings = [(1.375, 0.135), (1.4, 0.128), (1.425, 0.112), (1.45, 0.095), (1.47, neck + 0.018), (1.462, neck + 0.004)]
        rows = [[skin.point((math.sin(a) * r * (1 + 0.05 * math.sin(i * 2.1 + j)), 0.008 - math.cos(a) * r * 0.95, z), {"chest": 1})
                 for i, a in enumerate(circle(z, 18))] for j, (z, r) in enumerate(rings)]  # fmt: skip
        skin.grid(rows, lambda row, _column: shade(h.scarf, 0.7 if row == 0 else 1))
        skin.ball((0, -0.125, 1.412), (0.024, 0.02, 0.022), h.scarf, {"chest": 1}, 8, 5)
        for x in (1, -1):
            tip = surface(1.26 - 0.02 * x, 0.2 * x, 0.02)
            skin.tube([(0.006 * x, -0.13, 1.405), (0.02 * x, -0.142, 1.35), tip], [0.012, 0.03, 0.012], h.scarf, {"chest": 1}, 6, flat=0.35)
    else:
        # A collar, folded over. Dresses have a round white one.
        white = "#ece4d0"
        tone = white if h.skirt else shade(h.shirt, 1.1)
        rows = []
        folded = ((1.44, neck + 0.012, 0), (1.482, neck + 0.01, 0), (1.486, neck + 0.017, 0), (1.45, neck + 0.034, 0.3), (1.418, neck + 0.05, 1))
        band = ((1.415, neck + 0.022, 0), (1.44, neck + 0.014, 0), (1.468, neck + 0.011, 0), (1.471, neck + 0.007, 0), (1.45, neck + 0.004, 0))
        if real:
            # Smaller, but never so narrow that the shirt comes through.
            least = (0, 0, 0, 0.082, 0.1)
            folded = [(1.45 + (z - 1.45) * 0.7, max(low, neck + (r - neck) * 0.75), tip * 0.8) for (z, r, tip), low in zip(folded, least)]
            band = ((1.432, neck + 0.034, 0), (1.445, neck + 0.02, 0), *band[2:])
        for z, r, tip in folded if h.collar == "folded" else band:
            row = []
            for i in range(19):
                a = 0.13 + (2 * math.pi - 0.26) * i / 18
                point = bump(min(a, 2 * math.pi - a) - 0.3, 0.3)
                low = z - tip * 0.034 * point
                row.append(skin.point((math.sin(a) * r * 1.02, 0.01 - math.cos(a) * r - tip * 0.018 * point, low), {"chest": 0.75, "neck": 0.25}))
            rows.append(row)
        skin.grid(rows, tone, closed=False)
        if h.skirt:
            skin.ball((0, -neck - 0.028, 1.435), (0.014, 0.008, 0.017), "#c9a24a", {"chest": 1}, 8, 4)
    if real:
        # The neck is part of the head. See `portrait.neck`.
        return
    skin.loft([((0, 0.012 - 0.006 * (z > 1.5), z), (neck * f, 0, 0), (0, neck * f, 0), w) for z, f, w in (
        (1.39, 1.25, {"chest": 1}), (1.42, 1.1, {"chest": 0.6, "neck": 0.4}), (1.45, 1.0, {"neck": 1}), (1.48, 0.98, mix("neck", "head", 0.3)),
        (1.51, 1.0, mix("neck", "head", 0.75)), (1.56, 1.05, {"head": 1}),
    )], h.skin, 14)  # fmt: skip
    if h.beard != "none" or h.fat < 0.4:
        # An Adam's apple. Only on those who are not too soft for one.
        if not h.skirt and not h.bust:
            skin.ball((0, 0.01 - neck * 0.97, 1.485), (0.012, 0.012, 0.014), h.skin, {"neck": 1}, 6, 4)


def skirt(skin, h):
    """Gathered at the waist, with folds that open towards the hem. An apron goes on top."""
    wide, front = belly_of(h)
    # Height, half width, front, back.
    profile = [(0.965, wide * 0.93 + 0.012, front * 0.92 + 0.013, 0.12 + 0.03 * h.fat),
               (0.92, wide + 0.03, front + 0.02, 0.15 + 0.04 * h.fat), (0.84, wide + 0.066, max(front, 0.14) + 0.04, 0.19 + 0.03 * h.fat),
               (0.72, max(0.24, wide + 0.08), max(0.2, front + 0.05), 0.24), (0.56, 0.285, 0.255, 0.275), (0.38, 0.315, 0.285, 0.3),
               (0.2, 0.335, 0.31, 0.325), (0.12, 0.345, 0.32, 0.335)]  # fmt: skip

    def cone(heights, angles, grow=0.0, deep=1.0):
        rows = []
        for z in heights:
            half, fore, back = curve(profile, z)
            j = 4 * (0.95 - z) / 0.82
            row = []
            for i, a in enumerate(angles(z)):
                fold = 1 + deep * 0.045 * min(1, j / 2.5) * math.cos(a * 14) + 0.012 * math.sin(a * 5 + h.seed)
                x, y = math.sin(a) * (half * fold + grow), -math.cos(a) * ((fore if math.cos(a) > 0 else back) * fold + grow)
                # Follows the legs, more so in front, where the knees push it.
                follow = min(1, max(0, 0.34 * j)) * (0.72 + 0.28 * math.cos(a))
                left, low = 0.5 + 0.5 * math.tanh(x * 7), 0.36 * max(0, j - 2)
                weights = {"hips": 1 - follow, "leg_L": follow * left * (1 - low), "leg_R": follow * (1 - left) * (1 - low),
                           "shin_L": follow * left * low, "shin_R": follow * (1 - left) * low}  # fmt: skip
                row.append(skin.point((x, y, z), weights))
            rows.append(row)
        return rows

    heights = [0.965, 0.93, 0.88, 0.82, 0.74, 0.65, 0.56, 0.47, 0.38, 0.3, 0.245, 0.225, 0.17, 0.12]
    sides = 42

    def dyed(row, column):
        if row == 10:
            return shade(h.skirt, 0.6)
        return cloth(shade(h.skirt, 0.84) if row > 10 else h.skirt, h.pattern, row, column)

    skin.grid(cone(heights, lambda _z: [2 * math.pi * i / sides for i in range(sides)]), dyed)
    if h.apron:
        # Point for point above the dress, so that this never comes through.
        across = [2 * math.pi * i / sides for i in range(-7, 8)]
        rows = cone([*heights[:9], 0.36, 0.33], lambda _z: across, 0.014)
        skin.grid(rows, lambda row, _column: shade(h.apron, 0.86 if row == 8 else 1), closed=False)
        surface = trunk(h)
        band = [[skin.point(surface(z, 2 * math.pi * i / SIDES, 0.017), {"spine": 1}) for i in range(SIDES)] for z in (0.925, 0.975)]
        skin.grid(band, shade(h.apron, 0.92))
        # The bow at the back.
        for x in (1, -1):
            back = surface(0.95, math.pi, 0.02).y
            skin.tube([(0, back, 0.95), (x * 0.045, back + 0.025, 0.972), (x * 0.08, back + 0.012, 0.955)], [0.01, 0.026, 0.012],
                      h.apron, {"spine": 1}, 6, flat=0.4)  # fmt: skip
            skin.tube([(0, back, 0.95), (x * 0.03, back + 0.05, 0.87), (x * 0.045, back + 0.085, 0.76)], [0.008, 0.017, 0.02],
                      shade(h.apron, 0.94), {"hips": 1}, 5, flat=0.25)  # fmt: skip


def arm(skin, h, side, x):
    far, out = math.copysign(shoulder_of(h), x), math.copysign(1, x)
    thick = (0.044 if h.style == "realistic" else 0.05) + 0.02 * h.muscle + 0.022 * h.fat
    up, low, hand = f"arm_{side}", f"fore_{side}", f"hand_{side}"
    puff = 0.16 if h.skirt else 0
    bared = bare_arms(h)
    coat = coat_of(h)
    rolled = bool(bared or coat or (h.rolled and not h.fringe and not h.skirt))
    cuff = 9 if bared else 0.885 if coat else 0.965 if rolled else 0.81
    sleeve, pattern = (coat, "plain") if coat else (h.shirt, "plain" if h.fringe else h.pattern)
    thick += 0.006 * bool(coat)
    # Height, size, how far inwards.
    shape = [(1.4, 0.3, -0.085), (1.385, 0.62, -0.062), (1.36, 0.86, -0.034), (1.32, 0.99 + puff, -0.012), (1.27, 1.06 + puff, -0.002),
             (1.21, 1.06 + puff * 0.7, 0), (1.14, 0.98, 0), (1.05, 0.93, 0), (0.98, 0.95, 0), (0.88, 0.84, 0), (0.8, 0.76, 0), (0.75, 0.7, 0)]  # fmt: skip
    heights = [1.4, 1.385, 1.362, 1.335, 1.3, 1.26, 1.22, 1.18, 1.14, 1.11, 1.085, 1.065, 1.045, 1.025, 1.0, 0.97, 0.935, 0.9, 0.865, 0.835, 0.8]

    def follows(z):
        if z > 1.3:
            return mix(up, "chest", ((z - 1.32) / 0.075) ** 1.0 if z > 1.32 else 0)
        return mix(up, low, (1.115 - z) / 0.13)

    def ring(z, grow=0.0, ripple=0.0, phase=0.0):
        size, inward = curve(shape, z)
        if rolled and z < min(0.94, cuff):
            # A bare arm gets as thin as the wrist.
            size += (0.03 / thick - size) * min(1, (min(0.94, cuff) - z) / (min(0.94, cuff) - 0.81))
        r = thick * size + grow
        row = []
        for i in range(12):
            a = 2 * math.pi * i / 12
            own = r + ripple * math.sin(phase + 2 * a)
            row.append(skin.point((far + inward * out + math.cos(a) * own, math.sin(a) * own * 1.08, z - 0.02 * max(0, (z - 1.25) / 0.14)),
                                  follows(z)))  # fmt: skip
        return row

    rows = []
    for j, z in enumerate(heights):
        # Creases around the elbow, and where the sleeve slides down.
        crease = 0.0045 * bump(z - 1.05, 0.06) + 0.004 * bump(z - cuff - 0.05, 0.06)
        bare = rolled and z < cuff
        rows.append(ring(z, -0.006 if bare else crease * (1 if j % 2 else -1), 0 if bare else 0.0025 + crease * 0.5, j * 1.9))
    skin.grid(rows, lambda row, column: h.skin if rolled and heights[row] < cuff + 0.01 else cloth(sleeve, pattern, row, column),
              caps=(True, True))  # fmt: skip
    if pattern == "pinstripes" and not bared:
        for i in range(8):
            line = [rows[j][(i * 3 // 2) % 12].co for j, z in enumerate(heights) if (not rolled or z > cuff + 0.03) and j > 1]
            away = [p + (p - Vector((far + curve(shape, z)[1] * out, 0, p.z))).normalized() * 0.0015 for p, z in zip(line, heights[2:])]
            skin.tube(away, [0.0014] * len(away), shade(h.shirt, 0.35), [follows(z) for z in heights[2 : 2 + len(away)]], 3)
    tone = "#ece4d0" if h.skirt else shade(sleeve, 0.86)
    if rolled:
        edge = [ring(cuff + up, grow) for up, grow in ((0.03, 0.004), (0.025, 0.013), (0, 0.015), (-0.02, 0.013), (-0.022, 0.002))]
    else:
        edge = [ring(z, grow) for z, grow in ((0.832, 0.002), (0.828, 0.008), (0.79, 0.011), (0.762, 0.012), (0.76, 0.002))]
    if not bared:
        skin.grid(edge, tone)
    if not rolled and not h.fringe:
        skin.ball((far + out * (thick * 0.74 + 0.011), 0.01, 0.795), (0.004, 0.008, 0.008), "#e6dcc4", {low: 1}, 6, 3)
    if h.fringe:
        for i in range(14):
            z = 1.29 - i * 0.034
            bone = {up: 1} if z > 1.05 else {low: 1}
            edge = far + out * thick * (curve(shape, z)[0] - 0.05)
            skin.face([skin.point(p, bone) for p in ((edge, 0.022, z + 0.012), (edge, 0.018, z - 0.02), (edge + out * 0.05, 0.035, z - 0.075))],
                      h.fringe if i % 2 else shade(h.fringe, 0.82), False)  # fmt: skip

    # A hand with loosely bent fingers, which also looks right around a rifle.
    grip = {hand: 1}
    knuckles = flushed(h.skin, 0.16)
    skin.loft([((far + inx, y, z), (0.021 * f, 0, 0), (0, 0.038 * g, 0), mix(low, hand, t)) for z, f, g, y, inx, t in (
        (0.805, 1.15, 0.72, 0, 0, 0.15), (0.77, 1.02, 0.66, 0, 0, 0.45), (0.745, 0.98, 0.68, 0, 0, 0.75), (0.722, 1.05, 0.95, -0.002, 0, 1),
        (0.695, 1.12, 1.14, -0.004, 0, 1), (0.668, 1.0, 1.14, -0.003, 0, 1), (0.652, 0.7, 0.98, -0.003, 0, 1),
    )], lambda row, _column: knuckles if row >= 4 else h.skin, 10)  # fmt: skip
    for i in range(4):
        y = -0.037 + i * 0.0225
        long = (0.046, 0.053, 0.05, 0.04)[i]
        fat = (0.0122, 0.0125, 0.012, 0.0105)[i]
        path = [(far, y, 0.668), (far - out * 0.003, y * 1.04, 0.665 - long * 0.62), (far - out * 0.014, y * 1.04, 0.665 - long * 1.1),
                (far - out * 0.031, y * 1.02, 0.665 - long * 1.36)]  # fmt: skip
        skin.tube(path, [fat, fat * 1.06, fat * 1.0, fat * 0.72], lambda row, _c: knuckles if row == 0 else h.skin, grip, 5)
    skin.tube([(far, -0.022, 0.722), (far - out * 0.01, -0.05, 0.695), (far - out * 0.017, -0.062, 0.668), (far - out * 0.021, -0.06, 0.643)],
              [0.015, 0.0155, 0.0135, 0.009], h.skin, grip, 6)  # fmt: skip


def seam(skin, path, normals, weights, size=1.0):
    """A scar along a path, with the thread that holds it together."""
    path, normals = [Vector(p) for p in path], [Vector(n).normalized() for n in normals]
    skin.tube(path, [0.0035 * size] * len(path), "#4a2a2e", weights, 4, flat=0.6)
    for i in range(1, len(path) - 1):
        along = (path[i + 1] - path[i - 1]).normalized()
        across = along.cross(normals[i]).normalized() * 0.015 * size
        lift = normals[i] * 0.003 * size
        skin.tube([path[i] - across, path[i] + lift * 1.6, path[i] + across], [0.0022 * size, 0.003 * size, 0.0022 * size], "#1d1416", weights, 4)


def sewn_arm(skin, h, side, x):
    """All around the wrist: that hand was somebody else's."""
    far, z = math.copysign(shoulder_of(h), x), 0.835
    ways = [Vector((math.cos(a), math.sin(a), 0)) for a in (2 * math.pi * i / 13 for i in range(14))]
    seam(skin, [Vector((far, 0, z)) + way * 0.0385 for way in ways], ways, {f"fore_{side}": 1}, 1.1)


def sewn_face(skin, h):
    """Across the forehead, down a cheek, and along the jaw."""
    scars = [
        [(-0.62 + 0.14 * i, 1.722 - 0.0045 * i + 0.003 * (i % 2)) for i in range(8)],
        [(0.62 + 0.035 * i, 1.622 - 0.012 * i) for i in range(6)],
        [(-0.95 + 0.09 * i, 1.53 - 0.006 * i) for i in range(6)],
    ]
    for scar in scars[: h.stitches]:
        points = [head_point(h, z, a, 0.0015) for a, z in scar]
        seam(skin, points, [(math.sin(a), -math.cos(a), 0.1) for a, _ in scar], mix("head", "jaw", 0.8 if scar is scars[2] else 0), 1.2)


def bolt(skin, h, x):
    side = head_point(h, 1.508, x * 1.62)
    out = lambda far: side + Vector((x * far, 0.008, 0))  # noqa: E731
    metal = shade(h.bolts, 0.8)
    skin.tube([out(-0.02), out(0.004), out(0.005), out(0.0075)], [0.026, 0.026, 0.024, 0.02], shade(h.skin, 0.7), {"head": 1}, 12)
    skin.tube([out(-0.02), out(0.05)], [0.0125, 0.0125], metal, {"head": 1}, 8)
    skin.tube([out(0.036), out(0.0361), out(0.057), out(0.058)], [0.012, 0.024, 0.024, 0.019], h.bolts, {"head": 1}, 6, smooth=False)


def leg(skin, h, side, x, rng):
    out = math.copysign(1, x)
    at = 0.1 * out
    thick = 0.068 + 0.012 * h.muscle + 0.035 * h.fat
    if h.skirt:
        thick *= 0.75  # nobody looks there, and knees should not come through
    up, low, foot = f"leg_{side}", f"shin_{side}", f"foot_{side}"
    shape = [(0.875, 0.98), (0.83, 1.14), (0.78, 1.2), (0.7, 1.13), (0.58, 0.98), (0.5, 0.9), (0.4375, 0.9), (0.38, 0.85), (0.31, 0.92), (0.275, 0.93),
             (0.24, 0.7)]  # fmt: skip
    heights = [0.875, 0.845, 0.81, 0.77, 0.72, 0.66, 0.6, 0.55, 0.515, 0.49, 0.465, 0.4375, 0.415, 0.39, 0.36, 0.33, 0.3, 0.275, 0.25]
    if h.skirt:
        heights = heights[::2]
    rows = []
    for j, z in enumerate(heights):
        size = curve(shape, z)[0] * thick
        # Creases at the knee, and where the trousers bunch up over the boots.
        crease = 0.005 * bump(z - 0.45, 0.06) + 0.005 * bump(z - 0.31, 0.04) + 0.003 * bump(z - 0.8, 0.05)
        weights = mix("hips", up, (0.87 - z) / 0.1) if z > 0.7 else mix(up, low, (0.505 - z) / 0.13)
        row = []
        for i in range(12):
            a = 2 * math.pi * i / 12
            r = size + crease * (1 if j % 2 else -1) + (0.002 + crease * 0.5) * math.sin(j * 1.9 + 2 * a)
            # The seat and the calf are behind the bone.
            back = 0.014 * bump(z - 0.78, 0.07) + 0.012 * bump(z - 0.32, 0.07)
            row.append(skin.point((at + math.cos(a) * r, math.sin(a) * r * 1.05 + back, z), weights))
        rows.append(row)
    # Under a skirt: pantaloons, which show when somebody sits down.
    skin.grid(rows, "#ddd3bd" if h.skirt else h.overalls or h.trousers, caps=(True, True))
    if rng.random() < h.patches * 0.2 and not h.skirt:
        tone = rng.choice(["#8a7a5c", "#7d5a3a", blend(h.trousers, "#c9b68c", 0.4)])
        knee = [[skin.point((at + math.sin(a) * (thick * 0.9 + 0.011), -math.cos(a) * (thick * 0.9 * 1.05 + 0.012), z), mix(up, low, (0.505 - z) / 0.13))
                 for a in (-0.62, -0.2, 0.2, 0.62)] for z in (0.385, 0.42, 0.455, 0.49)]  # fmt: skip
        skin.grid(knee, tone, closed=False)
    if h.fringe:
        for i in range(12):
            z = 0.76 - i * 0.036
            edge = at + out * thick * (curve(shape, z)[0] - 0.06)
            bone = {up: 1} if z > 0.4375 else {low: 1}
            skin.face([skin.point(p, bone) for p in ((edge, 0.012, z + 0.013), (edge, 0.008, z - 0.018), (edge + out * 0.04, 0.03, z - 0.06))],
                      h.fringe if i % 2 else shade(h.fringe, 0.82), False)  # fmt: skip
    # Boots: a shaft with a rolled edge, and a big foot with a heel and a worn sole.
    shaft = [((at, 0.004 + dy, z), (r, 0, 0), (0, r * 1.06, 0), w) for z, r, dy, w in (
        (0.262, 0.06, 0.004, {low: 1}), (0.272, 0.074, 0.004, {low: 1}), (0.262, 0.08, 0.004, {low: 1}), (0.245, 0.074, 0.004, {low: 1}),
        (0.19, 0.066, 0.004, {low: 1}), (0.135, 0.059, 0, mix(low, foot, 0.1)), (0.09, 0.055, 0, mix(low, foot, 0.6)), (0.05, 0.053, 0, {foot: 1}))]  # fmt: skip
    light = shade(h.boots, 1.35)
    skin.loft(shaft, lambda row, _column: light if row in (1, 2) else h.boots, 10)
    # How far ahead, half width, height of the upper.
    toes = [(0.078, 0.024, 0.034), (0.066, 0.046, 0.055), (0.03, 0.053, 0.066), (-0.02, 0.05, 0.063), (-0.07, 0.056, 0.052), (-0.115, 0.063, 0.043),
            (-0.155, 0.06, 0.038), (-0.185, 0.044, 0.032), (-0.202, 0.02, 0.02)]  # fmt: skip
    turned = [at + out * 0.01 * min(1, max(0, (0.05 - y) / 0.15)) for y, _, _ in toes]
    skin.loft([((cx, y, 0.026 + tall * 0.5), (wide, 0, 0), (0, 0, tall * 0.62), {foot: 1}) for cx, (y, wide, tall) in zip(turned, toes)],
              lambda row, _column: shade(h.boots, 1.18) if row >= 6 else h.boots, 9, square=0.8)  # fmt: skip
    skin.loft([((cx, y, 0.017 + 0.008 * max(0, (-0.15 - y) / 0.05)), (wide * 1.09 + 0.002, 0, 0), (0, 0, 0.0115), {foot: 1})
               for cx, (y, wide, _) in list(zip(turned, toes))[::2]], shade(h.boots, 0.55), 6, square=0.6)  # fmt: skip
    skin.loft([((at, y, 0.0125), (wide, 0, 0), (0, 0, 0.0125), {foot: 1}) for y, wide in ((0.078, 0.034), (0.066, 0.05), (0.02, 0.05), (0.012, 0.048))],
              shade(h.boots, 0.45), 6, square=0.4)  # fmt: skip


# ---- Head ----

MOUTH_Z = 1.548
COLUMNS = 32
ROWS = [1.462, 1.47, 1.482, 1.497, 1.513, 1.526, 1.533, 1.538, MOUTH_Z, MOUTH_Z, 1.558, 1.563, 1.571, 1.584, 1.602, 1.62, 1.638, 1.656, 1.674, 1.69, 1.708, 1.727,
        1.746, 1.763, 1.776, 1.785]  # fmt: skip
SPLIT = ROWS.index(MOUTH_Z)
HATTED = 1.763
"""Hats cover everything above, but for these."""
OPEN = ("none", "bonnet")


def head_point(h, z, a, grow=0.0):
    """The surface of the head: `a` is the angle around it, 0 in front, growing to its left."""
    up = (z - 1.6235) / 0.1615
    r = max(0.0, 1 - abs(up) ** 2.5) ** 0.45
    facing = math.cos(a)
    front = max(0.0, facing)
    lower = max(0.0, min(1.0, (1.6 - z) / 0.12))
    half = 0.112 * (1 - lower * (0.32 - 0.34 * h.jaw)) * (1 + 0.1 * h.fat * lower)
    deep = 0.122 if facing > 0 else 0.128 * (1 - 0.35 * lower)
    if h.smile != 0.5 and facing > 0:
        z += (h.smile - 0.5) * 0.045 * bump(z - MOUTH_Z, 0.02) * min(1, abs(a) / mouth_angle(h)) ** 2 * front**2
    out = 0.03 * h.chin * bump(z - 1.492, 0.022) * front**6
    out += 0.02 * h.brow * bump(z - 1.688, 0.014) * front**2
    out -= 0.018 * bump(z - 1.648, 0.022) * bump(abs(a) - 0.42, 0.25)
    out += 0.012 * bump(z - MOUTH_Z, 0.026) * front**5
    # Lips, and the hollow below them.
    lip = bump(a, mouth_angle(h) * 0.72)
    out += (0.009 * bump(z - 1.539, 0.007) + 0.007 * bump(z - 1.557, 0.007) - 0.006 * bump(z - 1.52, 0.01)) * lip * (1 + (h.lips - 0.5) * 1.8)
    fleshy = (h.cheeks - 0.35) * 0.05 + h.fat * 0.016
    out += fleshy * bump(z - 1.578, 0.032) * bump(abs(a) - 0.78, 0.38)
    # Cheekbones, with hollows below on thin faces.
    out += 0.006 * bump(z - 1.612, 0.014) * bump(abs(a) - 0.85, 0.3)
    out -= 0.012 * max(0, 0.4 - h.fat) * bump(z - 1.572, 0.02) * bump(abs(a) - 0.95, 0.3)
    out += (h.cheekbones - 0.5) * 0.03 * bump(z - 1.612, 0.016) * bump(abs(a) - 0.85, 0.3)
    out += (h.jaw_corners - 0.5) * 0.05 * bump(z - 1.505, 0.026) * bump(abs(a) - 0.95, 0.35)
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
    return 2 * math.pi / COLUMNS * (4 if h.mouth > 0.35 else 3)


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
    lip = blend(flushed(shade(h.skin, 0.92), 0.4), "#b5413f", 0.35 if h.skirt else 0.08)
    stubble = blend(h.skin, h.hair_color, 0.42)
    flush = flushed(h.skin, 0.3)

    colors = {}
    for j, row in enumerate(rows):
        for i, vert in enumerate(row):
            a, z = abs(signed[i]), ROWS[j]
            tone = blend(h.skin, flush, bump(z - 1.59, 0.03) * bump(a - 0.72, 0.35))
            tone = blend(tone, shade(h.skin, 0.74), 0.55 * bump(z - 1.634, 0.014) * bump(a - 0.42, 0.25))
            # From the nose to the corners of the mouth.
            tone = blend(tone, shade(h.skin, 0.72), min(1, 0.35 + 0.5 * h.wrinkles) * bump(a - 0.4 - (1.6 - z) * 5, 0.1) * bump(z - 1.578, 0.018))
            if h.wrinkles and z in (1.708, 1.746) and a < 0.8:
                tone = blend(tone, shade(h.skin, 0.68), 0.7 * h.wrinkles)
            if h.beard == "stubble" and a < 1.7:
                tone = blend(tone, stubble, min(1, max(0, (1.592 - z) / 0.02)))
            if abs(z - MOUTH_Z) < 0.0105 and a < span * (0.99 if z == MOUTH_Z else 0.72):
                tone = shade(lip, 0.72) if z == MOUTH_Z else lip
            colors[vert] = tone
    # Nobody sees the top of a head with a hat on.
    skin.grid(rows if h.hat in OPEN else rows[: ROWS.index(HATTED) + 1], colors, caps=(True, True))
    inside_mouth(skin, h, rng, span)
    eyes(skin, h, rng)
    nose(skin, h, rng)
    red = flushed(h.skin, 0.42)
    for x in (1, -1):
        # A shell with a rim, a hollow and a lobe.
        big = 0.6 + 0.9 * h.ears
        at = Vector((x * (0.11 + 0.006 * big), 0.012, 1.625))
        skin.ball(at, (0.012 * big, 0.021 * big, 0.034 * big), shade(red, 0.72), {"head": 1}, 8, 5)
        rim = [at + Vector((x * (0.006 + 0.007 * math.sin(t)) * big, (0.004 - 0.021 * math.cos(t)) * big, 0.034 * math.sin(t) * big))
               for t in (-0.9 + 4.6 * i / 7 for i in range(8))]  # fmt: skip
        skin.tube([p for p in rim], [0.004 * big, 0.006 * big, 0.007 * big, 0.0075 * big, 0.0075 * big, 0.007 * big, 0.007 * big, 0.007 * big],
                  h.skin, {"head": 1}, 5)  # fmt: skip
        skin.ball(at + Vector((x * 0.006 * big, -0.002, -0.031 * big)), (0.007 * big, 0.01 * big, 0.012 * big), red, {"head": 1}, 6, 4)
    spots = random.Random(h.seed + 31)
    for _ in range(round(h.freckles * 50)):
        a, z = spots.gauss(0, 0.55), spots.gauss(1.605, 0.018)
        size = spots.uniform(0.0016, 0.0034)
        skin.ball(head_point(h, z, a, -0.0005), (size, size, size), shade(blend(h.skin, "#8a4a3a", 0.4), 0.9), weights(z, a), 5, 2)
    for _ in range(h.warts):
        a, z = rng.uniform(-1.3, 1.3), rng.uniform(1.5, 1.7)
        size = rng.uniform(0.006, 0.013)
        skin.ball(head_point(h, z, a), (size, size, size), shade(blend(h.skin, "#8a4a3a", 0.35), 0.95), weights(z, a), 7, 4)


def inside_mouth(skin, h, rng, span):
    skin.ball((0, -0.042, MOUTH_Z - 0.004), (0.068, 0.062, 0.048), "#3a0d10", mix("head", "jaw", 0.45), 10, 6)
    skin.tube([(0, -0.02, 1.525), (0, -0.07, 1.532), (0, -0.1, 1.53)], [0.022, 0.026, 0.014], "#c4545a", {"jaw": 1}, 7, flat=0.45)
    gaps = set(rng.sample(range(10), min(9, h.missing_teeth)))
    for i in range(10):
        if i in gaps:
            continue
        upper, place = i < 5, (i % 5) - 2
        a = place * span * 0.3
        foot = head_point(h, MOUTH_Z, a, -0.016)
        # Behind the lips, wherever those are.
        foot.y = max(head_point(h, MOUTH_Z + dz, a, -0.012).y for dz in (-0.024, -0.012, 0, 0.012))
        z = MOUTH_Z + (0.012 if upper else -0.014)
        long = rng.uniform(0.007, 0.011)
        color = rng.choice(["#e8dcb0", "#d8c480", "#efe6c8"])
        lean = rng.uniform(-0.003, 0.003)
        skin.loft([((foot.x + dx, foot.y, z + dz), (0.0085, 0, 0), (0, 0.004, 0), {"head" if upper else "jaw": 1})
                   for dx, dz in (((0, 0.012), (lean, -long)) if upper else ((0, -0.012), (lean, long)))], color, 4, smooth=False)  # fmt: skip


def eyes(skin, h, rng):
    temper = rng.uniform(-0.013, 0.009) + (h.brow_tilt - 0.5) * 0.034  # from worried to angry
    size = 0.024 + 0.014 * h.eyes
    lash = blend(shade(h.hair_color, 0.5), "#1a1210", 0.6)
    for x in (1, -1):
        at = Vector((x * (0.043 + size * 0.12 + (h.eye_spacing - 0.5) * 0.016), -0.085 - 0.004 * h.eyes, 1.65))
        # The poles look forward: pupil, iris with a dark rim, and white are rings around them.
        opening = [0.0, 0.19, 0.4, 0.47, 0.85, 1.25, 1.7, 2.2]
        tones = ["#0c0a0a", h.iris, shade(h.iris, 0.45), "#f6f1e4", "#f1e8da", "#e8c8bc", "#d8a8a0"]
        rows = []
        for t in opening:
            rows.append([skin.point(at + Vector((math.cos(b) * math.sin(t), -math.cos(t), math.sin(b) * math.sin(t))) * size,
                                    {"eyes": 1}) for b in (2 * math.pi * i / 12 for i in range(12))])  # fmt: skip
        skin.grid(rows, lambda row, _column: tones[row])
        # What makes them look alive: the sky in them, from the same side in both.
        for dx, dz, r in ((0.2, 0.27, 0.13), (-0.2, -0.2, 0.06)):
            glint = Vector((dx, -math.sqrt(1 - dx * dx - dz * dz), dz)) * size
            skin.ball(at + glint, (size * r, size * 0.06, size * r), "#ffffff", {"eyes": 1}, 6, 2, front=True)
        # Lids turn around the middle of the eye.
        for top, start, end in ((True, -0.5, 0.31 + 1.14 * h.lids + 0.3 * h.squint), (False, 2.45, 1.75 + (1 - h.lids) * 0.25 - 0.3 * h.squint)):
            shell, bone = [], {"lids": 1} if top else {"head": 1}

            def edge(t, b, r):
                ring = Vector((math.sin(b), -math.cos(b) * math.sin(t), math.cos(b) * math.cos(t)))
                return skin.point(at + ring * (size * r), bone)  # noqa: B023

            across = [-1.45 + 2.9 * i / 8 for i in range(9)]
            for j in range(4):
                shell.append([edge(start + (end - start) * j / 3, b, 1.13 + 0.03 * math.sin(math.pi * j / 3)) for b in across])
            tone = shade(h.skin, 0.9)
            skin.grid(shell, tone, closed=False)  # noqa: B023
            # The edge, with lashes on it. They grow towards the temples.
            long = (0.36 if h.skirt or h.bust else 0.1) if top else 0.03
            tips = [edge(end + 0.02 * top, b, 1.15 + long * max(0.12, math.cos(b)) * (1 + 0.5 * x * b)) for b in across]
            skin.grid([shell[-1], tips], lash if top else shade(flushed(h.skin, 0.5), 0.8), closed=False)
        thick = (0.006 + 0.011 * h.brow) * (0.4 + 1.2 * h.eyebrows)
        path = [(x * 0.012, -0.124 - 0.02 * h.brow, 1.695 - temper), (x * 0.03, -0.129 - 0.02 * h.brow, 1.701 - temper * 0.5),
                (x * 0.055, -0.121 - 0.016 * h.brow, 1.706), (x * 0.075, -0.104 - 0.012 * h.brow, 1.702 + temper * 0.4),
                (x * 0.092, -0.082 - 0.008 * h.brow, 1.692 + temper * 0.6)]  # fmt: skip
        skin.tube(path, [thick * 0.8, thick * 1.1, thick * 1.05, thick * 0.75, thick * 0.25], h.hair_color, {"head": 1}, 7)


def nose(skin, h, rng):
    long, wide = 0.02 + 0.055 * h.nose, 0.014 + 0.018 * h.nose_width
    crooked = rng.uniform(-0.01, 0.01)
    red = flushed(h.skin, 0.4)
    base = -0.115
    shape = [
        (1.69, base + 0.004, 0.012, 0.01),
        (1.665, base - 0.18 * long, 0.0105, 0.013),
        (1.64, base - 0.48 * long, 0.0125, 0.016),
        (1.618, base - 0.74 * long, wide * 0.82, 0.019),
        (1.6, base - 0.95 * long, wide * 1.06, 0.0215),
        (1.588, base - 0.93 * long, wide * 1.08, 0.021),
        (1.577, base - 0.7 * long, wide * 0.88, 0.017),
        (1.571, base - 0.25 * long, wide * 0.5, 0.01),
    ]
    bridge, tip = (h.nose_bridge - 0.5) * 0.03, (h.nose_tip - 0.5) * 0.024
    if bridge or tip:
        shape = [(z + tip * max(0, i - 2) / 5, y - bridge * (0, 0.7, 1, 0.5, 0, 0, 0, 0)[i], w, d) for i, (z, y, w, d) in enumerate(shape)]
    tones = [h.skin, h.skin, blend(h.skin, red, 0.25), blend(h.skin, red, 0.7), red, red, red, shade(red, 0.85)]
    skin.loft([((crooked * min(1, i / 4), y, z), (w, 0, 0), (0, d, 0), {"head": 1})
               for i, (z, y, w, d) in enumerate(shape)], tones, 12)  # fmt: skip
    for x in (1, -1):
        skin.ball((crooked + x * wide * 0.95, base - 0.5 * long, 1.586 + tip * 0.6), (wide * 0.52, 0.015, 0.0125), red, {"head": 1}, 8, 5)
        skin.ball((crooked + x * wide * 0.52, base - 0.66 * long, 1.5735 + tip * 0.9), (wide * 0.27, 0.0075, 0.005), "#3a1512", {"head": 1}, 6, 3)


def hair(skin, h, rng):
    """A second skin over the parts of the head where hair grows, in locks."""
    locks = [rng.random() for _ in range(COLUMNS)]
    tones = [shade(h.hair_color, 0.82 + 0.36 * rng.random()) for _ in range(COLUMNS)]

    def line(a):
        """Where the hair ends: at the forehead, above the ears, and in the neck."""
        a = min(a, 2 * math.pi - a)
        return curve([(0, 1.733), (0.55, 1.728), (0.95, 1.69), (1.2, 1.655), (1.35, 1.6), (1.52, 1.598), (1.7, 1.63), (1.95, 1.6), (2.3, 1.55),
                      (3.2, 1.535)], a)[0]  # fmt: skip

    if h.hair != "none":
        bald = 1.703 if h.hair == "fringe" else 9
        thick = 0.017 if h.hair in ("short", "swept", "curly") else 0.013
        rows, inside = [], []
        for z in ROWS[4:]:
            row, grown = [], []
            for i in range(COLUMNS):
                a = 2 * math.pi * i / COLUMNS
                # It ends under the skin, so that the edge is a line and not a staircase.
                deep = min((z - line(a)) / 0.013, (bald - z) / 0.013)
                cover = min(1, max(-0.6, deep))
                more = 0.009 * locks[i]
                if h.hair == "swept":
                    more = 0.004 * (i % 2) + 0.03 * max(0, math.cos(a)) * bump(z - 1.765, 0.025)
                elif h.hair == "curly":
                    more = 0.016 + 0.014 * math.sin(i * 2.6 + z * 210) * math.cos(z * 170 + i)
                row.append(skin.point(head_point(h, z, a, thick * cover + more * max(0, cover)), {"head": 1}))
                grown.append(deep > -0.2)
            rows.append(row)
            inside.append(grown)
        for j in range(len(rows) - 1):
            if h.hat not in OPEN and ROWS[4 + j] >= HATTED:
                break
            if ROWS[4 + j] == ROWS[5 + j]:
                rows[j + 1] = rows[j]
                continue
            for i in range(COLUMNS):
                n = (i + 1) % COLUMNS
                if inside[j][i] or inside[j][n] or inside[j + 1][i] or inside[j + 1][n]:
                    skin.face([rows[j][i], rows[j][n], rows[j + 1][n], rows[j + 1][i]], tones[(i + j // 3) % COLUMNS])
        if bald == 9 and h.hat in OPEN:
            skin.face(rows[-1], h.hair_color)
    hair_tail(skin, h, locks, tones)
    beard(skin, h, locks, tones)


def hair_tail(skin, h, locks, tones):
    """What hangs down, stands up or is tied up."""
    if h.hair == "flat":
        # As if somebody had closed a lid.
        skin.loft([((0, 0.006, z), (wide, 0, 0), (0, deep, 0), {"head": 1}) for z, wide, deep in (
            (1.71, 0.108, 0.114), (1.732, 0.117, 0.128), (1.765, 0.12, 0.132), (1.793, 0.122, 0.134), (1.802, 0.115, 0.127), (1.799, 0.06, 0.07))],
            lambda _row, column: tones[column], 28, square=0.62)  # fmt: skip
        for i in range(11):
            a = -0.72 + 0.144 * i
            foot, tip = head_point(h, 1.738, a, 0.02), head_point(h, 1.706 - 0.016 * locks[i], a + 0.03, 0.008)
            skin.tube([foot, (foot + tip) / 2 + Vector((0, -0.006, 0)), tip], [0.017, 0.014, 0.003], tones[i], {"head": 1}, 5, flat=0.6)
    elif h.hair == "beehive":
        # Struck by lightning, on both sides.
        rows = []
        shape = ((1.7, 0.118), (1.735, 0.142), (1.775, 0.155), (1.82, 0.158), (1.87, 0.154), (1.92, 0.146), (1.97, 0.134), (2.015, 0.115), (2.045, 0.085), (2.06, 0.04))
        for j, (z, r) in enumerate(shape):
            row = []
            for i in range(COLUMNS):
                a = 2 * math.pi * i / COLUMNS
                own = r + 0.007 * math.sin(i * 2.4 + j * 1.3) + 0.006 * (i % 2)
                front = 0.03 * max(0, math.cos(a)) * (j < 2)
                row.append(skin.point((math.sin(a) * own, 0.012 + 0.012 * j - math.cos(a) * (own - front), z + front * 0.8), {"head": 1}))
            rows.append(row)

        def struck(row, column):
            side = min(column, COLUMNS - 1 - column)
            zigzag = 6 + (0, 1, 2, 1)[row % 4]
            return "#ece8dd" if zigzag <= side <= zigzag + 1 else tones[(column + row // 2) % COLUMNS]

        skin.grid(rows, struck, caps=(False, True))
    elif h.hair == "long":
        # Down to the shoulders, in strands that end in tips.
        rows = []
        for j, z in enumerate((1.665, 1.62, 1.57, 1.52, 1.47, 1.42, 1.37, 1.32)):
            row = []
            for i in range(17):
                a = 1.5 + (2 * math.pi - 3.0) * i / 16
                r = 0.125 + 0.012 * min(j, 4) / 4 + 0.007 * math.sin(i * 2.3 + j * 0.5) + (0.005 if i % 2 else 0)
                behind = -math.cos(a)
                drop = (0.035 * locks[i] + (0.022 if i % 2 else 0)) * max(0, j - 4) / 3
                row.append(skin.point((math.sin(a) * r * (0.98 - 0.02 * j), 0.012 + behind * (r + 0.012 * bump(j - 5, 2)), z - drop), {"head": 1}))
            rows.append(row)
        skin.grid(rows, lambda _row, column: tones[column], closed=False)
    elif h.hair == "mullet":
        # Business in front, and a party that hangs over the collar and turns up at the ends.
        rows = []
        for j, z in enumerate((1.66, 1.615, 1.57, 1.525, 1.48, 1.435, 1.395, 1.365)):
            row = []
            for i in range(15):
                side = i / 7 - 1
                a = math.pi + side * (1.3 - 0.04 * j)
                r = 0.118 + 0.022 * min(j, 4) / 4 + 0.008 * math.sin(i * 2.3 + j * 0.6) + (0.006 if i % 2 else 0) + 0.004 * max(0, j - 4) ** 2
                drop = (0.03 * locks[i] + (0.02 if i % 2 else 0)) * max(0, j - 4) / 3
                row.append(skin.point((math.sin(a) * r * 0.98, 0.012 - math.cos(a) * (r + 0.01), z - drop), {"head": 1}))
            rows.append(row)
        skin.grid(rows, lambda _row, column: tones[column * 2 % COLUMNS], closed=False)
    elif h.hair == "bun" and h.hat != "bonnet":
        skin.ball((0, 0.145, 1.7), (0.052, 0.047, 0.052), lambda _row, column: tones[column], {"head": 1}, 12, 7)
        skin.ball((0, 0.115, 1.695), (0.034, 0.03, 0.034), "#7a2f2a", {"head": 1}, 10, 4)
    elif h.hair == "braids":
        for x in (1, -1):
            path = [(x * (0.1 + 0.01 * math.sin(i * 0.9)), 0.045 - 0.007 * i, 1.6 - 0.03 * i) for i in range(11)]
            radii = [0.024, 0.029, 0.021, 0.029, 0.021, 0.028, 0.02, 0.026, 0.012, 0.02, 0.006]
            skin.tube(path, radii, lambda row, column: tones[(row // 2 * 5 + column) % COLUMNS], {"head": 1}, 8)
            skin.ball(path[8], (0.017, 0.017, 0.009), "#c23b3b", {"head": 1}, 8, 4)


def beard(skin, h, locks, tones):
    if h.beard in ("full", "long"):
        rows = []
        length = 0.045 if h.beard == "full" else 0.19
        across = [-1.62 + 3.24 * i / 20 for i in range(21)]
        for z in [1.466, 1.476, 1.488, 1.502, 1.518, 1.53, MOUTH_Z - 0.006, 1.575, 1.6, 1.62]:
            row = []
            for i, a in enumerate(across):
                edge = min(1, (1.62 - z) / 0.02, (1.64 - abs(a)) / 0.2)
                at = head_point(h, z, a, (0.02 + 0.012 * locks[i]) * max(0, edge) - 0.012 * (1 - max(0, edge)))
                hang = max(0, 1 - (z - 1.466) / 0.076) * max(0, math.cos(a)) ** 1.5
                at.z -= hang * length * (0.8 + 0.4 * locks[i])
                at.y -= hang * (0.02 + 0.01 * (i % 2))
                row.append(skin.point(at, mix("head", "jaw", jaw_share(h, min(z, MOUTH_Z), a, True) if z < 1.57 else 0)))
            rows.append(row)
        for j in range(len(rows) - 1):
            for i in range(20):
                # Leaves room for the mouth.
                if j >= len(rows) - 4 and abs(across[i] + across[i + 1]) / 2 < mouth_angle(h) * 0.93:
                    continue
                skin.face([rows[j][i], rows[j][i + 1], rows[j + 1][i + 1], rows[j + 1][i]], tones[i])
    if h.beard in ("moustache", "full", "long"):
        for x in (1, -1):
            path = [(x * 0.003, -0.143, 1.57), (x * 0.018, -0.147, 1.569), (x * 0.036, -0.139, 1.564), (x * 0.055, -0.122, 1.553),
                    (x * 0.07, -0.106, 1.548), (x * 0.082, -0.094, 1.557)]  # fmt: skip
            big, hang = 0.4 + 1.2 * h.moustache, (h.moustache_droop - 0.5) * 0.09
            path = [(px * (1 + 0.1 * (big - 1)), py - 0.007 * (big - 1), pz - hang * (i / 5) ** 1.6) for i, (px, py, pz) in enumerate(path)]
            skin.tube(path, [r * big for r in (0.011, 0.0155, 0.0155, 0.012, 0.007, 0.002)], lambda _row, column: tones[column], {"head": 1}, 8)


def hat(skin, h, rng):
    on = {"head": 1}

    def round_rows(profile, sides=26, wave=0.0, back=0.012, dent=0.0):
        rows = []
        for z, r in profile:
            row = []
            for a in (2 * math.pi * i / sides for i in range(sides)):
                # Pinched in front, where it is taken off by.
                own = r * (1 - dent * max(0, z - 1.78) / 0.09 * bump(abs(a if a < math.pi else a - 2 * math.pi) - 0.6, 0.35))
                row.append(skin.point((math.sin(a) * own, back - math.cos(a) * own * 1.1, z + wave * r * math.cos(2 * a + 0.4)), on))
            rows.append(row)
        return rows

    dark = shade(h.hat_color, 0.5)
    if h.hat == "wide":
        tilt = rng.uniform(-0.012, 0.012)
        brim = [(1.722, 0.125), (1.715 + tilt * 0.5, 0.165), (1.716 + tilt, 0.21), (1.733, 0.255), (1.739, 0.258), (1.738, 0.252), (1.723 + tilt, 0.208),
                (1.722 + tilt * 0.5, 0.165), (1.73, 0.125)]  # fmt: skip
        skin.grid(round_rows(brim, wave=0.11), lambda row, _c: shade(h.hat_color, 0.8 if 2 <= row <= 4 else 1))
        skin.grid(round_rows([(1.72, 0.131), (1.752, 0.128), (1.753, 0.12)]), dark)
        crown = [(1.75, 0.126), (1.785, 0.122), (1.82, 0.117), (1.85, 0.108), (1.868, 0.092), (1.872, 0.07), (1.855, 0.045), (1.846, 0.02)]
        skin.grid(round_rows(crown, dent=0.22), h.hat_color, caps=(False, True))
    elif h.hat == "top":
        brim = [(1.728, 0.12), (1.722, 0.155), (1.726, 0.192), (1.733, 0.194), (1.73, 0.155), (1.735, 0.12)]
        skin.grid(round_rows(brim, wave=0.08), h.hat_color)
        skin.grid(round_rows([(1.725, 0.127), (1.762, 0.126), (1.763, 0.118)]), "#8a2a22")
        # It has been sat on.
        crown = [(1.758, 0.124), (1.8, 0.119), (1.85, 0.12), (1.868, 0.113), (1.885, 0.121), (1.935, 0.126), (1.985, 0.136), (1.993, 0.133), (1.988, 0.1)]
        skin.grid(round_rows(crown), h.hat_color, caps=(False, True))
    elif h.hat == "cap":
        profile = [(1.712, 0.126), (1.738, 0.128), (1.74, 0.137), (1.765, 0.146), (1.792, 0.132), (1.81, 0.092), (1.816, 0.04)]
        skin.grid(round_rows(profile), lambda row, column: dark if row == 0 else shade(h.hat_color, 0.9 if column % 4 == 0 else 1), caps=(False, True))
        skin.ball((0, 0.012, 1.818), (0.013, 0.013, 0.008), dark, on, 8, 4)
        rows = [[skin.point((math.sin(a) * r, 0.012 - math.cos(a) * r * 1.12, z), on) for a in (-0.95 + 1.9 * i / 12 for i in range(13))]
                for z, r in ((1.724, 0.122), (1.72, 0.16), (1.705, 0.19), (1.7, 0.186), (1.714, 0.158), (1.718, 0.122))]  # fmt: skip
        skin.grid(rows, dark, closed=False)
    elif h.hat == "trucker":
        # A stiff front of foam, a net behind, and a bill that has been bent by hand.
        sides, rows = 28, []
        for z, r in ((1.706, 0.125), (1.722, 0.13), (1.75, 0.137), (1.778, 0.138), (1.806, 0.13), (1.828, 0.108), (1.84, 0.075), (1.845, 0.03)):
            row = []
            for i in range(sides):
                a = 2 * math.pi * i / sides
                ahead = max(0, math.cos(a)) ** 0.7 * min(1, max(0, (z - 1.72) / 0.06))
                row.append(skin.point((math.sin(a) * r, 0.012 - math.cos(a) * r * (1.1 + 0.05 * ahead), z + 0.026 * ahead), on))
            rows.append(row)

        def cloth_of(row, column):
            if row == 0:
                return dark
            if math.cos(2 * math.pi * (column + 0.5) / sides) > 0.32:
                return h.hat_front
            return shade(h.hat_color, 0.72 if (row + column) % 2 else 1)

        skin.grid(rows, cloth_of, caps=(False, True))
        skin.ball((0, 0.0, 1.86), (0.012, 0.012, 0.007), h.hat_color, on, 8, 4)
        badge = [[skin.point((math.sin(a) * r, 0.012 - math.cos(a) * r * 1.15 - 0.004, z), on) for a in (-0.42, -0.21, 0, 0.21, 0.42)]
                 for z, r in ((1.752, 0.1385), (1.775, 0.141), (1.8, 0.1395), (1.815, 0.135))]  # fmt: skip
        skin.grid(badge, lambda row, column: h.hat_front if row == 1 and column in (1, 2) else h.hat_color, closed=False)
        bill = []
        for reach, z, r in ((0, 1.724, 0.124), (0.5, 1.732, 0.175), (1, 1.728, 0.228), (1, 1.721, 0.228), (0.5, 1.724, 0.175), (0, 1.716, 0.124)):
            line = []
            for i in range(15):
                side = i / 7 - 1
                a = side * (1.0 - 0.18 * reach)
                out = r - reach * 0.03 * side**4
                line.append(skin.point((math.sin(a) * out, 0.012 - math.cos(a) * out * 1.12, z - 0.042 * reach * side**2 - 0.006 * reach), on))
            bill.append(line)
        skin.grid(bill, h.hat_color, closed=False)
    elif h.hat == "coonskin":
        fur = ["#6e5a45", "#7d6850", "#5e4c3a", "#8a7458", "#54432f"]

        def tufts(profile, sides=30):
            return [[skin.point((math.sin(a) * (r + rough), 0.012 - math.cos(a) * (r + rough) * 1.1, z + rng.uniform(-0.006, 0.006)), on)
                     for a, rough in ((2 * math.pi * i / sides, rng.uniform(-0.003, 0.007)) for i in range(sides))] for z, r in profile]  # fmt: skip

        shaggy = [(1.694, 0.128), (1.7, 0.14), (1.722, 0.147), (1.748, 0.149), (1.775, 0.146), (1.802, 0.137), (1.825, 0.118), (1.84, 0.085), (1.846, 0.04)]
        shaggy = tufts(shaggy)
        skin.grid(shaggy, {vert: rng.choice(fur) for row in shaggy for vert in row}, caps=(False, True))
        path = [(0.05, 0.14 + 0.008 * i, 1.745 - 0.026 * i) for i in range(13)]
        radii = [0.02, 0.03, 0.036, 0.04, 0.038, 0.043, 0.04, 0.043, 0.039, 0.041, 0.034, 0.024, 0.005]
        skin.tube(path, radii, lambda row, column: shade("#2e241c" if row % 4 >= 2 else "#9a8262", 1 + 0.12 * (column % 2)), on, 9)
    elif h.hat == "bonnet":
        middle = skin.point((0, 0.172, 1.655), on)
        rows = [[middle] * 23]
        shape = ((0.35, 0.166, 0.055), (0.6, 0.15, 0.095), (0.8, 0.12, 0.13), (1.0, 0.07, 0.148), (1.0, 0.03, 0.149), (1.0, 0.015, 0.158), (1.0, -0.05, 0.158),
                 (1.1, -0.1, 0.171), (1.18, -0.145, 0.186), (1.22, -0.16, 0.2))  # fmt: skip
        for j, (z_scale, y, r) in enumerate(shape):
            row = []
            for i in range(23):
                a = -2.25 + 4.5 * i / 22
                pleat = (0.005 if i % 2 else -0.005) * (1.6 if j == len(shape) - 1 else 1 if j > 1 else 0)
                row.append(skin.point((math.sin(a) * (r + pleat), y, 1.655 + math.cos(a) * (r + pleat) * (0.9 + 0.12 * z_scale)), on))
            rows.append(row)
        skin.grid(rows, lambda row, _column: shade(h.hat_color, 0.8) if row == 5 else h.hat_color, closed=False)
        # What keeps the sun off the neck.
        frill = [[skin.point((math.sin(a) * r, 0.02 - math.cos(a) * r, z), on) for a, r in
                  ((1.75 + 2.78 * i / 16, wide + (0.008 if i % 2 else -0.004) * down) for i in range(17))]
                 for z, wide, down in ((1.565, 0.118, 0), (1.53, 0.128, 1), (1.49, 0.146, 2))]  # fmt: skip
        skin.grid(frill, shade(h.hat_color, 0.95), closed=False)
        ribbon = [(0.118, -0.04, 1.56), (0.1, -0.075, 1.5), (0.045, -0.105, 1.462), (0, -0.112, 1.456), (-0.045, -0.105, 1.462), (-0.1, -0.075, 1.5),
                  (-0.118, -0.04, 1.56)]  # fmt: skip
        skin.tube(ribbon, [0.009] * 7, h.hat_color, on, 6, flat=0.4)
        for x in (1, -1):
            skin.tube([(0, -0.118, 1.456), (x * 0.032, -0.13, 1.47), (x * 0.052, -0.124, 1.452)], [0.006, 0.017, 0.008], h.hat_color, on, 6, flat=0.4)


def glasses(skin, h, spread, big, front):
    """Round ones, for eyes that are `spread` apart, reach as far as `front`, and need rims this `big`."""
    wire, on = 0.0024, {"head": 1}
    for x in (1, -1):
        middle = Vector((x * spread, front, 1.647))
        rim = [middle + Vector((math.cos(t) * big, 0.12 * abs(math.cos(t)) * big, math.sin(t) * big * 0.92)) for t in (2 * math.pi * i / 20 for i in range(21))]
        skin.tube(rim, [wire] * 21, h.glasses, on, 5)
        if h.lenses:
            skin.face([skin.point(p, on) for p in rim[:-1]], h.lenses, False)
        temple = [middle + Vector((x * big, 0.12 * big, 0.008)), (x * (0.112 + 0.02 * (h.style == "cartoon") * h.ears), -0.02, 1.657), (x * 0.115, 0.03, 1.65)]
        skin.tube(temple, [wire] * 3, h.glasses, on, 5)
    bridge = [Vector((x * (spread - big), front, 1.652 + up)) for x, up in ((-1, 0), (-0.4, 0.007), (0.4, 0.007), (1, 0))]
    skin.tube(bridge, [wire] * 4, h.glasses, on, 5)


def mask(skin, h):
    rows = []
    for j, z in enumerate((1.425, 1.45, 1.475, 1.5, 1.525, 1.55, 1.575, 1.6, 1.612)):
        hang = 0.02 if z < 1.5 else 0
        row = []
        for i in range(COLUMNS):
            a = 2 * math.pi * i / COLUMNS
            fold = 0.004 * math.sin(i * 1.9 + j * 0.8)
            # It hangs down to a tip in front.
            tip = 0.05 * max(0, math.cos(a)) ** 3 * max(0, 1.5 - z) / 0.075
            at = head_point(h, max(z, 1.475), a, 0.02 + fold - 0.008 * (j == 8))
            row.append(skin.point(at + Vector((0, -hang, z - max(z, 1.475) - tip)), mix("head", "jaw", 0.5 * jaw_share(h, z, a, True))))
        rows.append(row)
    light = blend(h.mask, "#efe6d2", 0.45)
    skin.grid(rows, lambda row, _column: light if row in (1, 7) else h.mask)


def build(human, name="Human", detail="game"):
    """Makes the model in the current scene. Returns the armature, for `motions`. Only realistic ones have
    more than one `detail`; see `portrait.DETAILS`."""
    rng = random.Random(human.seed)
    skin = Skin(JOINTS)
    torso(skin, human, rng)
    if human.skirt:
        skirt(skin, human)
    for side, x in (("L", 1), ("R", -1)):
        arm(skin, human, side, x)
        if human.stitches > (3 if x < 0 else 4):
            sewn_arm(skin, human, side, x)
        leg(skin, human, side, x, rng)
    skin.about, skin.scale, skin.stretch = Vector(HEAD_PIVOT), head_size(human), stretch_of(human)
    if human.style == "realistic":
        portrait.draw(skin, human, rng, detail, neck_of(human))
        hair_tail(skin, human, [rng.random() for _ in range(COLUMNS)], [shade(human.hair_color, 0.82 + 0.36 * rng.random()) for _ in range(COLUMNS)])
    else:
        head(skin, human, rng)
        hair(skin, human, rng)
        sewn_face(skin, human)
        if human.bolts:
            for x in (1, -1):
                bolt(skin, human, x)
    hat(skin, human, rng)
    if human.mask and human.style == "cartoon":
        mask(skin, human)
    if human.glasses:
        size = 0.024 + 0.014 * human.eyes
        spread = 0.043 + size * 0.12 + (human.eye_spacing - 0.5) * 0.016
        big, front = min(size * 1.3, spread - 0.004), -0.1 - size
        if human.style == "realistic":
            spread, big, front = portrait.glasses_at(human)
        glasses(skin, human, spread, big, front)
    skin.scale = skin.stretch = 1.0
    skin.weather()
    return rig(skin.build(name, human.height / HEIGHT), joints_of(human))


def generate(human, path, detail="game"):
    """One human in a file of their own, without clips."""
    reset()
    build(human, detail=detail)
    export(path)
