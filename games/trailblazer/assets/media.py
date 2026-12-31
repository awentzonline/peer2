"""Paints the textures and synthesizes the sounds. Runs in Blender only for its numpy."""
import numpy as np
from media_tools import filtered, hiss, loop, noise, rng, save_image, save_sound, seconds, tone, voice

# ---- Textures: the ground is multiplied with the colours that the game gives the land ----


def ground(size=1024):
    n = noise(size, 5) * 0.2 + noise(size, 20) * 0.25 + noise(size, 80) * 0.3 + noise(size, 250) * 0.25
    pebbles = np.clip(noise(size, 170) - 0.88, 0, 1) * 2.5
    own = np.random.default_rng(1843)
    fine = noise(size, 330, own) * 0.4 + noise(size, 500, own) * 0.6 - 0.5
    clods = np.clip(noise(size, 60, own) - 0.6, 0, 1) * noise(size, 210, own)
    return np.repeat((0.6 + n * 0.5 + pebbles + fine * 0.3 - clods * 0.35)[..., None], 3, axis=2)


def ripples(size=512, rays=2048):
    """Red: light on the ground below water, as waves bend it: many rays end up in curved lines. Green and
    blue: two smooth patterns. All of it repeats seamlessly, for the shader of the water."""
    own = np.random.default_rng(1852)
    at = np.arange(rays) / rays * 2 * np.pi
    x, y = at[None, :], at[:, None]
    ways = [(i, j) for i in range(-6, 7) for j in range(-6, 7) if 2.4 < np.hypot(i, j) < 6.6]
    dx = dy = 0
    for i, j in ways:
        # No direction is stronger than others, or it would look like cloth.
        phase, high = own.random() * 2 * np.pi, own.normal() / np.hypot(i, j) ** 1.7
        slope = high * np.cos(i * x + j * y + phase)
        dx, dy = dx + i * slope, dy + j * slope
    bend = 0.021 / np.std(dx) * size
    column = np.arange(rays)[None, :] * size / rays + dx * bend
    row = np.arange(rays)[:, None] * size / rays + dy * bend
    light = np.zeros(size * size)
    left, top = np.floor(column), np.floor(row)
    for i in (0, 1):
        for j in (0, 1):
            share = np.abs(1 - i - (column - left)) * np.abs(1 - j - (row - top))
            place = ((top + j) % size) * size + (left + i) % size
            light += np.bincount(place.astype(int).ravel(), share.ravel(), size * size)
    light = light.reshape(size, size) * (size / rays) ** 2
    for axis in (0, 1):  # softer
        light = (np.roll(light, 1, axis) + 2 * light + np.roll(light, -1, axis)) / 4
    light = 1 - np.exp(-0.42 * light)
    rng.random(711)  # as many as there once were here, or all sounds would change
    smooth = [noise(size, 4, own) * 0.6 + noise(size, 9, own) * 0.4 for _ in range(2)]
    return np.dstack([light, *smooth])


def clouds(size=512):
    """How thick they are, for the shader of the sky."""
    own = np.random.default_rng(1846)
    layers = [noise(size, 4 * 2**i, own) * 0.55**i for i in range(6)]
    n = sum(layers) / sum(0.55**i for i in range(6))
    return np.repeat(((n - n.min()) / (n.max() - n.min()))[..., None], 3, axis=2)


save_image("ground.jpg", ground())
save_image("clouds.jpg", clouds())
save_image("ripples.jpg", ripples())

# ---- Sounds ----


def notes(length, melody, decay=2.2):
    """Plucked strings: a list of (start, pitch)."""
    t = seconds(length)
    result = np.zeros(t.size)
    for start, pitch in melody:
        since = np.maximum(t - start, 0)
        for k in range(1, 7):
            result += (t >= start) * np.sin(2 * np.pi * pitch * k * since) * np.exp(-since * decay * k**0.8) / k**1.3
    return result


t = seconds(1.5)
crack = hiss(t, 5200) * np.exp(-t * 32) * 2.4 + tone(110 * np.exp(-t * 12) + 40) * np.exp(-t * 11) * 1.4
save_sound("shot", crack + hiss(t, 700) * np.exp(-t * 3.4) * 0.9)
t = seconds(0.4)
click = lambda at: hiss(t, 5000) * np.exp(-np.maximum(t - at, 0) * 90) * (t >= at)  # noqa: E731
save_sound("reload", click(0.02) + click(0.2) * 1.4, 0.5)
t = seconds(0.25)
save_sound("thump", tone(140 * np.exp(-t * 14) + 45) * np.exp(-t * 16) + hiss(t, 1700) * np.exp(-t * 45) * 1.6)
t = seconds(0.3)
save_sound("bite", hiss(t, 2400) * (np.exp(-t * 40) + 0.8 * np.exp(-np.maximum(t - 0.12, 0) * 45) * (t > 0.12)), 0.7)
for name, base, length in (("hurt", 170, 0.35), ("scream", 340, 0.85)):
    t = seconds(length)
    pitch = base * (1.25 - 0.4 * t / length) + 7 * np.sin(48 * t)
    formants = [(760, 110, 1), (1250, 140, 0.7), (2700, 220, 0.3)]
    save_sound(name, voice(pitch, formants) * np.minimum(t * 40, 1) * (1 - t / length) ** 0.6, 0.7)
