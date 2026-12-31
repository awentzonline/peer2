"""Clips that any human from `human.py` can play.

A pose maps joints to (pitch, yaw, roll) in degrees, as in `animate` in modeling.py: for what hangs
(arms, legs), a negative pitch swings forward and a positive roll to the character's left; for what
stands (spine, head), a positive pitch leans forward and a positive roll to the right. Three entries
are special: `move` shifts the whole body by (left, up, forward) metres, `goggle` pushes the eyes out
by metres, and `jaw`, `lids` may be a single number: degrees of opening the mouth, and of closing the
eyes.

`spine` and `head` are what the whole back and the whole neck do; the joints in between get a share.
Legs are seldom posed by hand: `stand` and `gait` in stance.py say where the feet are, and `grasp`
where a hand is, so that nothing slides or hangs in the air.
"""

import math

import bpy
import numpy as np
from human import HEIGHT, JOINTS
from modeling import export, reset
from stance import angles_of, face, gait, grasp, joint, share, stand, support, turned


def merge(*poses):
    result = {}
    for pose in poses:
        result.update(pose)
    return result


class Motions:
    """An armature of average size that collects clips; the engine fits them to everybody else."""

    def __init__(self):
        reset()
        armature = bpy.data.armatures.new("Rig")
        self.rig = bpy.data.objects.new("Rig", armature)
        bpy.context.collection.objects.link(self.rig)
        bpy.context.view_layer.objects.active = self.rig
        bpy.ops.object.mode_set(mode="EDIT")
        for name, (parent, (x, y, z)) in JOINTS.items():
            bone = armature.edit_bones.new(name)
            bone.head, bone.tail = (x, y, z), (x, y, z + 0.1)
            if parent:
                bone.parent = armature.edit_bones[parent]
        bpy.ops.object.mode_set(mode="OBJECT")
        for bone in self.rig.pose.bones:
            bone.rotation_mode = "XYZ"
        self.rig.animation_data_create()

    def clip(self, name, frames, keys, loop=False):
        """`keys` is a list of (time from 0 to 1, pose)."""
        action = bpy.data.actions.new(name)
        action.use_fake_user = True
        self.rig.animation_data.action = action
        if loop:
            keys = [*keys, (1, keys[0][1])]
        for time, pose in keys:
            frame, pose = time * frames, share(pose)
            unknown = set(pose) - set(JOINTS) - {"move", "goggle"}
            assert not unknown, f"{name}: no such joints: {unknown}"
            for bone in self.rig.pose.bones:
                bone.rotation_euler = [math.radians(a) for a in pose.get(bone.name, (0, 0, 0))]
                bone.keyframe_insert("rotation_euler", frame=frame)
            hips, eyes = self.rig.pose.bones["hips"], self.rig.pose.bones["eyes"]
            hips.location = pose.get("move", (0, 0, 0))
            eyes.location = (0, 0, pose.get("goggle", 0))
            hips.keyframe_insert("location", frame=frame)
            eyes.keyframe_insert("location", frame=frame)
        for curve in action.fcurves:
            for point in curve.keyframe_points:
                point.interpolation = "BEZIER"
                point.handle_left_type = point.handle_right_type = "AUTO_CLAMPED"

    def export(self, path):
        export(path)


# ---- Poses to start from ----

REST = {
    "spine": (2, 0, 0),
    "arm_L": (-4, 0, 7), "arm_R": (-4, 0, -7), "fore_L": (-16, 0, -4), "fore_R": (-16, 0, 4),
    "leg_L": (0, 0, 3), "leg_R": (0, 0, -3),
}  # fmt: skip
FEET = {"left": {"ahead": 0.03, "out": 0.105, "yaw": 12}, "right": {"ahead": -0.03, "out": 0.11, "yaw": 16}}


def wave(t, shift=0.0, times=1):
    return math.cos(2 * math.pi * times * (t - shift))


def standing(*poses, left=None, right=None):
    """Upright, with the feet where they are at ease, or as `step_on` in stance.py takes it."""
    pose = merge(REST, {"move": (0, -0.012, 0)}, *poses)
    return stand(pose, {**FEET["left"], **(left or {})}, {**FEET["right"], **(right or {})})


