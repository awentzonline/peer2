"""Where a pose puts the joints of a human, and the other way round: poses that put feet on the ground
and hands on things. Works on the poses of `motions.py`, for somebody of average size.

Places are (left, up, forward) in metres, from the spot between the feet.
"""

import math

import numpy as np
from human import JOINTS

SIDES = {"L": 1, "R": -1}


def _place(name):
    x, y, z = JOINTS[name][1]
    return np.array([x, z, -y])


REST = {name: _place(name) for name in JOINTS}
THIGH = float(np.linalg.norm(REST["shin_L"] - REST["leg_L"]))
SHIN = float(np.linalg.norm(REST["foot_L"] - REST["shin_L"]))
# The ankle is a bit behind the knee.
SLANT = math.atan2(REST["shin_L"][2] - REST["foot_L"][2], REST["shin_L"][1] - REST["foot_L"][1])
ANKLE = float(REST["foot_L"][1])
HEEL, BALL = -0.065, 0.125
"""Ahead of the ankle: what the foot rolls over."""
PALM = np.array([0, -0.075, 0])


def turned(angles):
    """The matrix for (pitch, yaw, roll) in degrees, in the order that Blender applies them."""
    a, b, c = (math.radians(angle) for angle in angles)
    x = np.array([[1, 0, 0], [0, math.cos(a), -math.sin(a)], [0, math.sin(a), math.cos(a)]])
    y = np.array([[math.cos(b), 0, math.sin(b)], [0, 1, 0], [-math.sin(b), 0, math.cos(b)]])
    z = np.array([[math.cos(c), -math.sin(c), 0], [math.sin(c), math.cos(c), 0], [0, 0, 1]])
    return z @ y @ x


def angles_of(matrix):
    pitch = math.atan2(matrix[2, 1], matrix[2, 2])
    yaw = -math.asin(max(-1, min(1, matrix[2, 0])))
    return tuple(math.degrees(a) for a in (pitch, yaw, math.atan2(matrix[1, 0], matrix[0, 0])))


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


def joint(pose, name):
    """Where a joint is, and how what hangs on it is turned."""
    pose, chain = share(pose), []
    while name:
        chain.append(name)
        name = JOINTS[name][0]
    at, turn, before = np.array(pose.get("move", (0, 0, 0)), float), np.eye(3), np.zeros(3)
    for name in reversed(chain):
        at = at + turn @ (REST[name] - before)
        turn, before = turn @ turned(pose.get(name, (0, 0, 0))), REST[name]
    return at, turn


def rolling(ahead, pitch, up=0.0):
    """The height and place of an ankle whose foot is tilted on the ground: up on the toes with a
    positive pitch, on the heel with a negative one. Flat, the ankle would be at `ahead`."""
    pivot = BALL if pitch > 0 else HEEL
    a = math.radians(pitch)
    return ahead + pivot - pivot * math.cos(a) + ANKLE * math.sin(a), up + pivot * math.sin(a) + ANKLE * math.cos(a)


def step_on(pose, side, ahead=0.0, out=0.1, up=0.0, pitch=0.0, yaw=8.0, knee=6.0, ankle=None):
    """Bends a leg so that its foot stands there. `yaw` and `knee` turn the toes and the knee
    outwards. `ankle` gives (ahead, up) of that joint directly. Returns the pose, and by how many
    metres the leg is too short."""
    sign = SIDES[side]
    ahead, height = ankle or rolling(ahead, pitch, up)
    goal = np.array([sign * out, height, ahead])
    hip, _ = joint(pose, f"leg_{side}")
    _, hips = joint(pose, "hips")
    x, y, z = hips.T @ (goal - hip)
    turn = math.radians(knee) * sign
    long = math.sqrt(x * x + y * y + z * z)
    most = (THIGH + SHIN) * 0.999
    missing = max(0.0, long - most)
    if missing:
        x, y, z, long = (v * most / long for v in (x, y, z, long))
    # In the plane of the knee: how far ahead and how far down.
    a = z / math.cos(turn)
    b = math.sqrt(max(1e-9, x * x + y * y - (a * math.sin(turn)) ** 2))
    roll = math.atan2(y, x) - math.atan2(-b, a * math.sin(turn))
    back = math.atan2(-a, b)
    bend = lambda p, q: math.acos(max(-1, min(1, (p * p + long * long - q * q) / (2 * p * long))))  # noqa: E731
    thigh = back - bend(THIGH, SHIN)
    shin = back + bend(SHIN, THIGH) - SLANT - thigh
    leg = tuple(math.degrees(v) for v in (thigh, turn, math.atan2(math.sin(roll), math.cos(roll))))
    pose = {**pose, f"leg_{side}": leg, f"shin_{side}": (math.degrees(shin), 0, 0)}
    _, above = joint(pose, f"shin_{side}")
    pose[f"foot_{side}"] = angles_of(above.T @ turned((pitch, yaw * sign, 0)))
    return pose, missing


