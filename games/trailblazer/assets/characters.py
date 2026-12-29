"""Builds the people: players, pioneers and bandits, on one shared skeleton and clip set."""
import os
import sys

from bodies import merge, skeleton, step
from modeling import Model, animate, export, reset, rig

OUT = sys.argv[sys.argv.index("--") + 1]


def pointing(pose, pitch):
    """Turns the right hand so that a rifle in it points up by this angle, whatever the arm does."""
    total = sum(pose.get(bone, (0, 0, 0))[0] for bone in ("hips", "spine", "arm_R", "fore_R"))
    return merge(pose, {"hand_R": (-pitch - total, 0, 0)})


def add_clips(rig_obj, h):
    def clip(name, frames, keys, loop=False):
        animate(rig_obj, name, frames, keys, loop)

    rest = {
        "spine": (2, 0, 0),
        "arm_L": (-4, 0, 7), "arm_R": (-4, 0, -7), "fore_L": (-14, 0, 0), "fore_R": (-14, 0, 0),
        "leg_L": (0, 0, 3), "leg_R": (0, 0, -3),
    }  # fmt: skip
    breathe = merge(rest, {"spine": (4, 0, 0), "head": (-2, 6, 0)})
    clip("idle", 70, [(0, rest), (0.5, breathe)], loop=True)

    def stride(swing, bend, lean, arms, elbow):
        front = {"arm_L": (arms, 0, 6), "arm_R": (-arms, 0, -6), "fore_L": (elbow, 0, 0), "fore_R": (elbow, 0, 0)}
        back = {"arm_L": (-arms, 0, 6), "arm_R": (arms, 0, -6), "fore_L": (elbow, 0, 0), "fore_R": (elbow, 0, 0)}
        return [
            (0, merge(rest, step(swing, bend, lean), front)),
            (0.25, merge(rest, step(0.1, bend, lean, 0.04), {"shin_R": (bend, 0, 0)})),
            (0.5, merge(rest, step(-swing, bend, lean), back)),
            (0.75, merge(rest, step(-0.1, bend, lean, 0.04), {"shin_L": (bend, 0, 0)})),
        ]

    walk = stride(26, 34, 4, 22, -16)
    run = stride(44, 72, 16, 44, -80)
    clip("walk", 28, walk, loop=True)
    clip("run", 18, run, loop=True)
    weary = {"spine": (26, 0, 0), "head": (14, 0, 0), "arm_L": (-30, 0, -8), "fore_L": (-70, 0, 0)}
    clip("weary", 40, [(t, merge(pose, weary)) for t, pose in stride(16, 20, 20, 8, -10)], loop=True)
    up = {"arm_L": (-150, 0, 26), "arm_R": (-120, 0, -26), "fore_L": (-30, 0, 0), "fore_R": (-60, 0, 0)}
    down = {"arm_L": (-120, 0, 26), "arm_R": (-150, 0, -26), "fore_L": (-60, 0, 0), "fore_R": (-30, 0, 0)}
    clip("panic", 16, [(t, merge(pose, up if t < 0.5 else down)) for t, pose in run], loop=True)

    # With a rifle: across the chest while walking, at the shoulder while aiming.
    carry = {"arm_R": (-8, 0, -14), "fore_R": (-62, 0, 26), "arm_L": (-34, 0, 4), "fore_L": (-72, 0, -34)}
    ready = pointing(merge(rest, carry), 38)
    clip("rifle_idle", 70, [(0, ready), (0.5, pointing(merge(breathe, carry), 38))], loop=True)
    clip("rifle_walk", 28, [(t, pointing(merge(pose, carry), 38)) for t, pose in walk], loop=True)
    clip("rifle_run", 18, [(t, pointing(merge(pose, carry), 48)) for t, pose in run], loop=True)
    hold = {
        "spine": (4, 0, 0), "head": (6, 0, -8),
        "arm_R": (-52, 0, -10), "fore_R": (-66, 0, 16), "arm_L": (-72, 0, -20), "fore_L": (-26, 0, -14),
    }  # fmt: skip
    aim = pointing(merge(rest, hold, {"leg_L": (-14, 0, 5), "leg_R": (14, 0, -5)}), 0)
    clip("aim_idle", 60, [(0, aim), (0.5, merge(aim, {"head": (7, 0, -8)}))], loop=True)
    clip("aim_walk", 34, [(t, pointing(merge(pose, hold), 0)) for t, pose in stride(18, 24, 4, 0, 0)], loop=True)
    kick = pointing(merge(aim, {"spine": (-8, 0, 0), "arm_R": (-44, 0, -12), "head": (0, 0, -8)}), 10)
    clip("shoot", 12, [(0, aim), (0.14, kick), (0.5, aim), (1, aim)])
    loading = pointing(merge(rest, {"spine": (10, 0, 0), "head": (24, 0, 0), "arm_R": (-20, 0, -10),
                                    "fore_R": (-70, 0, 20), "arm_L": (-34, 0, 0), "fore_L": (-80, 0, -30)}), 30)  # fmt: skip
    push = merge(loading, {"fore_L": (-104, 0, -20), "arm_L": (-26, 0, 4)})
    clip("reload", 50, [(0, ready), (0.12, loading), (0.27, push), (0.4, loading), (0.55, push), (0.7, loading),
                        (0.85, push), (1, ready)])  # fmt: skip
    # Lands at 40% of its length; see `strikeAt` in rules/tuning.ts.
    back = pointing(merge(rest, {"spine": (-6, -40, 0), "arm_R": (10, 0, -30), "fore_R": (-100, 0, 0),
                                 "arm_L": (-50, 0, -20), "fore_L": (-60, 0, 0)}), 80)  # fmt: skip
    hit = pointing(merge(rest, {"spine": (18, 40, 0), "arm_R": (-80, 0, 10), "fore_R": (-10, 0, 0), "arm_L": (-70, 0, 0),
                                "fore_L": (-30, 0, 0), "leg_L": (-28, 0, 4), "leg_R": (24, 0, -4)}), 120)  # fmt: skip
    clip("strike", 16, [(0, ready), (0.2, back), (0.4, hit), (0.6, hit), (1, ready)])
    clip("stab", 30, [
        (0, rest),
        (0.22, merge(rest, {"spine": (-10, -30, 0), "arm_R": (-160, 0, -10), "fore_R": (-50, 0, 0)})),
        (0.4, merge(rest, {"spine": (34, 24, 0), "arm_R": (-60, 0, 14), "fore_R": (-6, 0, 0),
                           "leg_L": (-30, 0, 4), "leg_R": (22, 0, -4)})),
        (0.6, merge(rest, {"spine": (30, 20, 0), "arm_R": (-50, 0, 14), "fore_R": (-10, 0, 0)})),
        (1, rest),
    ])  # fmt: skip

    # Close to the ground. The hips are 0.47 of the height up.
    sit = merge(rest, {
        "move": (0, -0.39 * h, 0), "spine": (14, 0, 0), "head": (6, 0, 0),
        "leg_L": (-84, 0, 16), "leg_R": (-84, 0, -16), "shin_L": (72, 0, 0), "shin_R": (72, 0, 0),
        "arm_L": (-44, 0, 4), "arm_R": (-44, 0, -4), "fore_L": (-34, 0, 0), "fore_R": (-34, 0, 0),
    })  # fmt: skip
    clip("sit", 90, [(0, sit), (0.5, merge(sit, {"spine": (18, 0, 0), "head": (2, 12, 0)}))], loop=True)
    kneel = merge(rest, {
        "move": (0, -0.24 * h, 0), "spine": (46, 0, 0), "head": (4, 0, 0),
        "leg_L": (-86, 0, 6), "leg_R": (-10, 0, -6), "shin_L": (88, 0, 0), "shin_R": (96, 0, 0),
        "arm_L": (-70, 0, 0), "arm_R": (-70, 0, 0), "fore_L": (-20, 0, 0), "fore_R": (-20, 0, 0),
    })  # fmt: skip
    mouth = merge(kneel, {"arm_L": (-80, 0, -6), "arm_R": (-80, 0, 6), "fore_L": (-100, 0, 0), "fore_R": (-100, 0, 0),
                          "head": (16, 0, 0)})  # fmt: skip
    clip("drink", 40, [(0, kneel), (0.5, mouth), (0.7, mouth)], loop=True)
    tug = merge(kneel, {"spine": (56, 14, 0), "head": (24, -10, 0), "arm_R": (-60, 0, 0), "fore_R": (-90, 0, 0)})
    gnaw = merge(mouth, {"spine": (54, -10, 0), "head": (22, 14, 0)})
    clip("eat", 22, [(0, tug), (0.35, gnaw), (0.6, merge(gnaw, {"head": (26, -12, 0)}))], loop=True)
    busy = merge(kneel, {"arm_R": (-52, 0, 10), "arm_L": (-78, 0, -10), "spine": (50, 8, 0)})
    clip("work", 24, [(0, kneel), (0.5, busy)], loop=True)

    flail_a = merge(rest, {"move": (0, 0.02 * h, 0), "spine": (-14, 0, 6), "head": (-22, 0, 0), "arm_L": (-165, 0, 34),
                           "arm_R": (-95, 0, -50), "leg_L": (-30, 0, 6), "leg_R": (20, 0, -6), "shin_R": (40, 0, 0)})  # fmt: skip
    flail_b = merge(flail_a, {"move": (0, -0.05 * h, 0), "spine": (-8, 0, -6), "arm_L": (-95, 0, 50),
                              "arm_R": (-165, 0, -34), "leg_L": (20, 0, 6), "leg_R": (-30, 0, -6)})  # fmt: skip
    clip("swept", 24, [(0, flail_a), (0.5, flail_b)], loop=True)
    reel = merge(rest, {"spine": (-24, 20, 0), "head": (-20, 0, 0), "arm_L": (-40, 0, 50), "arm_R": (-30, 0, -50)})
    flat = {
        "move": (0, -0.41 * h, 0), "hips": (-86, 0, 0), "spine": (-2, 0, 0), "head": (0, 24, 0),
        "arm_L": (0, 0, 52), "arm_R": (-10, 0, -34), "fore_L": (-26, 0, 0), "leg_L": (-4, 0, 12),
        "leg_R": (-16, 0, -8), "shin_R": (30, 0, 0),
    }  # fmt: skip
    clip("dead", 26, [(0, rest), (0.25, reel), (0.75, merge(flat, {"hips": (-90, 0, 0)})), (1, flat)])


