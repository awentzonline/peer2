"""Builds the clips that monsters and villagers share: `people.py` makes their bodies. Those of actions
are called like the actions in the rules. Every strike lands at 40% of its clip: see `strikeAt` in rules/tuning.ts."""
import math
import os
import sys

from motions import FRAMES, JOG, REST, Motions, add_common, add_illness, going, grasp, merge, standing, wave, wield
from shrink import shrink
from stance import joint, stand

OUT = sys.argv[sys.argv.index("--") + 1]
ANGRY = {"jaw": 24, "goggle": 0.012, "lids": -10}
LUNGE = {"left": {"ahead": 0.32, "yaw": 4}, "right": {"ahead": -0.26, "pitch": 28, "yaw": 20}}
OTHER = {"left": {"ahead": -0.26, "pitch": 28, "yaw": 20}, "right": {"ahead": 0.32, "yaw": 4}}
WIDE = {"left": {"ahead": 0.08, "out": 0.2, "yaw": 18, "knee": 16}, "right": {"ahead": -0.06, "out": 0.2, "yaw": 18, "knee": 16}}
SHAFT = (0, -0.11, 0.42)
"""Where the left hand holds a pitchfork that is in the right one."""


def hands(pose, left=None, right=None, bone=None):
    """Palms at these places."""
    for side, goal in (("L", left), ("R", right)):
        if goal:
            pose = grasp(pose, side, goal, bone)
    return pose


def overhead(pose, wide=0.2, high=2.02, ahead=0.1):
    return hands(merge(pose, {"arm_L": (-165, 0, 10), "arm_R": (-165, 0, -10), "fore_L": (-20, 0, 0), "fore_R": (-20, 0, 0)}),
                 (wide, high, ahead), (-wide, high, ahead))  # fmt: skip


