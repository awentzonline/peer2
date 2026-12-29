"""Clips that any human from `human.py` can play.

A pose maps joints to (pitch, yaw, roll) in degrees, as in `animate` in modeling.py: for what hangs
(arms, legs), a negative pitch swings forward and a positive roll to the character's left; for what
stands (spine, head), a positive pitch leans forward. Three entries are special: `move` shifts the
whole body by (left, up, forward) metres, `goggle` pushes the eyes out by metres, and `jaw`, `lids`
may be a single number: degrees of opening the mouth, and of closing the eyes.

`spine` and `head` are what the whole back and the whole neck do; the joints in between get a share.
"""

import math

import bpy
from human import HEIGHT, JOINTS
from modeling import export, reset


def merge(*poses):
    result = {}
    for pose in poses:
        result.update(pose)
    return result


def share(pose):
    """Bends the back and the neck in two places each, and fills in single numbers."""
    result = dict(pose)
    for whole, part, near in (("spine", "chest", 0.45), ("head", "neck", 0.55)):
        if whole in pose and part not in pose:
            first, second = (whole, part) if whole == "spine" else (part, whole)
            result[first] = tuple(a * near for a in pose[whole])
            result[second] = tuple(a * (1 - near) for a in pose[whole])
    for name in ("jaw", "lids"):
        if isinstance(result.get(name), (int, float)):
            result[name] = (result[name], 0, 0)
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
    "arm_L": (-4, 0, 7), "arm_R": (-4, 0, -7), "fore_L": (-14, 0, 0), "fore_R": (-14, 0, 0),
    "leg_L": (0, 0, 3), "leg_R": (0, 0, -3),
}  # fmt: skip
BREATHE = merge(REST, {"spine": (4, 0, 0), "head": (-2, 6, 0)})
KNEEL = merge(REST, {
    "move": (0, -0.42, 0), "spine": (46, 0, 0), "head": (4, 0, 0),
    "leg_L": (-86, 0, 6), "leg_R": (-10, 0, -6), "shin_L": (88, 0, 0), "shin_R": (96, 0, 0), "foot_R": (50, 0, 0),
    "arm_L": (-70, 0, 0), "arm_R": (-70, 0, 0), "fore_L": (-20, 0, 0), "fore_R": (-20, 0, 0),
})  # fmt: skip


def step(swing, bend, lean=0, bob=0.0):
    """Legs in the middle of a stride; `swing` is positive when the left leg is in front."""
    front, behind = -abs(swing) * 0.35, abs(swing) * 0.75
    return {
        "move": (0, bob, 0),
        "spine": (lean, -swing * 0.3, 0),
        "leg_L": (-swing, 0, 0),
        "leg_R": (swing, 0, 0),
        "shin_L": (bend if swing < 0 else 4, 0, 0),
        "shin_R": (bend if swing > 0 else 4, 0, 0),
        "foot_L": (front if swing > 0 else behind, 0, 0),
        "foot_R": (front if swing < 0 else behind, 0, 0),
    }


def stride(swing, bend, lean, arms, elbow):
    """The four keys of a gait."""
    front = {"arm_L": (arms, 0, 6), "arm_R": (-arms, 0, -6), "fore_L": (elbow, 0, 0), "fore_R": (elbow, 0, 0)}
    back = {"arm_L": (-arms, 0, 6), "arm_R": (arms, 0, -6), "fore_L": (elbow, 0, 0), "fore_R": (elbow, 0, 0)}
    return [
        (0, merge(REST, step(swing, bend, lean), front)),
        (0.25, merge(REST, step(0.1, bend, lean, 0.04), {"shin_R": (bend, 0, 0)})),
        (0.5, merge(REST, step(-swing, bend, lean), back)),
        (0.75, merge(REST, step(-0.1, bend, lean, 0.04), {"shin_L": (bend, 0, 0)})),
    ]


WALK = stride(26, 34, 4, 22, -16)
RUN = stride(44, 72, 16, 44, -80)


def with_all(keys, *poses):
    return [(time, merge(pose, *poses)) for time, pose in keys]


# ---- Clips ----


