"""Builds the clips that cousins and greys share: `people.py` and `aliens.py` make their bodies."""
import os
import sys

from motions import REST, Motions, add_common, add_illness, add_violence, armed, face, grasp, merge, standing, wave
from shrink import shrink

OUT = sys.argv[sys.argv.index("--") + 1]


def add_guns(motions):
    clip = motions.clip
    # Sideways on, with bent knees: the floor moves.
    feet = {"left": {"ahead": 0.2, "out": 0.12, "yaw": 4, "knee": 14}, "right": {"ahead": -0.18, "out": 0.15, "yaw": 42, "knee": 24}}
    body = {"move": (0.01, -0.075, 0.02), "hips": (0, -20, 0), "spine": (9, -22, 0), "head": (6, 40, 11), "lids": 10}

    def aiming(back=0.0, up=0.0, breath=0.0):
        looks = merge(body, {"spine": (9 - back * 160, -22, 0), "goggle": back * 0.2, "lids": 10 - back * 300, "jaw": back * 260})
        return armed(standing(looks, **feet), (-0.115, 1.365 + breath + back * 0.5, 0.33 - back), up, 0, 0, None)

    clip("aim", 40, [(i / 8, aiming(breath=0.008 * wave(i / 8))) for i in range(8)], loop=True)
    clip("shoot", 12, [(0, aiming()), (0.14, aiming(back=0.07, up=11)), (0.3, aiming(back=0.04, up=5)), (0.6, aiming()), (1, aiming())])

    # A tube on the right shoulder, beside the head.
    def shouldering(back=0.0, breath=0.0):
        looks = merge(body, {"spine": (6 - back * 220, -10, 0), "head": (4, 24, 14), "goggle": back * 0.2, "jaw": back * 300})
        return armed(standing(looks, **feet), (-0.19, 1.36 + breath, 0.27 - back), back * 90, 0, 0, None, (0.0, -0.02, 0.24))

    clip("bazooka", 40, [(i / 8, shouldering(breath=0.007 * wave(i / 8))) for i in range(8)], loop=True)
    clip("bazooka_shoot", 18, [(0, shouldering()), (0.12, shouldering(back=0.12)), (0.4, shouldering(back=0.06)), (1, shouldering())])

    # A big revolver in one hand, which takes the arm along when it goes off.
    def showing_off(up=0.0, back=0.0, breath=0.0):
        looks = {"move": (0, -0.06, 0), "hips": (0, 12, 0), "spine": (2 - back * 90, 22, 0), "head": (2, -28, -4), "lids": 8 - back * 200,
                 "jaw": back * 160, "arm_R": (-80, 0, 8), "fore_R": (-10, 0, 0), "arm_L": (20, 0, 30), "fore_L": (-74, 0, -30)}  # fmt: skip
        pose = standing(looks, left={**feet["right"], "yaw": 40}, right={**feet["left"], "yaw": 4})
        return face(grasp(pose, "R", (-0.12, 1.4 + breath + up * 0.006, 0.56 - back)), "R", up)

    clip("pistol", 40, [(i / 8, showing_off(breath=0.007 * wave(i / 8))) for i in range(8)], loop=True)
    clip("pistol_shoot", 15, [(0, showing_off()), (0.14, showing_off(62, 0.2)), (0.36, showing_off(44, 0.13)), (0.7, showing_off(8, 0.02)), (1, showing_off())])

    # Greys hold theirs out in front, with one hand.
    def pointing(up=0.0, back=0.0, breath=0.0):
        pose = standing({"spine": (4, 24, 0), "head": (4, -20, 0), "arm_R": (-80, 0, 8), "fore_R": (-10, 0, 0), "arm_L": (14, 0, 14), "fore_L": (-34, 0, 0)},
                        left={"ahead": -0.14}, right={"ahead": 0.16})  # fmt: skip
        return face(grasp(pose, "R", (-0.1, 1.3 + breath + up * 0.004, 0.6 - back)), "R", up)

    clip("point", 40, [(i / 8, pointing(breath=0.006 * wave(i / 8))) for i in range(8)], loop=True)
    clip("zap", 12, [(0, pointing()), (0.2, pointing(26, 0.1)), (0.5, pointing(8, 0.03)), (1, pointing())])


def add_driving(motions):
    """On a seat whose cushion is 0.42 m above the feet."""

    def seated(turn=0.0, bounce=0.0, lean=0.0, **looks):
        pose = merge(REST, {
            "move": (0, -0.3 + bounce, 0), "hips": (-14, 0, 0), "spine": (6 + lean, 0, turn * 0.12), "head": (6 - lean, 0, -turn * 0.1),
            "leg_L": (-72, 0, 8), "leg_R": (-66, 0, -5), "shin_L": (62, 0, 0), "shin_R": (48, 0, 0), "foot_L": (10, 0, 0), "foot_R": (16, 0, 0),
            "arm_L": (-50, 0, 6), "arm_R": (-50, 0, -6), "fore_L": (-40, 0, 0), "fore_R": (-40, 0, 0), **looks,
        })  # fmt: skip
        for side, x in (("L", 1), ("R", -1)):
            pose = grasp(pose, side, (x * 0.17, 0.98 + x * turn * 0.002, 0.46))
        return pose

    motions.clip("drive", 30, [(i / 10, seated(6 * wave(i / 10), 0.006 * wave(i / 10, 0.2, 2))) for i in range(10)], loop=True)
    motions.clip("holler", 24, [(i / 8, seated(12 * wave(i / 8), 0.015 * wave(i / 8, 0.2, 2), -10, jaw=34 + 8 * wave(i / 8, 0, 2), lids=-14, goggle=0.012))
                                for i in range(8)], loop=True)  # fmt: skip


folder = os.path.join(OUT, "people")
os.makedirs(folder, exist_ok=True)
motions = Motions()
for add in (add_common, add_illness, add_violence, add_guns, add_driving):
    add(motions)
motions.export(os.path.join(folder, "moves.glb"))
shrink(os.path.join(folder, "moves.glb"))