def person(name, h, skin, coat, legs, hair, *, vest=None, skirt=None, apron=None, hat=None, beard=None, build=1.0,
           mask=None, fringe=None, braid=False):  # fmt: skip
    reset()
    k = h / 1.75
    shoulder, hip = 0.27 * k * build, 0.11 * k * build
    m = Model(name)

    def box(size, at, color, bone, **options):
        options.setdefault("bevel", 0.03 * k)
        m.box([v * k for v in size], [v * k for v in at], color, bone, **options)

    w = build
    box((0.34 * w, 0.24, 0.2), (0, 0, 0.85), legs, "hips")
    if skirt:
        box((0.6, 0.56, 0.66), (0, 0, 0.55), skirt, "hips", taper=0.55)
        box((0.34, 0.03, 0.56), (0, -0.215, 0.6), apron or skirt, "hips", turn=(-11, 0, 0), bevel=0)
    box((0.36 * w, 0.25, 0.28), (0, 0, 1.03), coat, "spine", taper=1.08)
    box((0.44 * w, 0.28, 0.32), (0, 0, 1.23), vest or coat, "spine", taper=0.88, bevel=0.05 * k)
    if vest:
        box((0.12, 0.02, 0.42), (0, -0.142, 1.16), "#e6dcc4", "spine", bevel=0)
    box((0.385 * w, 0.265, 0.055), (0, 0, 0.93), "#3b2616", "spine", bevel=0.01)
    m.tube(0.07 * k, 0.12 * k, (0, 0, 1.43 * k), skin, "head")
    box((0.26, 0.26, 0.29), (0, -0.01, 1.6), skin, "head", bevel=0.05 * k)
    box((0.06, 0.07, 0.08), (0, -0.16, 1.58), skin, "head", bevel=0.02)
    for x in (0.065, -0.065):
        box((0.04, 0.02, 0.05), (x, -0.142, 1.63), "#1c1a1a", "head", bevel=0)
        box((0.08, 0.03, 0.022), (x, -0.146, 1.685), hair, "head", bevel=0)
    box((0.29, 0.24, 0.12), (0, 0.04, 1.74), hair, "head", bevel=0.04)
    box((0.29, 0.1, 0.26 if not skirt else 0.38), (0, 0.12, 1.62 if not skirt else 1.55), hair, "head")
    if braid:
        for x in (0.12, -0.12):
            m.tube(0.035 * k, 0.26 * k, (x * k, 0.06 * k, 1.42 * k), hair, "head", sides=6, taper=0.7)
    if beard:
        box((0.24, 0.12, 0.2), (0, -0.11, 1.47), beard, "head", bevel=0.04, taper=1.2)
    if mask:
        box((0.28, 0.2, 0.17), (0, -0.08, 1.52), mask, "head", taper=1.1)
    if hat in ("wide", "black"):
        color, band = ("#7a5c3a", "#3b2616") if hat == "wide" else ("#1f1c1e", "#6b1f1a")
        m.tube(0.29 * k, 0.025 * k, (0, 0, 1.755 * k), color, "head", sides=12)
        m.tube(0.165 * k, 0.05 * k, (0, 0, 1.79 * k), band, "head", sides=10)
        m.tube(0.16 * k, 0.15 * k, (0, 0, 1.87 * k), color, "head", taper=0.78, sides=10)
    elif hat == "coonskin":
        m.tube(0.18 * k, 0.15 * k, (0, 0, 1.79 * k), "#6e5a45", "head", sides=10, taper=0.88)
        for i in range(4):
            shade = "#3a2e25" if i % 2 else "#8a7358"
            box((0.09, 0.08, 0.1), (0.05, 0.19 + i * 0.012, 1.72 - i * 0.09), shade, "head", bevel=0.02)
    elif hat == "bonnet":
        box((0.35, 0.3, 0.33), (0, 0.05, 1.66), "#e8dfc9", "head", bevel=0.07 * k)
        box((0.4, 0.17, 0.36), (0, -0.13, 1.67), "#e8dfc9", "head", bevel=0.02)
        box((0.27, 0.17, 0.26), (0, -0.15, 1.61), skin, "head", bevel=0.02)
        for x in (0.065, -0.065):
            box((0.04, 0.02, 0.05), (x, -0.236, 1.63), "#1c1a1a", "head", bevel=0)
    elif hat == "cap":
        box((0.31, 0.32, 0.09), (0, 0, 1.78), "#4e5a63", "head")
        box((0.24, 0.12, 0.03), (0, -0.19, 1.75), "#3c464e", "head", bevel=0)
    for side, x in (("L", 1), ("R", -1)):
        sx, hx = x * shoulder / k, x * hip / k
        box((0.145, 0.165, 0.3), (sx, 0, 1.23), coat, f"arm_{side}")
        box((0.12, 0.135, 0.26), (sx, 0, 0.94), coat, f"fore_{side}")
        if fringe:
            for i in range(4):
                box((0.02, 0.03, 0.09), (sx + x * 0.075, 0.03, 1.3 - i * 0.07), fringe, f"arm_{side}", bevel=0)
        box((0.11, 0.12, 0.13), (sx, -0.01, 0.75), skin, f"hand_{side}")
        box((0.165, 0.185, 0.4), (hx, 0, 0.63), legs, f"leg_{side}")
        box((0.145, 0.165, 0.34), (hx, 0, 0.29), legs, f"shin_{side}")
        box((0.155, 0.27, 0.14), (hx, -0.04, 0.07), "#33241a", f"shin_{side}")
    add_clips(rig(m.build(), skeleton(h, shoulder, hip)), h)
    export(os.path.join(OUT, f"{name}.glb"))