def breathing(t, side=1.0, breaths=2, amount=1.0):
    """How somebody stands who has nothing to do. The weight is on one leg, from -1 to 1, which
    lifts that hip; the shoulders tilt the other way."""
    air = amount * wave(t, 0.3, breaths)
    late = amount * wave(t, 0.36, breaths)
    return {
        "move": (0.032 * side, -0.014 - 0.012 * abs(side) + 0.003 * air, 0),
        "hips": (0, -3 * side, 3.4 * side),
        "spine": (3 - 1.6 * air, 2 * side, -4.6 * side),
        "head": (-1.5 + 1.3 * late, 2 * side, 1.6 * side),
        "arm_L": (-5 - 1.2 * late, 0, 7.5 + 1.2 * air + 1.5 * side), "arm_R": (-5 - 1.2 * late, 0, -7.5 - 1.2 * air + 1.5 * side),
        "fore_L": (-17 - 2 * late, 0, -5), "fore_R": (-19 - 2 * late, 0, 5),
    }  # fmt: skip


def eased(t, keys):
    """A smooth curve through a list of (time, value)."""
    for (a, p), (b, q) in zip(keys, keys[1:]):
        if t <= b:
            f = (t - a) / (b - a)
            return p + (q - p) * f * f * (3 - 2 * f)
    return keys[-1][1]


SHIFTS = [(0, 1), (0.38, 1), (0.5, -1), (0.88, -1), (1, 1)]
"""From one leg to the other, and back."""


def idling(upper=None, times=24, blinks=(0.17, 0.62, 0.66)):
    """Keys for standing about. `upper(t, pose)` may change everything but the feet."""
    keys = []
    for t in sorted({i / times for i in range(times)} | {b + d for b in blinks for d in (-0.012, 0, 0.012)}):
        pose = merge(REST, breathing(t, eased(t, SHIFTS)))
        if upper:
            pose = upper(t, pose)
        if t in blinks:
            pose["lids"] = 62
        keys.append((t, stand(pose, FEET["left"], FEET["right"])))
    return keys


def kneeling(*poses, low=0.0):
    """On the right knee, bent over something on the ground."""
    pose = merge(REST, {"move": (0, -0.41 - low, -0.02), "hips": (12, 0, 0), "spine": (36, 0, 0), "head": (6, 0, 0)}, *poses)
    return stand(pose, {"ahead": 0.3, "out": 0.13, "knee": 16}, {"ankle": (-0.36, 0.115), "out": 0.12, "pitch": 62, "yaw": 0})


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


def wield(pose, side, grip, pitch, yaw=0.0, bone=None, bend=45):
    """A fist around a shaft at `grip`, which should point up by `pitch` and to the left by `yaw`. The hand goes on
    from the forearm: it may turn around the shaft, but only bends by `bend` degrees. The shaft makes up for the rest."""
    goal = turned((-pitch, yaw, 0))[:, 2]
    arm, fore, hand = (f"{part}_{side}" for part in ("arm", "fore", "hand"))
    for i in range(6):
        pose = grasp(pose, side, grip, bone)
        _, turn = joint(pose, fore)
        along = -turn[:, 1]
        aside = goal - (goal @ along) * along
        aside /= np.linalg.norm(aside)
        lean = np.radians(np.clip(np.degrees(np.arcsin(np.clip(goal @ along, -1, 1))), -bend, bend))
        shaft = np.cos(lean) * aside + np.sin(lean) * along
        fingers = np.cos(lean) * along - np.sin(lean) * aside
        fist = np.stack([np.cross(-fingers, shaft), -fingers, shaft], axis=1)
        # Half of the turn around the forearm happens in it, not all of it at the wrist.
        local = turn.T @ np.cross(-along, aside)
        twist = np.degrees(np.arctan2(-local[2], local[0]))
        _, upper = joint(pose, arm)
        if i == 5:
            turn = turn @ turned((0, twist / 2, 0))
            pose = {**pose, fore: angles_of(upper.T @ turn)}
        pose = {**pose, hand: angles_of(turn.T @ fist)}
    return pose


# ---- Gaits: the length of a stride in metres, and in frames. The game has to know both. ----

