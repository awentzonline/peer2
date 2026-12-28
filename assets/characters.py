"""Builds monster.glb and the villagers: blocky bodies on one shared skeleton and clip set."""
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
from modeling import Model, animate, export, reset, rig  # noqa: E402

OUT = sys.argv[sys.argv.index("--") + 1]


def skeleton(h, shoulder, hip):
    """Joints for a body of height `h`."""
    joints = {
        "hips": (None, (0, 0, 0.47 * h)),
        "spine": ("hips", (0, 0, 0.52 * h)),
        "head": ("spine", (0, 0, 0.82 * h)),
    }
    for side, x in (("L", 1), ("R", -1)):
        joints[f"arm_{side}"] = ("spine", (x * shoulder, 0, 0.77 * h))
        joints[f"fore_{side}"] = (f"arm_{side}", (x * shoulder, 0, 0.60 * h))
        joints[f"hand_{side}"] = (f"fore_{side}", (x * shoulder, 0, 0.43 * h))
        joints[f"leg_{side}"] = ("hips", (x * hip, 0, 0.47 * h))
        joints[f"shin_{side}"] = (f"leg_{side}", (x * hip, 0, 0.25 * h))
    return joints


def merge(*poses):
    result = {}
    for pose in poses:
        result.update(pose)
    return result


def step(swing, bend, lean=0, bob=0.0):
    """Legs in the middle of a stride; `swing` is positive when the left leg is in front."""
    return {
        "move": (0, bob, 0),
        "spine": (lean, -swing * 0.3, 0),
        "leg_L": (-swing, 0, 0),
        "leg_R": (swing, 0, 0),
        "shin_L": (bend if swing < 0 else 4, 0, 0),
        "shin_R": (bend if swing > 0 else 4, 0, 0),
    }