def stand(pose, left=None, right=None):
    """Both feet on the ground. `left` and `right` are arguments for `step_on`."""
    for side, how in (("L", left), ("R", right)):
        pose, missing = step_on(pose, side, **(how or {}))
        assert missing < 0.03, f"{side} is {missing:.2f} m off the ground"
    return pose


def face(pose, side, pitch, yaw=0.0, roll=0.0):
    """Turns a hand so that something in it points up by `pitch`, whatever the arm does."""
    _, arm = joint(pose, f"fore_{side}")
    return {**pose, f"hand_{side}": angles_of(arm.T @ turned((-pitch, yaw, roll)))}


def support(pose, side, bone, along):
    """Turns a hand so that it holds from below what the other hand, `bone`, has in its grip: the palm
    up, the fingers across it and a bit forward by `along`."""
    _, arm = joint(pose, f"fore_{side}")
    _, other = joint(pose, bone)
    fingers = np.array([-SIDES[side], 0, along]) / math.hypot(1, along)
    x = np.array([0, -SIDES[side], 0])
    return {**pose, f"hand_{side}": angles_of(arm.T @ other @ np.column_stack([x, -fingers, np.cross(x, -fingers)]))}


def grasp(pose, side, goal, bone=None, loose=0.012):
    """Moves an arm so that its palm is at `goal`, as close to how it was as possible. With `bone`,
    the goal is in the frame of that one, such as something in the other hand."""
    goal = np.array(goal, float)
    if bone:
        at, turn = joint(pose, bone)
        goal = at + turn @ goal
    arm, fore = f"arm_{side}", f"fore_{side}"
    wish = np.array([*pose.get(arm, (0, 0, 0)), *pose.get(fore, (0, 0, 0))], float)
    palm_at = turned(pose.get(f"hand_{side}", (0, 0, 0))) @ PALM
    shoulder, trunk = joint(pose, "chest")
    shoulder = shoulder + trunk @ (REST[arm] - REST["chest"])

    def miss(angles):
        upper = trunk @ turned(angles[:3])
        lower = upper @ turned(angles[3:])
        palm = shoulder + upper @ (REST[fore] - REST[arm]) + lower @ (REST[f"hand_{side}"] - REST[fore] + palm_at)
        # Elbows only bend one way.
        over = max(0.0, angles[3] + 4) * 0.05
        return np.array([*((palm - goal) * 10), *((angles - wish) / 90 * loose * 10), over])

    angles = wish.copy()
    for _ in range(30):
        now = miss(angles)
        slope = np.array([(miss(angles + step) - now) / 0.01 for step in np.eye(6) * 0.01]).T
        angles = angles - np.clip(np.linalg.lstsq(slope, now, rcond=None)[0], -25, 25)
    return {**pose, arm: tuple(angles[:3]), fore: tuple(angles[3:])}


# ---- Gaits ----


def between(t, keys):
    """A smooth curve through a list of (time, value)."""
    for (a, p), (b, q) in zip(keys, keys[1:]):
        if t <= b:
            f = (t - a) / (b - a)
            return p + (q - p) * f * f * (3 - 2 * f)
    return keys[-1][1]


