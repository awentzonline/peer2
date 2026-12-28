"""Paints the textures and synthesizes the sounds."""
import numpy as np
from media_tools import filtered, noise, rng, save_image, save_sound, seconds, tone

# ---- Textures ----


def dirt(size=512):
    n = noise(size, 6) * 0.3 + noise(size, 24) * 0.25 + noise(size, 90) * 0.25 + noise(size, 256) * 0.2
    pebbles = np.clip(noise(size, 200) - 0.86, 0, 1) * 2.2
    return (0.3 + n[..., None] * 0.45) * np.array([1.0, 0.76, 0.53]) + pebbles[..., None]


def sky(width=2048, height=512):
    v = np.linspace(0, 1, height)[:, None, None]
    top, low = np.array([0.28, 0.45, 0.68]), np.array([0.98, 0.78, 0.55])
    image = np.repeat(top * (1 - v**1.4) + low * v**1.4, width, axis=1)
    clouds = np.zeros((height, width))
    for cells, weight in ((5, 0.5), (11, 0.3), (27, 0.2)):
        tile = noise(512, cells)
        clouds += np.tile(np.repeat(tile, 2, axis=1), (1, 2))[:height, :width] * weight
    clouds = np.clip((clouds - 0.5) * 3, 0, 0.8)[..., None] * (1 - v * 0.5)
    return image * (1 - clouds) + clouds * np.array([1.0, 0.9, 0.82])


save_image("dirt.jpg", dirt())
save_image("sky.jpg", sky())

# ---- Sounds ----


def loop(signal, overlap=2500):
    """Blends the end into the beginning."""
    t = np.linspace(0, 1, overlap)
    signal = signal.copy()
    signal[:overlap] = signal[:overlap] * t + signal[-overlap:] * (1 - t)
    return signal[:-overlap]


def ring(t, partials):
    return sum(np.sin(2 * np.pi * f * t + f) * np.exp(-t * d) * g for f, d, g in partials)


def hiss(t, cutoff):
    return filtered(rng.normal(size=t.size), cutoff)


# A V8 at 40 firings per second: uneven bangs through an open pipe. Exactly 1 s, so it repeats.
t = seconds(1.0)
engine = np.zeros(t.size)
for i, strength in enumerate(np.tile([1, 0.7, 0.92, 0.6, 1, 0.8, 0.66, 0.9], 5)):
    since = (t - i / 40) % 1.0
    engine += strength * np.sin(2 * np.pi * 82 * since) * np.exp(-since * 46)
    engine += strength * 0.4 * np.sin(2 * np.pi * 171 * since) * np.exp(-since * 70)
save_sound("engine", np.tanh(engine * 1.8), 0.7, fade=False)

t = seconds(1.6)
save_sound("skid", loop(hiss(t, 1500) - hiss(t, 380) * 0.8), 0.5, fade=False)
t = seconds(2.0)
save_sound("crowd", loop(hiss(t, 900) - hiss(t, 260) + 0.02 * tone(330 + 40 * np.sin(t * 9))), 0.5, fade=False)
crackle = hiss(t, 500) * 0.4
for _ in range(50):
    i = rng.integers(0, t.size - 400)
    crackle[i : i + 400] += rng.normal(size=400) * np.exp(-np.arange(400) / 40) * rng.random()
save_sound("fire", loop(crackle), 0.5, fade=False)

t = seconds(0.9)
metal = [(211, 9, 1), (347, 11, 0.8), (593, 14, 0.7), (977, 19, 0.5), (1613, 26, 0.35)]
save_sound("crash", hiss(t, 3200) * np.exp(-t * 13) * 2.4 + tone(70 * np.exp(-t * 9) + 35) * np.exp(-t * 8) * 1.5 + ring(t, metal) * 0.45)
t = seconds(0.35)
save_sound("bump", hiss(t, 1100) * np.exp(-t * 24) * 2 + tone(110 * np.exp(-t * 14) + 45) * np.exp(-t * 15) + ring(t, metal[:3]) * 0.25)
t = seconds(1.1)
bounces = sum(ring(np.maximum(t - at, 0), metal) * (t >= at) * g for at, g in ((0, 1), (0.24, 0.6), (0.42, 0.4), (0.54, 0.25)))
save_sound("clank", bounces, 0.6)
t = seconds(1.6)
save_sound("explosion", hiss(t, 200 + 3000 * np.exp(-t * 6)) * np.exp(-t * 3.2) * 3 + tone(65 * np.exp(-t * 4) + 28) * np.exp(-t * 3))
t = seconds(0.5)
save_sound("land", hiss(t, 480) * np.exp(-t * 14) * 3 + tone(80 * np.exp(-t * 10) + 36) * np.exp(-t * 11))
t = seconds(1.0)
horn = sum(np.sign(np.sin(2 * np.pi * f * t)) for f in (370, 466))
save_sound("horn", filtered(horn, 1900), 0.35, fade=False)
t = seconds(1.8)
save_sound("cheer", (hiss(t, 1500) - hiss(t, 400)) * np.sin(np.pi * np.minimum(t / 1.8, 1)) ** 0.6, 0.6)
for name, pitch, length in (("beep", 520, 0.18), ("go", 1040, 0.6)):
    t = seconds(length)
    save_sound(name, np.sin(2 * np.pi * pitch * t) + 0.3 * np.sin(4 * np.pi * pitch * t), 0.4)