def add_clips(rig_obj, heavy):
    """`heavy` is the monster: stiff and slow, arms reaching out."""

    def clip(name, frames, keys, loop=False):
        animate(rig_obj, name, frames, keys, loop)

    if heavy:
        rest = {
            "spine": (6, 0, 0), "head": (4, 0, 0),
            "arm_L": (-18, 0, 12), "arm_R": (-18, 0, -12),
            "fore_L": (-28, 0, 0), "fore_R": (-28, 0, 0),
            "leg_L": (0, 0, 4), "leg_R": (0, 0, -4),
        }  # fmt: skip
        reach_a = {"arm_L": (-72, 0, 6), "arm_R": (-58, 0, -6), "fore_L": (-14, 0, 0), "fore_R": (-22, 0, 0)}
        reach_b = {"arm_L": (-58, 0, 6), "arm_R": (-72, 0, -6), "fore_L": (-22, 0, 0), "fore_R": (-14, 0, 0)}
        stride, bend, lean = 30, 34, 10
    else:
        rest = {
            "spine": (8, 0, 0), "head": (-4, 0, 0),
            "arm_L": (-30, 0, 14), "arm_R": (-34, 0, -10),
            "fore_L": (-62, 0, 0), "fore_R": (-70, 0, 0),
            "leg_L": (-10, 0, 5), "leg_R": (8, 0, -5), "shin_L": (12, 0, 0), "shin_R": (12, 0, 0),
        }  # fmt: skip
        reach_a = {"arm_L": (10, 0, 10), "arm_R": (-44, 0, -8), "fore_L": (-60, 0, 0), "fore_R": (-70, 0, 0)}
        reach_b = {"arm_L": (-44, 0, 10), "arm_R": (-20, 0, -8), "fore_L": (-60, 0, 0), "fore_R": (-70, 0, 0)}
        stride, bend, lean = 34, 48, 10

    breathe = merge(rest, {"move": (0, -0.02, 0), "spine": (rest["spine"][0] + 3, 0, 0)})
    clip("idle", 48, [(0, rest), (0.5, breathe)], loop=True)

    walk = [
        (0, merge(rest, step(stride, bend, lean), reach_b)),
        (0.25, merge(rest, step(0.1, bend, lean, 0.05), {"shin_R": (bend, 0, 0)})),
        (0.5, merge(rest, step(-stride, bend, lean), reach_a)),
        (0.75, merge(rest, step(-0.1, bend, lean, 0.05), {"shin_L": (bend, 0, 0)})),
    ]
    if heavy:  # keep reaching all the way through
        walk[1] = (0.25, merge(walk[1][1], reach_a))
        walk[3] = (0.75, merge(walk[3][1], reach_b))
    clip("walk", 30 if heavy else 22, walk, loop=True)

    overhead = {"arm_L": (-172, 0, 14), "arm_R": (-172, 0, -14), "fore_L": (-20, 0, 0), "fore_R": (-20, 0, 0)}
    clip("carry_idle", 48, [(0, merge(rest, overhead)), (0.5, merge(breathe, overhead))], loop=True)
    clip("carry_walk", 30, [(t, merge(pose, overhead)) for t, pose in walk], loop=True)

    panic = {"arm_L": (-160, 0, 30), "arm_R": (-130, 0, -30), "fore_L": (-30, 0, 0), "fore_R": (-50, 0, 0)}
    flail = {"arm_L": (-130, 0, 30), "arm_R": (-160, 0, -30), "fore_L": (-50, 0, 0), "fore_R": (-30, 0, 0)}
    clip(
        "panic", 14,
        [(t, merge(pose, panic if t < 0.5 else flail, {"head": (-20, 0, 0)})) for t, pose in walk],
        loop=True,
    )  # fmt: skip

    # Attacks land at 40% of their length; see `strikeAt` in packages/shared/src/tuning.ts.
    clip("punch1", 14, [
        (0, rest),
        (0.2, merge(rest, {"spine": (4, -35, 0), "arm_R": (20, 0, -30), "fore_R": (-100, 0, 0)})),
        (0.4, merge(rest, {"move": (0, -0.05, 0.12), "spine": (18, 40, 0), "arm_R": (-92, 0, 6),
                           "fore_R": (0, 0, 0), "leg_L": (-28, 0, 4), "leg_R": (24, 0, -4)})),
        (0.55, merge(rest, {"spine": (18, 36, 0), "arm_R": (-88, 0, 6), "fore_R": (-6, 0, 0),
                            "leg_L": (-28, 0, 4), "leg_R": (24, 0, -4)})),
        (1, rest),
    ])  # fmt: skip
    clip("punch2", 14, [
        (0, rest),
        (0.2, merge(rest, {"spine": (4, 35, 0), "arm_L": (10, 0, 60), "fore_L": (-80, 0, 0)})),
        (0.4, merge(rest, {"move": (0, -0.05, 0.12), "spine": (14, -50, 0), "arm_L": (-90, 0, -20),
                           "fore_L": (-20, 0, 0), "leg_R": (-28, 0, -4), "leg_L": (24, 0, 4)})),
        (0.55, merge(rest, {"spine": (14, -46, 0), "arm_L": (-86, 0, -20), "fore_L": (-24, 0, 0),
                            "leg_R": (-28, 0, -4), "leg_L": (24, 0, 4)})),
        (1, rest),
    ])  # fmt: skip
    wound_up = merge(rest, overhead, {"move": (0, 0.05, 0), "spine": (-20, 0, 0), "head": (-10, 0, 0)})
    crushed = merge(rest, {
        "move": (0, -0.2, 0.1), "spine": (48, 0, 0),
        "arm_L": (-70, 0, -8), "arm_R": (-70, 0, 8), "fore_L": (-10, 0, 0), "fore_R": (-10, 0, 0),
        "leg_L": (-46, 0, 8), "leg_R": (-10, 0, -8), "shin_L": (56, 0, 0), "shin_R": (40, 0, 0),
    })  # fmt: skip
    clip("smash", 22, [(0, rest), (0.28, wound_up), (0.4, crushed), (0.62, crushed), (1, rest)])
    clip("swing", 18, [
        (0, rest),
        (0.25, merge(rest, {"spine": (-6, -50, 0), "arm_R": (-150, 0, -40), "fore_R": (-60, 0, 0),
                            "hand_R": (-20, 0, 0)})),
        (0.4, merge(rest, {"move": (0, -0.08, 0.12), "spine": (24, 40, 0), "arm_R": (-70, 0, 20),
                           "fore_R": (-6, 0, 0), "hand_R": (75, 0, 0), "leg_L": (-30, 0, 4),
                           "leg_R": (24, 0, -4)})),
        (0.6, merge(rest, {"spine": (28, 56, 0), "arm_R": (-40, 0, 36), "fore_R": (-6, 0, 0),
                           "hand_R": (80, 0, 0), "leg_L": (-30, 0, 4), "leg_R": (24, 0, -4)})),
        (1, rest),
    ])  # fmt: skip
    level = {"hand_R": (100, 0, 0)}
    clip("stab", 18, [
        (0, rest),
        (0.25, merge(rest, level, {"spine": (0, -40, 0), "arm_R": (50, 0, -16), "fore_R": (-96, 0, 0)})),
        (0.4, merge(rest, level, {"move": (0, -0.08, 0.2), "spine": (22, 34, 0), "arm_R": (-80, 0, 6),
                                  "fore_R": (-6, 0, 0), "leg_L": (-36, 0, 4), "leg_R": (30, 0, -4)})),
        (0.6, merge(rest, level, {"spine": (20, 30, 0), "arm_R": (-76, 0, 6), "fore_R": (-10, 0, 0),
                                  "leg_L": (-36, 0, 4), "leg_R": (30, 0, -4)})),
        (1, rest),
    ])  # fmt: skip
    clip("throw", 16, [
        (0, wound_up),
        (0.4, merge(rest, {"move": (0, -0.05, 0.15), "spine": (40, 0, 0), "arm_L": (-100, 0, 0),
                           "arm_R": (-100, 0, 0), "leg_L": (-34, 0, 4), "leg_R": (26, 0, -4)})),
        (0.6, merge(rest, {"spine": (44, 0, 0), "arm_L": (-70, 0, 0), "arm_R": (-70, 0, 0),
                           "leg_L": (-34, 0, 4), "leg_R": (26, 0, -4)})),
        (1, rest),
    ])  # fmt: skip
    clip("grab", 10, [
        (0, rest),
        (0.4, merge(rest, {"move": (0, -0.12, 0.1), "spine": (44, 0, 0), "arm_L": (-80, 0, -6),
                           "arm_R": (-80, 0, 6), "leg_L": (-26, 0, 4), "shin_L": (30, 0, 0)})),
        (1, merge(rest, overhead)),
    ])  # fmt: skip

    tucked = {"leg_L": (-60, 0, 6), "leg_R": (-30, 0, -6), "shin_L": (70, 0, 0), "shin_R": (60, 0, 0)}
    clip("jump", 12, [(0, merge(rest, {"arm_L": (-120, 0, 30), "arm_R": (-120, 0, -30)})),
                      (1, merge(rest, tucked, {"arm_L": (-60, 0, 50), "arm_R": (-60, 0, -50)}))])  # fmt: skip
    clip("slam", 8, [(0, merge(wound_up, tucked)), (1, merge(wound_up, tucked, {"spine": (-28, 0, 0)}))])
    clip("land", 14, [(0, merge(crushed, {"move": (0, -0.35, 0.1)})), (0.4, crushed), (1, rest)])

    reel = merge(rest, {"move": (0, 0, -0.1), "spine": (-26, 20, 0), "head": (-24, 0, 0),
                        "arm_L": (-30, 0, 50), "arm_R": (-20, 0, -50)})  # fmt: skip
    clip("hit", 10, [(0, rest), (0.3, reel), (1, rest)])

    # Lying down is a turn of the hips; `move` keeps the back on the ground.
    drop = -0.40 if not heavy else -0.46
    height = 2.4 if heavy else 1.75
    flat = {
        "move": (0, drop * height, 0), "hips": (-90, 0, 0),
        "arm_L": (0, 0, 70), "arm_R": (0, 0, -60), "fore_L": (-10, 0, 0), "fore_R": (-20, 0, 0),
        "leg_L": (0, 0, 12), "leg_R": (-14, 0, -10), "shin_R": (30, 0, 0), "head": (6, 10, 0),
    }  # fmt: skip
    falling = {"move": (0, -0.1, -0.1), "hips": (-50, 0, 0), "arm_L": (-80, 0, 40), "arm_R": (-80, 0, -40),
               "leg_L": (-40, 0, 6), "leg_R": (-60, 0, -6), "head": (20, 0, 0)}  # fmt: skip
    crouched = merge(rest, {
        "move": (0, -0.22 * height, 0), "spine": (50, 0, 0), "leg_L": (-90, 0, 6), "leg_R": (-30, 0, -6),
        "shin_L": (100, 0, 0), "shin_R": (90, 0, 0), "arm_L": (-40, 0, 10), "arm_R": (-40, 0, -10),
    })  # fmt: skip
    clip("down", 40, [(0, rest), (0.12, falling), (0.28, flat), (0.62, flat), (0.82, crouched), (1, rest)])
    clip("ko", 20, [(0, rest), (0.35, falling), (0.75, flat), (1, flat)])

    struggle_a = {"hips": (-90, 0, 0), "arm_L": (-40, 0, 80), "arm_R": (30, 0, -80), "leg_L": (-50, 0, 10),
                  "leg_R": (20, 0, -10), "shin_L": (60, 0, 0), "head": (20, 0, 0)}  # fmt: skip
    struggle_b = {"hips": (-90, 0, 0), "arm_L": (30, 0, 80), "arm_R": (-40, 0, -80), "leg_L": (20, 0, 10),
                  "leg_R": (-50, 0, -10), "shin_R": (60, 0, 0), "head": (30, 0, 0)}  # fmt: skip
    clip("held", 16, [(0, struggle_a), (0.5, struggle_b)], loop=True)
    # A full forward tumble.
    clip("thrown", 16, [
        (t, merge(struggle_a if i % 2 else struggle_b, {"hips": (-90 + 360 * t, 0, 0)}))
        for i, t in enumerate((0, 0.25, 0.5, 0.75, 1))
    ])  # fmt: skip