def footfall(u, *, stride, stance, ahead, strike, push, lift, kick):
    """The path of a foot. Returns (ahead, up) of its ankle and its pitch, at a time from 0, when it
    touches the ground, to 1. The ground passes by `stride` in that time."""
    travel = stride * stance

    def on_ground(f):
        pitch = between(f, [(0, strike), (0.2, 0), (0.55, 0), (1, push)])
        return (*rolling(travel * (ahead - f), pitch), pitch)

    if u < stance:
        return on_ground(u / stance)
    v = (u - stance) / (1 - stance)
    (x0, y0, p0), (x1, y1, p1) = on_ground(1), on_ground(0)
    # Leaves and arrives with the speed of the ground.
    speed = -stride * (1 - stance)
    x = (2 * v**3 - 3 * v**2 + 1) * x0 + (v**3 - 2 * v**2 + v) * speed * 0.7 + (3 * v**2 - 2 * v**3) * x1 + (v**3 - v**2) * speed * 0.7
    rise = lift * math.sin(math.pi * v**0.75) ** 1.3
    y = y0 + (y1 - y0) * v * v * (3 - 2 * v) + rise
    return x, y, between(v, [(0, p0), (0.22, p0 + kick), (0.72, p1 * 0.3), (0.9, p1), (1, p1)])


def gait(samples, *, stride, stance, ahead=0.5, strike=-20, push=42, lift=0.05, kick=12, out=0.07, toes=7,
         low=0.03, drop=0.03, bounce=0.02, sway=0.02, turn=7, tilt=4, lean=4, twist=7, arms=24, elbow=14, flex=16,
         spread=7, nod=1.5, swing=0.0, upper=None):  # fmt: skip
    """Keys for a clip of one stride with both legs. The left foot touches the ground at 0.

    The body is lowest at `low` and again half a stride later, by `drop` and `bounce`. The hips turn
    and tilt with the legs, the chest turns against them by `twist`, and the head keeps looking ahead.
    `upper(t, pose)` may change everything above the hips. Returns the keys, and by how much a leg
    was too short at worst.
    """
    keys, worst = [], 0.0
    for i in range(samples):
        t = i / samples
        wave = lambda shift=0.0, times=1: math.cos(2 * math.pi * times * (t - shift))  # noqa: E731
        middle = stance / 2
        left = wave(0.02)
        pose = {
            "move": (sway * wave(middle), -drop - bounce * wave(low, 2), swing * wave(low + 0.12, 2)),
            "hips": (lean * 0.35, -turn * wave(), tilt * wave(middle)),
            "spine": (lean * 0.65 + nod * wave(low - 0.04, 2), (turn + twist) * wave(0.03), -tilt * 1.25 * wave(middle)),
            "head": (-lean * 0.7 - nod * wave(low + 0.05, 2), -twist * wave(0.03), tilt * 0.3 * wave(middle)),
        }
        for side, sign, back in (("L", 1, left), ("R", -1, -left)):
            # The hand comes after the elbow, which comes after the shoulder.
            late = sign * wave(0.09)
            pose[f"arm_{side}"] = (arms * back - arms * 0.12, 0, sign * (spread + 0.12 * arms * back))
            pose[f"fore_{side}"] = (-elbow - flex * (1 - late) / 2, 0, -sign * 0.25 * flex * (1 - late) / 2)
            pose[f"hand_{side}"] = (-10 * sign * wave(0.2), 0, 0)
        if upper:
            pose = upper(t, pose)
        for side, shift in (("L", 0), ("R", 0.5)):
            x, y, pitch = footfall((t + shift) % 1, stride=stride, stance=stance, ahead=ahead, strike=strike, push=push,
                                   lift=lift, kick=kick)  # fmt: skip
            pose, missing = step_on(pose, side, out=out, pitch=pitch, yaw=toes, knee=toes * 0.6, ankle=(x, y))
            if (t + shift) % 1 < stance:
                worst = max(worst, missing)
        keys.append((t, pose))
    return keys, worst
