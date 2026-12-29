"""Skeletons and poses for people; see `animate` in modeling.py for what the angles mean."""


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