WALK = {"stride": 1.65, "stance": 0.54, "ahead": 0.42, "drop": 0.045, "bounce": 0.02, "push": 48}
JOG = {"stride": 2.0, "stance": 0.4, "ahead": 0.42, "drop": 0.07, "bounce": 0.028, "low": 0.19, "push": 50, "strike": -9,
       "lift": 0.12, "kick": 24, "out": 0.06, "lean": 8, "twist": 9, "arms": 28, "elbow": 66, "flex": 22, "spread": 9,
       "turn": 8, "tilt": 4, "sway": 0.012}  # fmt: skip
RUN = {**JOG, "stride": 2.6, "stance": 0.33, "drop": 0.085, "bounce": 0.034, "low": 0.16, "push": 55, "strike": -6, "lift": 0.2,
       "kick": 34, "out": 0.05, "lean": 13, "arms": 40, "elbow": 74, "flex": 26, "turn": 10, "twist": 11}  # fmt: skip
SPRINT = {**RUN, "stride": 3.8, "stance": 0.25, "ahead": 0.4, "drop": 0.1, "bounce": 0.036, "low": 0.12, "push": 60, "strike": 2,
          "lift": 0.28, "kick": 40, "out": 0.04, "lean": 21, "arms": 54, "elbow": 82, "turn": 12, "twist": 13}  # fmt: skip
FRAMES = {"walk": 30, "jog": 22, "run": 18, "sprint": 14}


def going(how, frames, upper=None, **changes):
    """Keys for each frame of a gait."""
    keys, missing = gait(frames, **{**how, **changes}, upper=upper)
    assert missing < 0.03, f"A leg is {missing:.3f} m too short"
    return keys


# ---- Clips ----