def add_common(motions):
    """Everyday life and its end, none of which needs anything in the hands."""
    clip = motions.clip
    shut = {"lids": 62}
    clip("idle", 110, [(0, REST), (0.3, BREATHE), (0.34, merge(BREATHE, shut)), (0.38, BREATHE),
                       (0.7, merge(REST, {"head": (0, -9, 0)}))], loop=True)  # fmt: skip
    clip("walk", 28, WALK, loop=True)
    clip("run", 18, RUN, loop=True)
    droop = {"spine": (28, 0, 0), "head": (16, 0, 8), "arm_L": (-30, 0, -8), "fore_L": (-70, 0, 0), "jaw": 12, "lids": 28}
    clip("weary", 40, with_all(stride(16, 20, 20, 8, -10), droop), loop=True)
    up = {"arm_L": (-150, 0, 26), "arm_R": (-120, 0, -26), "fore_L": (-30, 0, 0), "fore_R": (-60, 0, 0)}
    down = {"arm_L": (-120, 0, 26), "arm_R": (-150, 0, -26), "fore_L": (-60, 0, 0), "fore_R": (-30, 0, 0)}
    terror = {"head": (-14, 0, 0), "jaw": 34, "goggle": 0.014, "lids": -14}
    clip("panic", 16, [(t, merge(pose, up if t < 0.5 else down, terror)) for t, pose in RUN], loop=True)

    # Close to the ground.
    sit = merge(REST, {
        "move": (0, -0.68, 0), "spine": (14, 0, 0), "head": (6, 0, 0),
        "leg_L": (-84, 0, 16), "leg_R": (-84, 0, -16), "shin_L": (72, 0, 0), "shin_R": (72, 0, 0),
        "arm_L": (-44, 0, 4), "arm_R": (-44, 0, -4), "fore_L": (-34, 0, 0), "fore_R": (-34, 0, 0),
    })  # fmt: skip
    clip("sit", 90, [(0, sit), (0.5, merge(sit, {"spine": (18, 0, 0), "head": (2, 12, 0)}))], loop=True)
    mouth = merge(KNEEL, {"arm_L": (-80, 0, -6), "arm_R": (-80, 0, 6), "fore_L": (-100, 0, 0), "fore_R": (-100, 0, 0),
                          "head": (16, 0, 0), "jaw": 16})  # fmt: skip
    clip("drink", 40, [(0, KNEEL), (0.5, mouth), (0.6, merge(mouth, {"jaw": 5})), (0.7, mouth)], loop=True)
    busy = merge(KNEEL, {"arm_R": (-52, 0, 10), "arm_L": (-78, 0, -10), "spine": (50, 8, 0)})
    clip("work", 24, [(0, KNEEL), (0.5, busy)], loop=True)

    flail = merge(REST, {"move": (0, 0.03, 0), "spine": (-14, 0, 6), "head": (-22, 0, 0), "arm_L": (-165, 0, 34),
                         "arm_R": (-95, 0, -50), "leg_L": (-30, 0, 6), "leg_R": (20, 0, -6), "shin_R": (40, 0, 0),
                         "jaw": 36, "goggle": 0.014})  # fmt: skip
    other = merge(flail, {"move": (0, -0.08, 0), "spine": (-8, 0, -6), "arm_L": (-95, 0, 50), "arm_R": (-165, 0, -34),
                          "leg_L": (20, 0, 6), "leg_R": (-30, 0, -6), "jaw": 14})  # fmt: skip
    clip("swept", 24, [(0, flail), (0.5, other)], loop=True)

    reel = merge(REST, {"spine": (-24, 20, 0), "head": (-20, 0, 0), "arm_L": (-40, 0, 50), "arm_R": (-30, 0, -50),
                        "jaw": 32, "goggle": 0.02})  # fmt: skip
    flat = {
        "move": (0, -0.7, 0), "hips": (-86, 0, 0), "spine": (-2, 0, 0), "head": (0, 24, 0),
        "arm_L": (0, 0, 52), "arm_R": (-10, 0, -34), "fore_L": (-26, 0, 0), "leg_L": (-4, 0, 12),
        "leg_R": (-16, 0, -8), "shin_R": (30, 0, 0), "foot_L": (30, 0, 0), "foot_R": (30, 0, 0),
        "jaw": 24, "lids": 20, "goggle": 0.012,
    }  # fmt: skip
    clip("dead", 26, [(0, REST), (0.25, reel), (0.75, merge(flat, {"hips": (-90, 0, 0)})), (1, flat)])