def add_monstrous(motions):
    """Stiff, slow, and with both arms out in front."""
    clip = motions.clip

    def reaching(t, pose, lurch=0.0):
        sway = wave(t, 0.1)
        return merge(pose, {
            "arm_L": (-74 - 7 * sway - lurch, 0, 3), "arm_R": (-64 + 7 * sway - lurch, 0, -3), "fore_L": (-10, 0, 0), "fore_R": (-18, 0, 0),
            "hand_L": (-16 - 8 * sway, 0, 0), "hand_R": (-10 + 8 * sway, 0, 0),
        })  # fmt: skip

    def looming(t):
        air = wave(t, 0.3)
        pose = merge(REST, {"move": (0.02 * wave(t), -0.03 + 0.005 * air, 0), "spine": (9 - 2.5 * air, 3 * wave(t), 2 * wave(t, 0.1)), "head": (2 + 2 * air, -6 * wave(t, 0.1), 5),
                            "arm_L": (-22 - 3 * air, 0, 13), "arm_R": (-30 - 3 * air, 0, -13), "fore_L": (-34, 0, 0), "fore_R": (-26, 0, 0), "lids": 14, "jaw": 4 + 2 * air})  # fmt: skip
        return pose

    def on_wide_feet(pose):
        return stand(pose, {"ahead": 0.05, "out": 0.15, "yaw": 16}, {"ahead": -0.05, "out": 0.15, "yaw": 16})

    clip("loom", 80, [(i / 12, on_wide_feet(looming(i / 12))) for i in range(12)], loop=True)
    gait = {"stride": 1.9, "stance": 0.52, "ahead": 0.44, "drop": 0.05, "bounce": 0.03, "push": 40, "strike": -14, "lift": 0.07, "kick": 6, "out": 0.12,
            "sway": 0.055, "tilt": 6, "lean": 9, "turn": 9, "twist": 4, "toes": 12}  # fmt: skip
    clip("lumber", 27, going(JOG, 27, lambda t, pose: merge(reaching(t, pose), {"head": (-3, 0, 8 * wave(t, 0.3)), "jaw": 8 + 5 * wave(t, 0, 2)}), low=0.03, arms=0, elbow=0, flex=0, spread=7, **gait),
         loop=True)  # fmt: skip
    clip("carry_loom", 80, [(i / 12, overhead(on_wide_feet(merge(looming(i / 12), {"spine": (-3, 0, 0), "head": (-10, 0, 0)})))) for i in range(12)], loop=True)
    clip("carry_lumber", 27, going(JOG, 27, lambda t, pose: overhead(merge(pose, {"spine": (-2, pose["spine"][1], pose["spine"][2])})), low=0.03, arms=0, elbow=0, flex=0, spread=7, **gait),
         loop=True)  # fmt: skip

    up = overhead(standing({"move": (0, -0.03, -0.03), "spine": (-14, 0, 0), "head": (-10, 0, 0)}, ANGRY, **WIDE), 0.12)
    down = hands(standing({"move": (0, -0.24, 0.02), "hips": (24, 0, 0), "spine": (42, 0, 0), "head": (-22, 0, 0), "arm_L": (-70, 0, 0), "arm_R": (-70, 0, 0)}, ANGRY, **WIDE),
                 (0.07, 0.62, 0.66), (-0.07, 0.62, 0.66))  # fmt: skip
    ready = on_wide_feet(looming(0))
    clip("smash", 22, [(0, ready), (0.26, up), (0.4, down), (0.62, down), (1, ready)])
    flung = hands(standing({"move": (0, -0.1, 0.08), "hips": (12, 0, 0), "spine": (26, 0, 0), "head": (-22, 0, 0), "arm_L": (-90, 0, 0), "arm_R": (-90, 0, 0)}, ANGRY, **LUNGE),
                  (0.16, 1.3, 0.72), (-0.16, 1.3, 0.72))  # fmt: skip
    clip("throw", 16, [(0, up), (0.16, merge(up, {"spine": (-22, 0, 0)})), (0.4, flung), (0.62, flung), (1, ready)])
    scoop = hands(standing({"move": (0, -0.16, 0.03), "hips": (18, 0, 0), "spine": (34, 0, 0), "head": (-14, 0, 0), "arm_L": (-70, 0, 0), "arm_R": (-70, 0, 0)}, **WIDE),
                  (0.14, 0.8, 0.6), (-0.14, 0.8, 0.6))  # fmt: skip
    clip("grab", 10, [(0, ready), (0.4, scoop), (1, up)])

    # Pulls at both ends of somebody, until there are two of them.
    strain = overhead(standing({"move": (0, -0.1, 0), "spine": (4, 0, 0), "head": (-24, 0, 0)}, {"jaw": 6, "goggle": 0.02, "lids": 30}, **WIDE), 0.1, 1.95)
    apart = hands(standing({"move": (0, -0.05, 0), "spine": (-14, 0, 0), "head": (-26, 0, 0), "arm_L": (-150, 0, 60), "arm_R": (-150, 0, -60)}, {"jaw": 44, "goggle": 0.02, "lids": -16}, **WIDE),
                  (0.62, 1.78, 0.05), (-0.62, 1.78, 0.05))  # fmt: skip
    gulp = merge(apart, {"jaw": 20, "head": (-30, 0, 6), "lids": 30})
    clip("tear", 34, [(0, up), (0.12, strain), (0.2, overhead(strain, 0.14, 1.97)), (0.3, strain), (0.4, apart), (0.55, gulp), (0.66, apart), (0.78, gulp), (1, ready)])

    # Pulls until something comes off. From then on it is a weapon, held like a club.
    def pulling(out, high, ahead, up, spine, mad):
        pose = standing({"move": (0, -0.08, 0), "spine": (-6, spine, 0), "head": (-14, -spine, 0), "arm_L": (-165, 0, 10), "arm_R": (-150, 0, -40), "fore_L": (-20, 0, 0), "fore_R": (-30, 0, 0)}, mad, **WIDE)  # fmt: skip
        return wield(hands(pose, (0.18, 1.98, 0.1)), "R", (-out, high, ahead), up)

    pull = pulling(0.24, 1.96, 0.14, 100, 6, {"jaw": 6, "goggle": 0.02, "lids": 30})
    off = pulling(0.62, 1.74, 0.16, 70, -24, {"jaw": 44, "goggle": 0.02, "lids": -16})
    clip("rip", 24, [(0, up), (0.12, pull), (0.2, pulling(0.3, 1.94, 0.14, 100, 2, {"jaw": 10, "lids": 30})), (0.29, pull), (0.4, off), (0.62, off), (1, ready)])

    tucked = {"leg_L": (-62, 0, 6), "leg_R": (-34, 0, -6), "shin_L": (74, 0, 0), "shin_R": (62, 0, 0), "foot_L": (24, 0, 0), "foot_R": (30, 0, 0)}
    leap = merge(REST, {"spine": (-6, 0, 0), "arm_L": (-120, 0, 30), "arm_R": (-120, 0, -30), "leg_L": (6, 0, 4), "leg_R": (18, 0, -4), "foot_L": (40, 0, 0), "foot_R": (40, 0, 0)}, ANGRY)
    clip("jump", 12, [(0, leap), (1, merge(leap, tucked, {"arm_L": (-70, 0, 50), "arm_R": (-70, 0, -50), "spine": (14, 0, 0)}))])
    over = overhead(merge(REST, tucked, ANGRY, {"spine": (-10, 0, 0)}), 0.1)
    clip("slam", 8, [(0, over), (1, merge(over, {"spine": (-24, 0, 0)}))])
    ground = hands(standing({"move": (0, -0.42, 0.02), "hips": (28, 0, 0), "spine": (48, 0, 0), "head": (-34, 0, 0), "arm_L": (-70, 0, 6), "arm_R": (-70, 0, -6)}, ANGRY, **WIDE),
                   (0.2, 0.12, 0.62), (-0.2, 0.12, 0.62))  # fmt: skip
    clip("land", 14, [(0, ground), (0.35, ground), (1, ready)])


