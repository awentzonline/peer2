"""Builds the people: pioneers, scouts and bandits, and the clips that they share."""
import os
import sys

from cast import BANDITS, PIONEERS, SCOUTS
from human import generate
from motions import (
    FRAMES,
    REST,
    RUN,
    SPRINT,
    WALK,
    Motions,
    add_common,
    add_illness,
    add_violence,
    going,
    idling,
    merge,
    standing,
    wave,
)
from shrink import shrink
from stance import face, grasp, support

OUT = sys.argv[sys.argv.index("--") + 1]


FORESTOCK = (0, -0.11, 0.36)
"""Where the left hand holds a rifle that is in the right one."""


def armed(pose, grip, pitch, yaw=0.0, roll=0.0, bone="chest", left=FORESTOCK):
    """The right hand holds a rifle at `grip`, in the frame of `bone`, which points up by `pitch` and
    to the left by `yaw`. The left hand is on it as well, or where `left` says."""
    pose = merge(pose, {"arm_R": (-20, 0, -16), "fore_R": (-70, 0, 10), "arm_L": (-44, 0, 10), "fore_L": (-60, 0, -20)})
    # Moving the arm turns the hand, and turning the hand moves the palm.
    for _ in range(3):
        pose = face(grasp(pose, "R", grip, bone), "R", pitch, yaw, roll)
    for _ in range(3 if left else 0):
        pose = support(grasp(pose, "L", left, "hand_R"), "L", "hand_R", 0.9)
    return pose


def add_rifle(motions):
    """Across the chest while walking, at the shoulder while aiming."""
    clip = motions.clip
    grip = (-0.15, -0.13, 0.2)

    def carried(pitch, rock):
        def upper(t, pose):
            near = (grip[0], grip[1] + rock * 0.004 * wave(t, 0.1, 2), grip[2])
            return armed(pose, near, pitch + rock * wave(t, 0.12, 2), 44 + rock * wave(t, 0.1))

        return upper

    clip("rifle_idle", 170, idling(lambda t, pose: armed(pose, (-0.15, -0.15, 0.19), 36 + 1.2 * wave(t, 0.35, 2), 46)), loop=True)
    clip("rifle_walk", FRAMES["walk"], going(WALK, FRAMES["walk"], carried(36, 2)), loop=True)
    clip("rifle_run", FRAMES["run"], going(RUN, FRAMES["run"], carried(44, 4)), loop=True)
    clip("rifle_sprint", FRAMES["sprint"], going(SPRINT, FRAMES["sprint"], carried(52, 6)), loop=True)

    # Sideways on, with the cheek on the stock.
    feet = {"left": {"ahead": 0.17, "out": 0.1, "yaw": 4}, "right": {"ahead": -0.15, "out": 0.13, "yaw": 42, "knee": 24}}
    body = {"move": (0.01, -0.045, 0.02), "hips": (0, -20, 0), "spine": (9, -22, 0), "head": (6, 40, 11), "lids": 14}

    def aiming(back=0.0, up=0.0, breath=0.0):
        looks = merge(body, {"spine": (9 - back * 160, -22, 0), "goggle": back * 0.2, "lids": 14 - back * 300})
        return armed(standing(looks, **feet), (-0.115, 1.395 + breath + back * 0.5, 0.33 - back), up, 0, 0, None)

    clip("aim_idle", 80, [(i / 8, aiming(breath=0.004 * wave(i / 8))) for i in range(8)], loop=True)

    def on_the_move(t, pose):
        pose = merge(pose, {"spine": (10, -24 - pose["hips"][1], pose["spine"][2]), "head": (4, 24, 10), "lids": 14})
        return armed(pose, (-0.115, 1.375 + 0.006 * wave(t, 0.1, 2), 0.33), 0, 0, 0, None)

    clip("aim_walk", 28, going(WALK, 28, on_the_move, stride=1.35, drop=0.07, bounce=0.01, lean=6, sway=0.015, turn=4), loop=True)
    clip("shoot", 12, [(0, aiming()), (0.14, aiming(back=0.06, up=9)), (0.3, aiming(back=0.035, up=4)), (0.6, aiming()), (1, aiming())])
    ready = armed(standing(), (-0.15, -0.15, 0.19), 36, 46)

    def loading(left, bone_up, neck=22):
        pose = standing({"spine": (9, 0, 0), "head": (neck, 6, 0), "move": (0.01, -0.03, 0)})
        pose = armed(pose, (-0.13, -0.1 + bone_up, 0.2), 28, 30, 0, "chest", None)
        return grasp(pose, "L", *left)

    pouch, lock = loading(((0.13, 0.05, 0.13), "spine"), 0), loading(((0.02, -0.06, 0.1), "hand_R"), 0.02)
    clip("reload", 50, [(0, ready), (0.12, pouch), (0.27, lock), (0.4, pouch), (0.55, lock), (0.7, pouch), (0.85, lock), (1, ready)])
    # Lands at 40% of its length; see `strikeAt` in rules/tuning.ts.
    back = armed(standing({"move": (-0.02, -0.05, -0.05), "hips": (0, -16, 0), "spine": (-4, -26, 0), "head": (4, 32, 0)},
                          left={"ahead": 0.14}, right={"ahead": -0.16}), (-0.2, 0.0, 0.1), 82, 20)  # fmt: skip
    hit = armed(standing({"move": (0, -0.11, 0.12), "hips": (8, 16, 0), "spine": (14, 26, 0), "head": (-12, -30, 0), "jaw": 24},
                         left={"ahead": 0.34, "yaw": 4}, right={"ahead": -0.24, "pitch": 30, "yaw": 20}), (-0.06, 0.13, 0.42), 128, 10)  # fmt: skip
    clip("strike", 16, [(0, ready), (0.2, back), (0.4, hit), (0.58, hit), (1, ready)])


people = {f"pioneer_{i}": human for i, human in enumerate(PIONEERS)}
people |= {f"scout_{i}": human for i, human in enumerate(SCOUTS)}
people |= {f"bandit_{i}": human for i, human in enumerate(BANDITS)}
folder = os.path.join(OUT, "people")
os.makedirs(folder, exist_ok=True)
for name, human in people.items():
    generate(human, os.path.join(folder, f"{name}.glb"))
    shrink(os.path.join(folder, f"{name}.glb"))

motions = Motions()
for add in (add_common, add_illness, add_violence, add_rifle):
    add(motions)
motions.export(os.path.join(folder, "moves.glb"))
shrink(os.path.join(folder, "moves.glb"))