t = seconds(2.8)
howl = 330 + 170 * np.clip(t * 2.5, 0, 1) - 130 * np.clip((t - 1.9) / 0.9, 0, 1) + 6 * np.sin(32 * t)
save_sound("howl", (tone(howl) + 0.3 * tone(howl * 2)) * np.minimum(t * 4, 1) * np.clip((2.8 - t) * 1.4, 0, 1), 0.6)
t = seconds(1.3)
growl = voice(58 + 12 * np.sin(9 * t), [(260, 90, 1), (560, 130, 0.8), (1500, 250, 0.3)], 0.9)
save_sound("growl", growl * np.sin(np.pi * t / 1.3) ** 0.5)
t = seconds(1.2)
save_sound("rattle", (hiss(t, 7000) - hiss(t, 2600)) * (0.5 + 0.5 * np.sign(np.sin(2 * np.pi * 34 * t))) * np.sin(np.pi * t / 1.2), 0.5)
t = seconds(1.3)
moo = voice(105 + 26 * np.sin(np.pi * t / 1.3), [(280, 80, 1), (620, 100, 0.5)], 0.15)
save_sound("moo", moo * np.sin(np.pi * t / 1.3) ** 0.7, 0.6)
t = seconds(0.7)
save_sound("splash", hiss(t, 700 + 2600 * np.exp(-t * 6)) * np.minimum(t * 40, 1) * np.exp(-t * 6))
t = seconds(0.35)
save_sound("plant", tone(190 * np.exp(-t * 16) + 60) * np.exp(-t * 18) + hiss(t, 900) * np.exp(-t * 26) * 1.3)
t = seconds(0.4)
save_sound("cut", (hiss(t, 4200) - hiss(t, 1200)) * np.sin(np.pi * t / 0.4) ** 2, 0.5)

# ---- Disgusting ones: cough, retch, squits and burp are recordings, see SOUNDS.md ----

t = seconds(0.55)
slap = hiss(t, 1900 * np.exp(-t * 7) + 250) * np.exp(-t * 13) * 2 + tone(120 * np.exp(-t * 9) + 45) * np.exp(-t * 15)
save_sound("splat", slap + (hiss(t, 3000) - hiss(t, 900)) * np.exp(-np.maximum(t - 0.1, 0) * 11) * (np.sin(2 * np.pi * 26 * t) > 0) * 0.5, 0.8)
t = seconds(0.7)
squeeze = 0.5 + 0.5 * np.sin(2 * np.pi * (9 + 14 * t) * t)
save_sound("squelch", (hiss(t, 500 + 1900 * squeeze) - hiss(t, 220)) * squeeze * np.sin(np.pi * t / 0.7), 0.7)
t = seconds(0.35)
snap = sum(hiss(t, 4200) * np.exp(-np.maximum(t - at, 0) * 75) * (t >= at) for at in (0.0, 0.045, 0.075, 0.15))
save_sound("crunch", snap + tone(np.full(t.size, 210.0)) * np.exp(-t * 40), 0.75)
t = seconds(1.1)
spurts = 0.35 + 0.65 * np.clip(np.sin(2 * np.pi * 4.5 * t), 0, 1)
save_sound("gush", (hiss(t, 2600) - hiss(t, 500)) * spurts * np.exp(-t * 1.8), 0.6)

t = seconds(2.2)
hooves = np.zeros(t.size)
for i in range(44):
    at = (i / 44 * 2.0 + rng.random() * 0.03) % 2.0
    since = np.maximum(t - at, 0)
    hooves += (t >= at) * np.sin(2 * np.pi * (62 + 20 * rng.random()) * since) * np.exp(-since * 26) * (0.5 + rng.random())
save_sound("hooves", loop(hooves + hiss(t, 160) * 1.5), 0.8, fade=False)
t = seconds(3.0)
save_sound("river", loop(hiss(t, 900) - hiss(t, 180) + 0.3 * hiss(t, 3000)), 0.5, fade=False)
t = seconds(4.0)
gust = 0.6 + 0.4 * np.sin(2 * np.pi * t / 3.886)
save_sound("wind", loop(hiss(t, 260 + 220 * gust) * gust), 0.5, fade=False)
t = seconds(2.0)
crackle = hiss(t, 500) * 0.4
for _ in range(45):
    i = rng.integers(0, t.size - 400)
    crackle[i : i + 400] += rng.normal(size=400) * np.exp(-np.arange(400) / 40) * rng.random()
save_sound("fire", loop(crackle), 0.5, fade=False)
t = seconds(2.4)
chirp = np.clip(np.sin(2 * np.pi * 1.25 * t), 0, 1) ** 0.5 * (0.5 + 0.5 * np.sin(2 * np.pi * 42 * t))
save_sound("crickets", loop(tone(np.full(t.size, 4300.0)) * chirp), 0.25, fade=False)

G, A, B, C, D, E, FS, G2 = 196.0, 220.0, 246.9, 261.6, 293.7, 329.6, 370.0, 392.0
save_sound("departure", notes(3.2, [(0, G), (0.2, B), (0.4, D), (0.6, G2), (1.0, E), (1.2, D), (1.4, B), (1.7, G), (1.7, D), (1.7, G2)]), 0.6)
save_sound("arrival", notes(4.6, [(0, D), (0.2, G2), (0.4, B * 2), (0.8, A * 2), (1.0, G2), (1.2, E), (1.4, D), (1.8, G2), (2.0, FS), (2.2, G2), (2.2, B), (2.6, G), (2.6, D), (2.6, G2)], 1.6), 0.7)
save_sound("dirge", notes(3.4, [(0, E), (0.5, D), (1.0, B), (1.6, A), (1.6, E / 2)], 1.5), 0.6)
save_sound("chime", notes(0.9, [(0, G2), (0.1, B * 2)], 4), 0.5)
save_sound("warning", notes(1.4, [(0, E), (0, 311.1), (0.22, 311.1), (0.22, 233.1)], 3), 0.6)