def guard(breath=0.0, *looks):
    """Fists up."""
    pose = standing({"move": (0, -0.05, 0), "hips": (0, -14, 0), "spine": (12, -8, 0), "head": (-4, 20, 0), "arm_L": (-50, 0, 8), "arm_R": (-40, 0, -14), "fore_L": (-80, 0, 0), "fore_R": (-90, 0, 0),
                     "lids": -4, "jaw": 6}, *looks, left={"ahead": 0.17, "knee": 12}, right={"ahead": -0.16, "yaw": 34, "knee": 20})  # fmt: skip
    return hands(pose, (0.1, 1.3 + breath, 0.36), (-0.12, 1.24 + breath, 0.24))


def add_fights(motions):
    """What both sides do."""
    clip = motions.clip
    clip("fists", 36, [(i / 8, guard(0.012 * wave(i / 8, 0, 2))) for i in range(8)], loop=True)
    ready = guard()

    def punch(back, hit, feet, twist):
        drawn = standing(ANGRY, {"move": (0, -0.04, -0.05), "hips": (0, -14 * twist, 0), "spine": (0, -24 * twist, 0), "head": (0, 30 * twist, 0), "arm_L": (-40, 0, 14), "arm_R": (-40, 0, -14),
                                 "fore_L": (-90, 0, 0), "fore_R": (-90, 0, 0)})  # fmt: skip
        out = standing(ANGRY, {"move": (0, -0.12, 0.12), "hips": (6, 16 * twist, 0), "spine": (14, 26 * twist, 0), "head": (-14, -34 * twist, 0), "arm_L": (-60, 0, 8), "arm_R": (-60, 0, -8),
                               "fore_L": (-60, 0, 0), "fore_R": (-60, 0, 0)}, **feet)  # fmt: skip
        return hands(drawn, **back), hands(out, **hit)

    drawn, out = punch({"right": (-0.24, 1.16, -0.1), "left": (0.14, 1.32, 0.34)}, {"right": (-0.02, 1.4, 0.72), "left": (0.2, 1.14, 0.16)}, LUNGE, 1)
    clip("punch1", 14, [(0, ready), (0.2, drawn), (0.4, out), (0.55, out), (1, ready)])
    drawn, out = punch({"left": (0.42, 1.3, 0.0), "right": (-0.14, 1.3, 0.3)}, {"left": (-0.08, 1.42, 0.62), "right": (-0.2, 1.14, 0.16)}, OTHER, -1)
    clip("punch2", 14, [(0, ready), (0.2, drawn), (0.4, out), (0.55, out), (1, ready)])

    # Weapons lie across the right palm; `up` says how far up they should point.
    def swinging(spine, turn, grip, up, yaw=0, feet=None, arm=-100, bend=45):
        pose = standing(ANGRY, {"move": (0, -0.1 if feet else -0.04, 0.08 if feet else -0.04), "hips": (4, turn * 0.5, 0), "spine": (spine, turn, 0), "head": (-spine * 0.6, -turn * 1.2, 0),
                                "arm_R": (arm, 0, -10), "fore_R": (-40, 0, 0), "arm_L": (10, 0, 30), "fore_L": (-60, 0, 0)}, **(feet or {}))  # fmt: skip
        return wield(pose, "R", grip, up, yaw, bend=bend)

    carried = swinging(6, -6, (-0.3, 1.2, 0.3), 74)
    clip("swing", 18, [(0, carried), (0.25, swinging(-10, -26, (-0.3, 1.78, -0.04), 128)), (0.4, swinging(26, 22, (-0.12, 0.98, 0.64), 4, 0, LUNGE, -50, 60)),
                       (0.6, swinging(34, 32, (0.06, 0.74, 0.52), -28, 16, LUNGE, -30, 60)), (1, carried)])  # fmt: skip

    def forking(back, spine, up=2.0, high=1.06, feet=None, breath=0.0, apart=1.0):
        turn = -18 if back < 0.1 else 6
        pose = standing(ANGRY if feet else {}, {"move": (0, -0.1, 0.1 if feet else 0), "hips": (0, turn, 0), "spine": (spine, turn, 0), "head": (-spine * 0.5, -turn * 1.8, 0)},
                        **(feet or {"left": {"ahead": 0.18, "knee": 12}, "right": {"ahead": -0.17, "yaw": 36, "knee": 20}}))  # fmt: skip
        # Elbow out, or the hand could not point it ahead.
        pose = merge(pose, {"arm_R": (10, 0, -48), "fore_R": (-70, 0, 0), "arm_L": (-50, 0, 10), "fore_L": (-50, 0, 0)})
        pose = wield(pose, "R", (-0.2, high + breath, back), up, 6, bend=60)
        way = joint(pose, "hand_R")[1][:, 2]
        up, yaw = math.degrees(math.asin(way[1])), math.degrees(math.atan2(way[0], way[2]))
        return wield(pose, "L", (*SHAFT[:2], SHAFT[2] * apart), up, yaw, "hand_R")

    level = forking(0.06, 10, 14)
    clip("stab", 18, [(0, level), (0.25, forking(-0.1, 2, 6)), (0.4, forking(0.36, 24, 0, 1.1, LUNGE, apart=0.7)), (0.6, forking(0.33, 22, 2, 1.1, LUNGE, apart=0.7)), (1, level)])

    # Over the shoulder and away, like a spear. The left arm shows where to.
    def hurling(back, high, up, spine, turn, feet):
        pose = standing(ANGRY, {"move": (0, -0.1, -0.06 if back < 0 else 0.12), "hips": (0, turn * 0.5, 0), "spine": (spine, turn, 0), "head": (-spine * 0.6, -turn * 1.3, 0),
                                "arm_R": (-120, 0, -40), "fore_R": (-70, 0, 0), "arm_L": (-80, 0, 12) if back < 0 else (20, 0, 24), "fore_L": (-12, 0, 0)}, **feet)  # fmt: skip
        return wield(pose, "R", (-0.26, high, back), up, 4, bend=60)

    aim = hurling(-0.24, 1.66, 8, -14, -34, OTHER)
    gone = hurling(0.62, 1.5, -4, 26, 30, LUNGE)
    clip("hurl", 18, [(0, level), (0.24, aim), (0.4, gone), (0.6, gone), (1, ready)])

    # How the mob comes along: for the upper half, above any legs.
    clip("fork", 30, [(i / 8, forking(0.06 + 0.03 * wave(i / 8), 10, 14 + 3 * wave(i / 8, 0.2), breath=0.012 * wave(i / 8, 0, 2))) for i in range(8)], loop=True)

    def shaking(t, out, high, ahead, up, mad):
        pump = wave(t, 0, 2)
        looks = {**ANGRY, "jaw": 20 + 10 * pump} if mad else {"jaw": 6}
        pose = standing(looks, {"spine": (6, -6, -3), "head": (-6, 6, 4 * wave(t)), "arm_R": (-40, 0, -24), "fore_R": (-80, 0, 0), "arm_L": (-40, 0, 14), "fore_L": (-90, 0, 0)})
        pose = wield(pose, "R", (out, high + 0.05 * pump, ahead), up + 6 * pump)
        return grasp(pose, "L", (0.16, 1.28 + 0.04 * wave(t, 0.4, 2), 0.32))

    clip("torch", 34, [(i / 12, shaking(i / 12, -0.4, 1.4, 0.38, 84, True)) for i in range(12)], loop=True)
    clip("club", 34, [(i / 12, shaking(i / 12, -0.34, 1.3, 0.3, 108, False)) for i in range(12)], loop=True)


