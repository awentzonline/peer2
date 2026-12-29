"""Builds the people: pioneers, scouts and bandits, and the clips that they share."""
import os
import sys

from cast import BANDITS, PIONEERS, SCOUTS
from human import generate
from motions import BREATHE, REST, RUN, WALK, Motions, add_common, add_illness, add_violence, merge, stride
from shrink import shrink

OUT = sys.argv[sys.argv.index("--") + 1]


def pointing(pose, pitch):
    """Turns the right hand so that a rifle in it points up by this angle, whatever the arm does."""
    total = sum(pose.get(bone, (0, 0, 0))[0] for bone in ("hips", "spine", "arm_R", "fore_R"))
    return merge(pose, {"hand_R": (-pitch - total, 0, 0)})


def add_rifle(motions):
    """Across the chest while walking, at the shoulder while aiming."""
    clip = motions.clip
    carry = {"arm_R": (-8, 0, -14), "fore_R": (-62, 0, 26), "arm_L": (-34, 0, 4), "fore_L": (-72, 0, -34)}
    ready = pointing(merge(REST, carry), 38)
    clip("rifle_idle", 70, [(0, ready), (0.5, pointing(merge(BREATHE, carry), 38))], loop=True)
    clip("rifle_walk", 28, [(t, pointing(merge(pose, carry), 38)) for t, pose in WALK], loop=True)
    clip("rifle_run", 18, [(t, pointing(merge(pose, carry), 48)) for t, pose in RUN], loop=True)
    hold = {
        "spine": (4, 0, 0), "head": (6, 0, -8), "lids": 14,
        "arm_R": (-52, 0, -10), "fore_R": (-66, 0, 16), "arm_L": (-72, 0, -20), "fore_L": (-26, 0, -14),
    }  # fmt: skip
    aim = pointing(merge(REST, hold, {"leg_L": (-14, 0, 5), "leg_R": (14, 0, -5)}), 0)
    clip("aim_idle", 60, [(0, aim), (0.5, merge(aim, {"head": (7, 0, -8)}))], loop=True)
    clip("aim_walk", 34, [(t, pointing(merge(pose, hold), 0)) for t, pose in stride(18, 24, 4, 0, 0)], loop=True)
    kick = pointing(merge(aim, {"spine": (-8, 0, 0), "arm_R": (-44, 0, -12), "head": (0, 0, -8), "goggle": 0.01}), 10)
    clip("shoot", 12, [(0, aim), (0.14, kick), (0.5, aim), (1, aim)])
    loading = pointing(merge(REST, {"spine": (10, 0, 0), "head": (24, 0, 0), "arm_R": (-20, 0, -10),
                                    "fore_R": (-70, 0, 20), "arm_L": (-34, 0, 0), "fore_L": (-80, 0, -30)}), 30)  # fmt: skip
    push = merge(loading, {"fore_L": (-104, 0, -20), "arm_L": (-26, 0, 4)})
    clip("reload", 50, [(0, ready), (0.12, loading), (0.27, push), (0.4, loading), (0.55, push), (0.7, loading),
                        (0.85, push), (1, ready)])  # fmt: skip
    # Lands at 40% of its length; see `strikeAt` in rules/tuning.ts.
    back = pointing(merge(REST, {"spine": (-6, -40, 0), "arm_R": (10, 0, -30), "fore_R": (-100, 0, 0),
                                 "arm_L": (-50, 0, -20), "fore_L": (-60, 0, 0)}), 80)  # fmt: skip
    hit = pointing(merge(REST, {"spine": (18, 40, 0), "arm_R": (-80, 0, 10), "fore_R": (-10, 0, 0), "arm_L": (-70, 0, 0),
                                "fore_L": (-30, 0, 0), "leg_L": (-28, 0, 4), "leg_R": (24, 0, -4), "jaw": 24}), 120)  # fmt: skip
    clip("strike", 16, [(0, ready), (0.2, back), (0.4, hit), (0.6, hit), (1, ready)])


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