def monster():
    reset()
    h, shoulder, hip = 2.4, 0.56, 0.2
    skin, dark, coat, shirt, trousers, boots = (
        "#7fa35a", "#5d7d42", "#2b2a33", "#6b6455", "#3a3f4a", "#17151a",
    )  # fmt: skip
    m = Model("Monster")
    m.box((0.62, 0.38, 0.26), (0, 0, 1.12), trousers, "hips")
    m.box((0.72, 0.44, 0.34), (0, 0, 1.36), coat, "spine", taper=1.1)
    m.box((0.98, 0.54, 0.46), (0, 0, 1.70), coat, "spine", taper=0.86, bevel=0.07)
    m.box((0.30, 0.05, 0.62), (0, -0.265, 1.58), shirt, "spine", bevel=0.01)
    m.box((0.05, 0.06, 0.20), (0.06, -0.28, 1.72), dark, "spine", turn=(0, 18, 0), bevel=0)  # scar
    m.tube(0.15, 0.22, (0, 0.0, 1.98), dark, "head")
    m.tube(0.05, 0.50, (0, 0.0, 1.98), "#9aa3ad", "head", turn=(0, 90, 0), sides=6)  # bolts
    for x in (0.25, -0.25):
        m.tube(0.085, 0.05, (x, 0, 1.98), "#c4ccd4", "head", turn=(0, 90, 0), sides=6)
    m.box((0.44, 0.46, 0.50), (0, -0.03, 2.27), skin, "head", bevel=0.05, taper=1.06)
    m.box((0.34, 0.10, 0.12), (0, -0.25, 2.09), skin, "head", bevel=0.03)  # jaw
    m.box((0.46, 0.10, 0.09), (0, -0.27, 2.36), dark, "head", bevel=0.02)  # brow
    m.box((0.10, 0.12, 0.12), (0, -0.30, 2.25), skin, "head", bevel=0.03)  # nose
    m.box((0.20, 0.02, 0.03), (0, -0.305, 2.11), "#2a3320", "head", bevel=0)  # mouth
    for x in (0.11, -0.11):
        m.box((0.09, 0.02, 0.05), (x, -0.27, 2.29), "#f4e9a0", "head", bevel=0)
        m.box((0.03, 0.02, 0.05), (x, -0.28, 2.29), "#1a1a1a", "head", bevel=0)
    m.box((0.50, 0.52, 0.12), (0, -0.01, 2.53), "#141218", "head", bevel=0.02)  # flat hair
    for x in (-0.17, -0.03, 0.12):
        m.box((0.10, 0.05, 0.10), (x, -0.27, 2.47), "#141218", "head", bevel=0.01)
    for i in range(3):  # stitches on the forehead
        m.box((0.015, 0.02, 0.07), (0.10 + i * 0.045, -0.275, 2.42), "#3c2a2a", "head", bevel=0)
    for side, x in (("L", 1), ("R", -1)):
        m.box((0.30, 0.34, 0.24), (x * 0.55, 0, 1.83), coat, f"arm_{side}", bevel=0.07)
        m.box((0.25, 0.27, 0.46), (x * shoulder, 0, 1.63), coat, f"arm_{side}")
        m.box((0.23, 0.25, 0.20), (x * shoulder, 0, 1.36), coat, f"fore_{side}")
        m.box((0.19, 0.20, 0.24), (x * shoulder, 0, 1.18), skin, f"fore_{side}")  # short sleeves
        m.box((0.20, 0.21, 0.02), (x * shoulder, 0, 1.12), "#3c2a2a", f"fore_{side}", bevel=0)
        m.box((0.26, 0.28, 0.26), (x * shoulder, -0.02, 0.96), skin, f"hand_{side}", bevel=0.05)
        m.box((0.08, 0.10, 0.16), (x * (shoulder - 0.14), -0.12, 1.0), skin, f"hand_{side}", bevel=0.02)
        m.box((0.29, 0.32, 0.56), (x * hip, 0, 0.84), trousers, f"leg_{side}")
        m.box((0.25, 0.28, 0.34), (x * hip, 0, 0.46), trousers, f"shin_{side}")
        m.box((0.31, 0.44, 0.22), (x * hip, -0.04, 0.23), boots, f"shin_{side}", taper=0.85)
        m.box((0.34, 0.52, 0.13), (x * hip, -0.06, 0.065), boots, f"shin_{side}", bevel=0.02)
    add_clips(rig(m.build(), skeleton(h, shoulder, hip)), heavy=True)
    export(os.path.join(OUT, "monster.glb"))