def add_common(motions):
    """Everyday life and its end, none of which needs anything in the hands."""
    clip = motions.clip

    def look_about(t, pose):
        turn = eased(t, [(0, 0), (0.2, 0), (0.27, 24), (0.42, 20), (0.5, 0), (0.7, -5), (0.76, -30), (0.86, -26), (0.95, 0), (1, 0)])
        pitch, yaw, roll = pose["head"]
        back = pose["spine"]
        return merge(pose, {"head": (pitch, yaw + turn, roll), "spine": (back[0], back[1] + turn * 0.25, back[2])})

    clip("idle", 170, idling(look_about), loop=True)
    clip("walk", FRAMES["walk"], going(WALK, FRAMES["walk"]), loop=True)
    clip("jog", FRAMES["jog"], going(JOG, FRAMES["jog"]), loop=True)
    clip("run", FRAMES["run"], going(RUN, FRAMES["run"]), loop=True)

    def drooping(t, pose):
        # Holds its belly, and is always a bit too late to catch itself.
        stagger = 5 * wave(t, 0.4)
        pose = merge(pose, {
            "spine": (25 + 3 * wave(t, 0.1, 2), pose["spine"][1], pose["spine"][2] - stagger),
            "head": (17 + 5 * wave(t, 0.2, 2), 5 * wave(t, 0.3), 8 + stagger),
            "arm_R": (-30 + 7 * wave(t, 0.55), 0, -4 + 4 * wave(t, 0.3)), "fore_R": (-10, 0, 0), "hand_R": (14, 0, 0),
            "jaw": 12 + 4 * wave(t, 0, 2), "lids": 30, "arm_L": (-22, 0, 16), "fore_L": (-80, 0, -40),
        })  # fmt: skip
        return grasp(pose, "L", (0.03, -0.02, 0.2), "spine")

    clip("weary", 36, going(WALK, 36, drooping, stride=1.45, stance=0.62, ahead=0.4, drop=0.07, lift=0.008, kick=4, strike=-8, push=40,
                            sway=0.045, tilt=6, toes=12, out=0.09), loop=True)  # fmt: skip

    def terrified(t, pose):
        # Each hand draws ovals in the air on its own side, beside the head and above it.
        spin = lambda shift: wave(t, shift, 2)  # noqa: E731
        pose = merge(pose, {
            "arm_L": (-15, 0, 140), "arm_R": (-15, 0, -140), "fore_L": (-45, 0, 0), "fore_R": (-45, 0, 0),
            "hand_L": (22 * spin(0.2), 0, 14 * spin(0.05)), "hand_R": (22 * spin(0.38), 0, -14 * spin(0.23)),
            "spine": (2, pose["spine"][1], 6 * wave(t, 0.1)), "head": (-12, 12 * wave(t, 0.2), 6 * wave(t, 0.05)),
            "jaw": 34 + 6 * spin(0), "goggle": 0.014, "lids": -14,
        })  # fmt: skip
        for side, out, late in (("L", 1, 0), ("R", -1, 0.18)):
            goal = (out * (0.4 + 0.1 * spin(late)), 0.7 + 0.15 * spin(late + 0.125), 0.04 + 0.08 * spin(late + 0.06))
            pose = grasp(pose, side, goal, "chest")
        return pose

    clip("panic", 17, going(RUN, 17, terrified, stride=2.4, lift=0.24, out=0.09, toes=16), loop=True)

    # Close to the ground.
    def by_the_fire(t):
        rub = 0.02 * wave(t, 0, 6) * eased(t, [(0, 1), (0.45, 1), (0.52, 0), (0.92, 0), (1, 1)])
        apart = eased(t, [(0, 0.035), (0.45, 0.035), (0.55, 0.12), (0.9, 0.12), (1, 0.035)])
        air = wave(t, 0.3, 3)
        pose = merge(REST, {
            "move": (0, -0.69, -0.12), "hips": (-14, 0, 0), "spine": (32 - 1.6 * air, 0, 0),
            "head": (-8 + 1.4 * air, eased(t, [(0, 0), (0.55, 0), (0.65, 22), (0.8, 18), (0.9, 0), (1, 0)]), 0),
            "arm_L": (-50, 0, 10), "arm_R": (-50, 0, -10), "fore_L": (-40, 0, 0), "fore_R": (-40, 0, 0),
            "hand_L": (-40, 0, 0), "hand_R": (-40, 0, 0), "lids": 14,
        })  # fmt: skip
        pose = stand(pose, {"ahead": 0.36, "out": 0.17, "knee": 14}, {"ahead": 0.42, "out": 0.15, "knee": 10})
        return grasp(grasp(pose, "L", (apart, 0.5, 0.42 + rub)), "R", (-apart, 0.5, 0.42 - rub))

    clip("sit", 150, [(i / 36, by_the_fire(i / 36)) for i in range(36)], loop=True)

    scoop = kneeling({"spine": (50, 0, 0), "head": (-6, 0, 0)})
    for side, x in (("L", 0.045), ("R", -0.045)):
        scoop = grasp(scoop, side, (x, 0.05, 0.5))
    sip = kneeling({"spine": (26, 0, 0), "head": (8, 0, 0), "jaw": 16, "arm_L": (-70, 0, -4), "arm_R": (-70, 0, 4),
                    "fore_L": (-100, 0, 0), "fore_R": (-100, 0, 0)})  # fmt: skip
    for side, x in (("L", 0.03), ("R", -0.03)):
        sip = grasp(sip, side, (x, 0.055, 0.2), "head")
    clip("drink", 52, [(0, scoop), (0.12, merge(scoop, {"head": (0, 0, 0)})), (0.42, sip), (0.52, merge(sip, {"jaw": 5, "head": (-6, 0, 0)})),
                       (0.62, merge(sip, {"jaw": 15})), (0.72, merge(sip, {"jaw": 4, "head": (-8, 0, 0)}))], loop=True)  # fmt: skip

    def busy(t):
        saw = wave(t)
        pose = kneeling({"spine": (44 + 3 * saw, 6 * saw, 0), "head": (2 - 2 * saw, -5 * saw, 6 * wave(t, 0.2)), "jaw": 4})
        pose = grasp(pose, "R", (-0.07, 0.17, 0.46 + 0.085 * saw))
        return grasp(pose, "L", (0.11, 0.13 + 0.02 * wave(t, 0.3), 0.48))

    clip("work", 24, [(i / 10, busy(i / 10)) for i in range(10)], loop=True)

    def drowning(t):
        beat = lambda shift, times=1: wave(t, shift, times)  # noqa: E731
        return merge(REST, {
            "move": (0.02 * beat(0.1), -0.02 + 0.06 * beat(0), 0), "hips": (0, 10 * beat(0.2), 5 * beat(0.1)),
            "spine": (-10 - 5 * beat(0.1), -12 * beat(0.25), -7 * beat(0.12)), "head": (-20 + 7 * beat(0.2, 2), 14 * beat(0.4), 0),
            "arm_L": (-125 - 45 * beat(0), 0, 38 + 12 * beat(0.25)), "arm_R": (-125 + 45 * beat(0), 0, -38 + 12 * beat(0.25)),
            "fore_L": (-30 - 26 * beat(0.18), 0, 0), "fore_R": (-30 + 26 * beat(0.18), 0, 0),
            "hand_L": (-26 * beat(0.3), 0, 0), "hand_R": (26 * beat(0.3), 0, 0),
            "leg_L": (-14 - 26 * beat(0.4, 2), 0, 7), "leg_R": (-14 + 26 * beat(0.4, 2), 0, -7),
            "shin_L": (34 - 26 * beat(0.52, 2), 0, 0), "shin_R": (34 + 26 * beat(0.52, 2), 0, 0),
            "foot_L": (34, 0, 0), "foot_R": (34, 0, 0), "jaw": 24 + 13 * beat(0.1), "goggle": 0.014,
        })  # fmt: skip

    clip("swept", 30, [(i / 16, drowning(i / 16)) for i in range(16)], loop=True)

    # Is hit, staggers, gives way at the knees, and lands on its back, which shakes everything.
    shock = {"jaw": 34, "goggle": 0.02, "lids": -16}
    reel = standing({"move": (0.02, -0.05, -0.09), "hips": (-6, 8, 0), "spine": (-20, 16, 4), "head": (16, -8, 0), "arm_L": (-52, 0, 34),
                     "arm_R": (-34, 0, -44), "fore_L": (-40, 0, 0), "fore_R": (-50, 0, 0)}, shock, right={"ahead": -0.16, "pitch": 8})  # fmt: skip
    sag = stand(merge(REST, {"move": (0.02, -0.3, -0.26), "hips": (-22, 6, 0), "spine": (6, 10, 4), "head": (-26, 10, 0), "arm_L": (-84, 0, 40),
                             "arm_R": (-70, 0, -48), "fore_L": (-24, 0, 0), "fore_R": (-30, 0, 0)}, shock),
                {"ahead": 0.05, "pitch": 14, "out": 0.12, "knee": 14}, {"ahead": -0.14, "pitch": 34, "out": 0.12, "knee": 4})  # fmt: skip
    flat = {
        "move": (0, -0.7, -0.3), "hips": (-88, 0, 0), "spine": (-2, 0, 0), "head": (2, 26, 0),
        "arm_L": (2, 0, 58), "arm_R": (-4, 0, -40), "fore_L": (-30, 0, 10), "fore_R": (-12, 0, -20), "leg_L": (-3, 14, 12),
        "leg_R": (-20, -16, -8), "shin_R": (38, 0, 0), "foot_L": (34, 0, 14), "foot_R": (30, 0, -10),
        "jaw": 24, "lids": 20, "goggle": 0.012,
    }  # fmt: skip
    slam = merge(flat, {"move": (0, -0.71, -0.3), "hips": (-86, 0, 0), "spine": (6, 0, 0), "head": (22, 0, 0), "arm_L": (-46, 0, 50), "arm_R": (-56, 0, -36),
                        "leg_L": (-34, 0, 10), "leg_R": (-46, 0, -8), "shin_L": (30, 0, 0), "shin_R": (44, 0, 0)}, shock)  # fmt: skip
    hop = merge(flat, {"move": (0, -0.66, -0.3), "spine": (4, 0, 0), "head": (-10, 12, 0), "arm_L": (-18, 0, 56), "arm_R": (-22, 0, -40),
                       "leg_L": (-16, 8, 12), "leg_R": (-30, -10, -8), "jaw": 30})  # fmt: skip
    clip("dead", 28, [(0, standing()), (0.14, reel), (0.36, sag), (0.58, slam), (0.7, hop), (0.82, flat), (0.9, merge(flat, {"head": (2, 20, 0)})),
                      (1, flat)])  # fmt: skip