def add_illness(motions):
    """Not for the squeamish."""
    clip = motions.clip
    queasy = merge(REST, {"spine": (12, 0, 0), "head": (10, 0, 0), "arm_L": (-38, 0, -10), "fore_L": (-88, 0, 0),
                          "arm_R": (-38, 0, 10), "fore_R": (-88, 0, 0), "lids": 26})  # fmt: skip
    gulp = merge(queasy, {"spine": (-10, 0, 0), "head": (-14, 0, 0), "goggle": 0.022, "lids": -16, "move": (0, 0.01, 0)})
    # From 25% to 80% of the clip it all comes out.
    heave = {
        "move": (0, -0.12, -0.12), "spine": (58, 0, 0), "head": (-22, 0, 0), "jaw": 46, "goggle": 0.03, "lids": -18,
        "arm_L": (-62, 0, 6), "arm_R": (-62, 0, -6), "fore_L": (-18, 0, 0), "fore_R": (-18, 0, 0),
        "leg_L": (-30, 0, 8), "leg_R": (-30, 0, -8), "shin_L": (34, 0, 0), "shin_R": (34, 0, 0),
        "foot_L": (-4, 0, 0), "foot_R": (-4, 0, 0),
    }  # fmt: skip
    again = merge(heave, {"spine": (46, 0, 0), "head": (-10, 0, 0), "jaw": 28, "goggle": 0.012})
    clip("vomit", 75, [(0, queasy), (0.18, gulp), (0.27, heave), (0.42, again), (0.5, heave), (0.62, again), (0.68, heave),
                       (0.8, again), (0.92, merge(queasy, {"head": (20, 0, 0), "jaw": 14})), (1, REST)])  # fmt: skip
    # From 22% to 85%, in bursts: `BURSTS` in the game's gore.ts.
    clutch = merge(REST, {
        "move": (0, -0.03, 0), "spine": (24, 0, 0), "head": (-8, 0, 0), "jaw": 12, "goggle": 0.02, "lids": -16,
        "arm_L": (-14, 0, -10), "arm_R": (-14, 0, 10), "fore_L": (-84, 0, -30), "fore_R": (-84, 0, 30),
        "leg_L": (-14, 0, -5), "leg_R": (-14, 0, 5), "shin_L": (26, 0, 0), "shin_R": (26, 0, 0),
        "foot_L": (-10, 0, 0), "foot_R": (-10, 0, 0),
    })  # fmt: skip
    down = merge(REST, {
        "move": (0, -0.36, -0.2), "spine": (44, 0, 0), "head": (-30, 0, 0), "jaw": 8, "lids": 55,
        "arm_L": (-56, 0, 4), "arm_R": (-56, 0, -4), "fore_L": (-30, 0, -14), "fore_R": (-30, 0, 14),
        "leg_L": (-88, 0, 14), "leg_R": (-88, 0, -14), "shin_L": (110, 0, 0), "shin_R": (110, 0, 0),
        "foot_L": (-22, 0, 0), "foot_R": (-22, 0, 0),
    })  # fmt: skip
    push = merge(down, {"move": (0, -0.3, -0.2), "head": (-38, 0, 6), "jaw": 36, "goggle": 0.03, "lids": -18})
    bliss = merge(down, {"spine": (36, 0, 0), "head": (-34, 0, 0), "jaw": 18, "lids": 58})
    clip("squat", 90, [(0, clutch), (0.08, merge(clutch, {"head": (-8, 20, 0)})), (0.18, down), (0.25, push), (0.35, down),
                       (0.42, merge(push, {"head": (-38, 0, -8)})), (0.52, down), (0.6, push), (0.7, down), (0.76, push),
                       (0.84, bliss), (0.95, bliss), (1, REST)])  # fmt: skip
    fist = {"arm_R": (-20, 45, 16), "fore_R": (-126, 0, 0)}
    draw = merge(REST, fist, {"spine": (-6, 0, 0), "head": (-12, 0, 0), "jaw": 14, "lids": 10})
    bark = merge(REST, fist, {"spine": (34, 0, 4), "head": (24, 0, 0), "jaw": 34, "goggle": 0.02, "lids": 40,
                              "move": (0, -0.03, 0), "leg_L": (-12, 0, 4), "leg_R": (-12, 0, -4),
                              "shin_L": (14, 0, 0), "shin_R": (14, 0, 0)})  # fmt: skip
    half = merge(bark, {"spine": (20, 0, -4), "head": (8, 0, 0), "jaw": 12})
    clip("cough", 48, [(0, REST), (0.12, draw), (0.2, bark), (0.29, half), (0.36, bark), (0.45, draw), (0.54, bark),
                       (0.63, half), (0.7, bark), (0.82, half), (1, REST)])  # fmt: skip


def add_violence(motions):
    """Knives, teeth, and what they are for."""
    clip = motions.clip
    mad = {"jaw": 22, "goggle": 0.014, "lids": -12}
    reach = {"arm_L": (-84, 0, -6), "arm_R": (-96, 0, 6), "fore_L": (-16, 0, 0), "fore_R": (-22, 0, 0), "head": (-10, 0, 12)}
    clip("stalk", 18, with_all(RUN, mad, reach), loop=True)
    clip("stab", 30, [
        (0, merge(REST, mad)),
        (0.22, merge(REST, mad, {"spine": (-10, -30, 0), "arm_R": (-160, 0, -10), "fore_R": (-50, 0, 0)})),
        (0.4, merge(REST, mad, {"spine": (34, 24, 0), "arm_R": (-60, 0, 14), "fore_R": (-6, 0, 0), "jaw": 40,
                                "leg_L": (-30, 0, 4), "leg_R": (22, 0, -4)})),
        (0.6, merge(REST, mad, {"spine": (30, 20, 0), "arm_R": (-50, 0, 14), "fore_R": (-10, 0, 0)})),
        (1, merge(REST, mad)),
    ])  # fmt: skip
    chew = merge(KNEEL, mad, {"arm_L": (-80, 0, -6), "arm_R": (-80, 0, 6), "fore_L": (-100, 0, 0), "fore_R": (-100, 0, 0)})
    tug = merge(chew, {"spine": (62, 14, 0), "head": (24, -10, 0), "arm_R": (-60, 0, 0), "fore_R": (-90, 0, 0), "jaw": 40})
    gnaw = merge(chew, {"spine": (50, -10, 0), "head": (6, 14, 0), "jaw": 4})
    rip = merge(gnaw, {"spine": (34, -14, 0), "head": (-14, -12, 0), "jaw": 30})
    clip("eat", 22, [(0, tug), (0.2, merge(tug, {"jaw": 4})), (0.45, rip), (0.6, gnaw), (0.75, rip), (0.88, gnaw)], loop=True)
