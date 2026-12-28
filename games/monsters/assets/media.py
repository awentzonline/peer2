"""Paints the textures and synthesizes the sounds. Runs in Blender only for its numpy."""
import os
import sys
import wave

import bpy
import numpy as np

OUT = sys.argv[sys.argv.index("--") + 1]
rng = np.random.default_rng(1931)

# ---- Textures ----


def save_image(name, rgb):
    """`rgb`: rows from top to bottom, values from 0 to 1."""
    height, width, _ = rgb.shape
    image = bpy.data.images.new(name, width, height)
    pixels = np.ones((height, width, 4), dtype=np.float32)
    pixels[..., :3] = np.clip(rgb, 0, 1)[::-1]
    image.pixels.foreach_set(pixels.ravel())
    image.file_format = "JPEG"
    image.save(filepath=os.path.join(OUT, name), quality=85)


def noise(size, cells):
    """Smooth noise that repeats seamlessly."""
    grid = rng.random((cells, cells))
    at = np.arange(size) * cells / size
    low = at.astype(int)
    t = at - low
    t = t * t * (3 - 2 * t)
    high = (low + 1) % cells
    top = grid[low][:, low] * (1 - t) + grid[low][:, high] * t
    bottom = grid[high][:, low] * (1 - t) + grid[high][:, high] * t
    return top * (1 - t[:, None]) + bottom * t[:, None]


def cobbles(size=512, cells=11):
    y, x = np.mgrid[0:size, 0:size] / size * cells
    nearest = np.full((size, size), 9.0)
    second = np.full((size, size), 9.0)
    shade = np.zeros((size, size))
    points = rng.random((cells, cells, 2)) * 0.7 + 0.15
    tones = rng.random((cells, cells))
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            cy, cx = np.floor(y).astype(int) + dy, np.floor(x).astype(int) + dx
            p = points[cy % cells, cx % cells]
            d = np.hypot(cy + p[..., 0] - y, cx + p[..., 1] - x)
            closer = d < nearest
            second = np.where(closer, nearest, np.minimum(second, d))
            shade = np.where(closer, tones[cy % cells, cx % cells], shade)
            nearest = np.where(closer, d, nearest)
    edge = np.clip((second - nearest) * 5, 0, 1)
    grain = noise(size, 64) * 0.25 + noise(size, 16) * 0.25
    stone = (0.34 + shade * 0.22 + grain * 0.3) * (0.7 + 0.3 * edge)
    light = np.where(edge > 0.35, stone, 0.16 + grain * 0.15)
    return light[..., None] * np.array([1.0, 0.95, 0.92])


def grass(size=512):
    n = noise(size, 8) * 0.4 + noise(size, 32) * 0.3 + noise(size, 128) * 0.3
    return (0.16 + n[..., None] * 0.3) * np.array([0.85, 1.0, 0.62])


def night_sky(width=2048, height=512):
    v = np.linspace(0, 1, height)[:, None, None]
    sky = np.array([0.03, 0.045, 0.12]) * (1 - v) + np.array([0.26, 0.24, 0.36]) * v
    sky = np.repeat(sky, width, axis=1)
    for _ in range(700):
        sx, sy = rng.integers(0, width), int(rng.random() ** 1.5 * height * 0.85)
        sky[sy, sx] += rng.random() * 0.8
    yy, xx = np.mgrid[0:height, 0:width]
    clouds = np.zeros((height, width))
    for cells, weight in ((6, 0.5), (12, 0.3), (24, 0.2)):
        tile = noise(512, cells)
        clouds += np.tile(np.repeat(tile, 2, axis=1), (1, 2))[:height, :width] * weight
    clouds = np.clip(clouds - 0.48, 0, 1)[..., None] * 1.5
    d = np.hypot(xx - width * 0.68, yy - height * 0.3)
    moon = np.clip(46 - d, 0, 1)[..., None]
    craters = np.tile(noise(512, 20), (1, 4))[..., None]
    halo = np.exp(-np.maximum(d - 46, 0) / 70)[..., None]
    sky = sky * (1 - moon) + moon * (0.82 + 0.18 * craters) * np.array([1, 0.97, 0.86])
    sky += halo * 0.3 * np.array([0.8, 0.85, 1]) * (1 - moon)
    return sky * (1 - clouds * 0.6) + clouds * 0.6 * (np.array([0.2, 0.2, 0.3]) + halo * 0.4)


save_image("cobbles.jpg", cobbles())
save_image("grass.jpg", grass())
save_image("sky.jpg", night_sky())

# ---- Sounds ----

RATE = 22050


def seconds(length):
    return np.arange(int(length * RATE)) / RATE


def filtered(signal, cutoff):
    """Simple low-pass; `cutoff` in Hz, one number or one per sample."""
    a = 1 - np.exp(-2 * np.pi * np.broadcast_to(cutoff, signal.shape) / RATE)
    result, last = np.empty_like(signal), 0.0
    for i, value in enumerate(signal):
        last += a[i] * (value - last)
        result[i] = last
    return result