def add_illness(motions):
    """Not for the squeamish."""
    clip = motions.clip
    belly = {"arm_L": (-34, 0, 6), "fore_L": (-84, 0, -40), "arm_R": (-34, 0, -6), "fore_R": (-84, 0, 40)}
    queasy = standing(belly, {"spine": (13, 0, 0), "head": (10, 0, 6), "lids": 26, "move": (0.015, -0.03, -0.02)})
    gulp = standing(belly, {"spine": (-9, 0, 0), "head": (-14, 0, 0), "goggle": 0.022, "lids": -16, "move": (0, -0.01, 0.01)})
    # From 25% to 80% of the clip it all comes out. Hands on the knees.
    bent = {"left": {"out": 0.15, "ahead": 0.04, "knee": 14}, "right": {"out": 0.15, "ahead": -0.02, "knee": 14}}

    def retch(low, back, neck, jaw, goggle):
        pose = standing({"move": (0, -low, -0.16), "hips": (18, 0, 0), "spine": (back, 0, 0), "head": (neck, 0, 0), "jaw": jaw, "goggle": goggle,
                         "lids": -18 if goggle > 0.02 else 20, "arm_L": (-50, 0, 12), "arm_R": (-50, 0, -12), "fore_L": (-20, 0, 0),
                         "fore_R": (-20, 0, 0)}, **bent)  # fmt: skip
        for side, x in (("L", 1), ("R", -1)):
            pose = grasp(pose, side, (x * 0.03, 0.02, 0.1), f"shin_{side}")
        return pose

    heave, again = retch(0.17, 48, -26, 46, 0.03), retch(0.13, 36, -10, 26, 0.012)
    clip("vomit", 75, [(0, queasy), (0.1, merge(queasy, {"head": (16, 0, -6)})), (0.18, gulp), (0.27, heave), (0.42, again), (0.5, heave),
                       (0.62, again), (0.68, heave), (0.8, again), (0.92, merge(queasy, {"head": (20, 0, 0), "jaw": 14})), (1, standing())])  # fmt: skip
    # From 22% to 85%, in bursts: `BURSTS` in the game's gore.ts.
    tight = {"left": {"ahead": 0.02, "out": 0.075, "yaw": -8, "knee": -10}, "right": {"ahead": -0.02, "out": 0.075, "yaw": -8, "knee": -10}}
    clutch = standing({
        "move": (0, -0.07, -0.03), "hips": (10, 0, 0), "spine": (18, 0, 0), "head": (-10, 0, 0), "jaw": 12, "goggle": 0.02, "lids": -16,
        "arm_L": (12, 0, 8), "arm_R": (12, 0, -8), "fore_L": (-50, 0, -30), "fore_R": (-50, 0, 30),
    }, **tight)  # fmt: skip
    wide = {"left": {"ahead": 0.08, "out": 0.17, "yaw": 24, "knee": 28}, "right": {"ahead": 0.04, "out": 0.17, "yaw": 24, "knee": 28}}

    def squatting(low, back, neck, **looks):
        pose = standing({"move": (0, -low, -0.2), "hips": (20, 0, 0), "spine": (back, 0, 0), "head": (*neck,), "arm_L": (-56, 0, 6),
                         "arm_R": (-56, 0, -6), "fore_L": (-50, 0, -20), "fore_R": (-50, 0, 20), **looks}, **wide)  # fmt: skip
        for side, x in (("L", 1), ("R", -1)):
            pose = grasp(pose, side, (-x * 0.02, 0.03, 0.09), f"shin_{side}")
        return pose

    down = squatting(0.4, 26, (-30, 0, 0), jaw=8, lids=55)
    push = squatting(0.35, 32, (-38, 0, 6), jaw=36, goggle=0.03, lids=-18)
    other = squatting(0.35, 32, (-38, 0, -8), jaw=36, goggle=0.03, lids=-18)
    bliss = squatting(0.41, 18, (-34, 0, 0), jaw=18, lids=58)
    clip("squat", 90, [(0, clutch), (0.05, merge(clutch, {"head": (-8, 16, 0)})), (0.1, merge(clutch, {"head": (-8, -18, 0)})), (0.18, down),
                       (0.25, push), (0.35, down), (0.42, other), (0.52, down), (0.6, push), (0.7, down), (0.76, push), (0.84, bliss), (0.95, bliss),
                       (1, standing())])  # fmt: skip

    def coughing(low, back, neck, **looks):
        pose = standing({"move": (0, -low, -0.4 * low), "spine": (back, 0, 3), "head": (neck, 0, 0), "arm_R": (-40, 20, 10), "fore_R": (-120, 0, 0),
                         "arm_L": (-24, 0, 10), "fore_L": (-70, 0, -40), **looks})  # fmt: skip
        return grasp(grasp(pose, "R", (-0.01, 0.045, 0.21), "head"), "L", (0.02, 0.06, 0.2), "spine")

    draw = coughing(0.01, -6, -12, jaw=14, lids=10)
    bark = coughing(0.07, 32, 22, jaw=34, goggle=0.02, lids=40)
    half = coughing(0.04, 18, 8, jaw=12, lids=30)
    clip("cough", 48, [(0, standing()), (0.12, draw), (0.2, bark), (0.29, half), (0.36, bark), (0.45, draw), (0.54, bark),
                       (0.63, half), (0.7, bark), (0.82, half), (1, standing())])  # fmt: skip