BUCKSKIN = "#b98a52"
person("trailblazer", 1.8, "#d9a07a", BUCKSKIN, "#8a6238", "#4a2f1a", hat="coonskin", fringe="#8f6535",
       beard="#4a2f1a", build=1.08)  # fmt: skip
person("farmer", 1.76, "#d9a07a", "#c9b68c", "#4b5a6e", "#5b3a1e", vest="#6b4a2b", hat="wide")
person("mother", 1.66, "#e3b696", "#5b7a94", "#cfc4a8", "#8a5a2c", skirt="#5b7a94", apron="#e6dcc4", hat="bonnet")
person("smith", 1.8, "#8a5a3c", "#a04a38", "#3a3a44", "#1f1816", hat="cap", build=1.15)
person("widow", 1.64, "#e6bfa0", "#7d4a5e", "#cfc4a8", "#7a7470", skirt="#7d4a5e", apron="#b9a98a")
person("elder", 1.68, "#dcae8c", "#7b7f62", "#54483a", "#cfcac0", beard="#dcd8ce", hat="black", vest="#55593f")
person("girl", 1.24, "#e6bfa0", "#c98a3c", "#e6dcc4", "#a4602c", skirt="#c98a3c", apron="#e6dcc4", braid=True)
person("boy", 1.28, "#cf9670", "#7fa06a", "#6b5236", "#3f2a18", hat="cap")
person("bandit", 1.78, "#c98f6a", "#3a3438", "#2a2a30", "#1a1614", hat="black", mask="#a3281e", vest="#221f22")