def tone(frequency):
    return np.sin(2 * np.pi * np.cumsum(frequency) / RATE)


def voice(pitch, formants, rough=0.3):
    """A buzzing throat through a few resonances."""
    phase = np.cumsum(pitch) / RATE
    buzz = 2 * (phase % 1) - 1 + rough * rng.normal(size=pitch.size)
    result = np.zeros_like(buzz)
    for frequency, width, gain in formants:
        r = np.exp(-np.pi * width / RATE)
        b1, b2 = 2 * r * np.cos(2 * np.pi * frequency / RATE), -r * r
        y1 = y2 = 0.0
        for i, value in enumerate(buzz):
            y = value * (1 - r) + b1 * y1 + b2 * y2
            y1, y2 = y, y1
            result[i] += y * gain
    return result


def save_sound(name, signal, peak=0.9):
    fade = min(300, signal.size // 4)
    signal = signal.copy()
    signal[-fade:] *= np.linspace(1, 0, fade)
    signal = signal / np.abs(signal).max() * peak
    with wave.open(os.path.join(OUT, name + ".wav"), "wb") as file:
        file.setnchannels(1)
        file.setsampwidth(2)
        file.setframerate(RATE)
        file.writeframes((signal * 32767).astype("<i2").tobytes())


t = seconds(0.22)
save_sound("whoosh", filtered(rng.normal(size=t.size), 300 + 2600 * np.sin(np.pi * t / 0.22)) * np.sin(np.pi * t / 0.22) ** 2, 0.6)
t = seconds(0.25)
save_sound("punch", tone(150 * np.exp(-t * 14) + 45) * np.exp(-t * 16) + filtered(rng.normal(size=t.size), 1800) * np.exp(-t * 45) * 1.6)
t = seconds(0.6)
save_sound("slam", tone(90 * np.exp(-t * 7) + 32) * np.exp(-t * 6) + filtered(rng.normal(size=t.size), 700) * np.exp(-t * 10) * 1.8)
t = seconds(0.3)
ring = sum(np.sin(2 * np.pi * f * t) * np.exp(-t * d) for f, d in ((523, 18), (1370, 25), (2210, 38)))
save_sound("clatter", ring * (1 + 0.8 * (t > 0.09)) + filtered(rng.normal(size=t.size), 3000) * np.exp(-t * 40), 0.6)
t = seconds(0.16)
save_sound("pickup", tone(300 + 500 * t / 0.16) * np.exp(-t * 14) + filtered(rng.normal(size=t.size), 2500) * np.exp(-t * 50), 0.6)
t = seconds(0.7)
save_sound("ignite", filtered(rng.normal(size=t.size), 400 + 1800 * np.exp(-t * 5)) * np.minimum(t * 25, 1) * np.exp(-t * 4))
t = seconds(2.0)
crackle = filtered(rng.normal(size=t.size), 500) * 0.5
for _ in range(40):
    i = rng.integers(0, t.size - 400)
    crackle[i : i + 400] += rng.normal(size=400) * np.exp(-np.arange(400) / 40) * rng.random()
crackle[:2000] = crackle[:2000] * np.linspace(0, 1, 2000) + crackle[-2000:] * np.linspace(1, 0, 2000)
save_sound("fire", crackle[:-2000], 0.5)
t = seconds(1.1)
save_sound("groan", voice(72 + 22 * np.sin(np.pi * t / 1.1) + 4 * np.sin(38 * t), [(330, 90, 1), (640, 110, 0.7), (2300, 200, 0.15)]) * np.sin(np.pi * t / 1.1) ** 0.7)
t = seconds(0.7)
save_sound("roar", voice(95 + 45 * np.exp(-t * 3) + 9 * np.sin(120 * t), [(520, 110, 1), (980, 140, 0.8), (2500, 250, 0.3)], 0.8) * np.minimum(t * 20, 1) * np.exp(-t * 2.5))
for name, base in (("shout1", 190), ("shout2", 235), ("scream", 330)):
    length = 0.7 if name == "scream" else 0.32
    t = seconds(length)
    save_sound(name, voice(base * (1.3 - 0.45 * t / length) + 8 * np.sin(45 * t), [(750, 110, 1), (1250, 140, 0.7), (2700, 220, 0.3)]) * np.minimum(t * 40, 1) * (1 - t / length) ** 0.6, 0.7)
t = seconds(3.2)
bell = sum(np.sin(2 * np.pi * f * t) * np.exp(-t * d) * g for f, d, g in ((196, 1.0, 1), (392, 1.4, 0.6), (466, 1.6, 0.5), (588, 2, 0.4), (790, 3, 0.3)))
save_sound("bell", bell, 0.7)