def add_violence(motions):
    """Knives, teeth, and what they are for."""
    clip = motions.clip
    mad = {"jaw": 22, "goggle": 0.014, "lids": -12}

    def clawing(t, pose):
        lurch = wave(t, 0.1)
        return merge(pose, mad, {
            "arm_L": (-82 - 9 * lurch, 0, -4), "arm_R": (-88 + 9 * lurch, 0, 4), "fore_L": (-18 + 8 * lurch, 0, 0), "fore_R": (-22 - 8 * lurch, 0, 0),
            "hand_L": (-26 - 12 * lurch, 0, 0), "hand_R": (-6, 0, 0),
            "spine": (18, pose["spine"][1], 8 * lurch), "head": (-16, 8 * wave(t, 0.3), 14 - 8 * lurch), "jaw": 22 + 8 * wave(t, 0, 2),
        })  # fmt: skip

    clip("stalk", 18, going(RUN, 18, clawing, stride=2.4, sway=0.035, tilt=7), loop=True)
    lunge = {"left": {"ahead": 0.34, "yaw": 4}, "right": {"ahead": -0.26, "pitch": 30, "yaw": 20}}
    ready = standing(mad, {"spine": (10, -10, 0), "arm_R": (-30, 0, -14), "fore_R": (-60, 0, 0), "arm_L": (-44, 0, 8), "fore_L": (-50, 0, 0),
                           "move": (0, -0.05, 0)})  # fmt: skip
    clip("stab", 30, [
        (0, ready),
        (0.22, standing(mad, {"move": (-0.02, -0.03, -0.05), "hips": (0, -14, 0), "spine": (-12, -26, 6), "head": (4, 26, 0), "arm_R": (-164, 0, -14),
                              "fore_R": (-58, 0, 0), "arm_L": (-70, 0, 6), "fore_L": (-30, 0, 0)})),
        (0.4, standing(mad, {"move": (0, -0.15, 0.12), "hips": (10, 14, 0), "spine": (26, 26, -4), "head": (-20, -24, 0), "arm_R": (-62, 0, 16),
                             "fore_R": (-8, 0, 0), "hand_R": (30, 0, 0), "arm_L": (16, 0, 26), "fore_L": (-40, 0, 0), "jaw": 40}, **lunge)),
        (0.6, standing(mad, {"move": (0, -0.14, 0.1), "hips": (10, 12, 0), "spine": (24, 20, -4), "head": (-18, -20, 0), "arm_R": (-52, 0, 14),
                             "fore_R": (-16, 0, 0), "hand_R": (20, 0, 0), "arm_L": (10, 0, 22), "fore_L": (-44, 0, 0), "jaw": 34}, **lunge)),
        (1, ready),
    ])  # fmt: skip

    def feeding(back, neck, away, jaw):
        """Tears at something in both hands, which are `away` from the mouth."""
        pose = kneeling(mad, {"spine": (back[0], back[1], 0), "head": neck, "jaw": jaw, "arm_L": (-60, 0, -4), "arm_R": (-60, 0, 4),
                              "fore_L": (-100, 0, 0), "fore_R": (-100, 0, 0)})  # fmt: skip
        for side, x in (("R", -0.02), ("L", 0.05)):
            pose = grasp(pose, side, (x, 0.03 - away, 0.17 + 0.4 * away), "head")
        return pose

    tug = feeding((46, 12), (22, -10, 0), 0, 40)
    bite = {**tug, "jaw": 4}
    rip, gnaw = feeding((24, -12), (-16, -14, 10), 0.13, 26), feeding((38, -6), (8, 12, -6), 0, 4)
    chew = {**gnaw, "jaw": 18}
    clip("eat", 26, [(0, tug), (0.14, bite), (0.36, rip), (0.55, gnaw), (0.66, chew), (0.76, gnaw), (0.87, chew)], loop=True)