def villager(name, skin, top, vest, legs, hair, hat=None, beard=False, skirt=None, bald=False):
    reset()
    h, shoulder, hip = 1.75, 0.29, 0.11
    m = Model(name)
    m.box((0.36, 0.24, 0.18), (0, 0, 0.84), legs, "hips")
    if skirt:
        m.box((0.56, 0.50, 0.62), (0, 0, 0.62), skirt, "hips", taper=0.62)
        m.box((0.30, 0.04, 0.50), (0, -0.21, 0.66), "#d8cfb8", "hips", turn=(-9, 0, 0), bevel=0)
    m.box((0.38, 0.25, 0.26), (0, 0, 1.02), top, "spine", taper=1.08)
    m.box((0.46, 0.28, 0.30), (0, 0, 1.24), vest, "spine", taper=0.88, bevel=0.05)
    m.box((0.12, 0.02, 0.44), (0, -0.142, 1.14), top, "spine", bevel=0)
    m.box((0.40, 0.27, 0.06), (0, 0, 0.92), "#3b2616", "spine", bevel=0.01)
    m.tube(0.075, 0.12, (0, 0, 1.43), skin, "head")
    m.box((0.27, 0.27, 0.30), (0, -0.01, 1.60), skin, "head", bevel=0.05)
    m.box((0.07, 0.08, 0.08), (0, -0.17, 1.58), skin, "head", bevel=0.02)
    for x in (0.065, -0.065):
        m.box((0.045, 0.02, 0.05), (x, -0.145, 1.635), "#1c1a1a", "head", bevel=0)
        m.box((0.08, 0.03, 0.025), (x, -0.15, 1.69), hair, "head", turn=(0, x * 260, 0), bevel=0)
    if not bald:
        m.box((0.30, 0.24, 0.12), (0, 0.04, 1.75), hair, "head", bevel=0.04)
        m.box((0.30, 0.10, 0.26 if not skirt else 0.44), (0, 0.13, 1.62 if not skirt else 1.54), hair, "head")
    if beard:
        m.box((0.25, 0.12, 0.20), (0, -0.12, 1.47), hair, "head", bevel=0.04, taper=1.2)
    if hat == "wide":
        m.tube(0.27, 0.03, (0, 0, 1.77), "#5a4630", "head", sides=10)
        m.tube(0.16, 0.16, (0, 0, 1.86), "#5a4630", "head", taper=0.75, sides=10)
    elif hat == "cap":
        m.box((0.32, 0.34, 0.09), (0, -0.01, 1.78), "#4a4f58", "head", bevel=0.03)
        m.box((0.24, 0.12, 0.03), (0, -0.20, 1.755), "#3c4048", "head", bevel=0)
    elif hat == "scarf":
        m.box((0.32, 0.31, 0.16), (0, 0.02, 1.74), "#a84a3c", "head", bevel=0.05)
        m.box((0.31, 0.08, 0.34), (0, 0.13, 1.58), "#a84a3c", "head", bevel=0.03)
    for side, x in (("L", 1), ("R", -1)):
        m.box((0.15, 0.17, 0.30), (x * shoulder, 0, 1.23), top, f"arm_{side}")
        m.box((0.125, 0.14, 0.26), (x * shoulder, 0, 0.94), top, f"fore_{side}")
        m.box((0.12, 0.13, 0.13), (x * shoulder, -0.01, 0.75), skin, f"hand_{side}")
        m.box((0.17, 0.19, 0.40), (x * hip, 0, 0.63), legs, f"leg_{side}")
        m.box((0.14, 0.16, 0.34), (x * hip, 0, 0.29), "#cfc4a8", f"shin_{side}")
        m.box((0.16, 0.27, 0.13), (x * hip, -0.04, 0.065), "#33241a", f"shin_{side}")
    add_clips(rig(m.build(), skeleton(h, shoulder, hip)), heavy=False)
    export(os.path.join(OUT, f"{name}.glb"))


monster()
villager("farmer", "#d9a07a", "#c9b68c", "#6b4a2b", "#4b4636", "#4a2f1a", hat="wide", beard=True)
villager("smith", "#c98f6a", "#8f3b32", "#4a3d33", "#2f3440", "#1f1a18", hat="cap")
villager("widow", "#e3b696", "#b9b3a4", "#3f5a6b", "#cfc4a8", "#8a5a2c", hat="scarf", skirt="#3f5a6b")