def add_pain(motions):
    clip = motions.clip
    ready = guard()
    shock = {"jaw": 34, "goggle": 0.022, "lids": -16}
    reel = standing({"move": (0.02, -0.06, -0.12), "hips": (-8, 10, 0), "spine": (-24, 20, 6), "head": (-26, 24, 0), "arm_L": (-50, 0, 44), "arm_R": (-30, 0, -56), "fore_L": (-40, 0, 0), "fore_R": (-50, 0, 0)},
                    shock, right={"ahead": -0.24, "pitch": 16})  # fmt: skip
    clip("hit", 10, [(0, ready), (0.25, reel), (0.5, merge(reel, {"head": (-10, 10, 0)})), (1, ready)])

    flat = {"move": (0, -0.7, -0.3), "hips": (-88, 0, 0), "spine": (-2, 0, 0), "head": (2, 26, 0), "arm_L": (2, 0, 62), "arm_R": (-4, 0, -52), "fore_L": (-30, 0, 10), "fore_R": (-12, 0, -20),
            "leg_L": (-3, 14, 12), "leg_R": (-20, -16, -8), "shin_R": (38, 0, 0), "foot_L": (34, 0, 14), "foot_R": (30, 0, -10), "jaw": 20, "lids": 60}  # fmt: skip
    falling = {"move": (0, -0.16, -0.24), "hips": (-52, 0, 0), "spine": (14, 0, 0), "arm_L": (-90, 0, 46), "arm_R": (-80, 0, -50), "leg_L": (-44, 0, 6), "leg_R": (-62, 0, -6), "shin_L": (30, 0, 0),
               "shin_R": (20, 0, 0), "head": (20, 0, 0), **shock}  # fmt: skip
    sitting = {"move": (0, -0.7, -0.12), "hips": (-24, 0, 0), "spine": (40, 0, 0), "head": (6, -14, 10), "arm_L": (30, 0, 24), "arm_R": (24, 0, -24), "fore_L": (-10, 0, 0), "fore_R": (-10, 0, 0),
               "leg_L": (-66, 0, 10), "leg_R": (-92, 0, -8), "shin_L": (30, 0, 0), "shin_R": (76, 0, 0), "lids": 40, "jaw": 12}  # fmt: skip
    crouched = stand(merge(REST, {"move": (0, -0.4, 0.02), "hips": (24, 0, 0), "spine": (40, 0, 0), "head": (-24, 0, 0), "arm_L": (-50, 0, 10), "arm_R": (-50, 0, -10)}),
                     {"ahead": 0.16, "out": 0.13}, {"ahead": -0.2, "pitch": 34, "out": 0.13})  # fmt: skip
    clip("down", 40, [(0, reel), (0.12, falling), (0.24, flat), (0.3, merge(flat, {"head": (-8, 20, 0), "leg_L": (-14, 10, 12)})), (0.36, flat), (0.56, flat), (0.7, sitting), (0.86, crouched), (1, ready)])

    def struggling(t, turn=0.0):
        beat = lambda shift: wave(t, shift, 2)  # noqa: E731
        return merge(REST, {
            "hips": (-90 + turn, 0, 5 * wave(t)), "spine": (4 + 6 * beat(0.1), 10 * wave(t, 0.2), 0), "head": (24 + 10 * beat(0.2), 20 * wave(t, 0.3), 0),
            "arm_L": (-30 + 42 * beat(0), 0, 84), "arm_R": (-30 - 42 * beat(0), 0, -84), "fore_L": (-34, 0, 0), "fore_R": (-34, 0, 0),
            "leg_L": (-16 + 36 * beat(0.1), 0, 9), "leg_R": (-16 - 36 * beat(0.1), 0, -9), "shin_L": (36 - 28 * beat(0.2), 0, 0), "shin_R": (36 + 28 * beat(0.2), 0, 0),
            "foot_L": (30, 0, 0), "foot_R": (30, 0, 0), "jaw": 36, "goggle": 0.02, "lids": -16,
        })  # fmt: skip

    clip("held", 20, [(i / 12, struggling(i / 12)) for i in range(12)], loop=True)
    # Once head over heels.
    clip("thrown", 16, [(i / 12, struggling(i / 12, 360 * i / 12)) for i in range(13)])


folder = os.path.join(OUT, "people")
os.makedirs(folder, exist_ok=True)
motions = Motions()
for add in (add_common, add_illness, add_monstrous, add_fights, add_pain):
    add(motions)
assert FRAMES["walk"] == 30 and FRAMES["run"] == 18
motions.export(os.path.join(folder, "moves.glb"))
shrink(os.path.join(folder, "moves.glb"))
