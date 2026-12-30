"""Helpers for painting textures and synthesizing sounds. Runs in Blender only for its numpy."""
import os
import sys
import wave

import bpy
import numpy as np

OUT = sys.argv[sys.argv.index("--") + 1]
RATE = 22050
rng = np.random.default_rng(1931)


def save_image(name, rgb):
    """`rgb`: rows from top to bottom, values from 0 to 1."""
    height, width, _ = rgb.shape
    image = bpy.data.images.new(name, width, height)
    pixels = np.ones((height, width, 4), dtype=np.float32)
    pixels[..., :3] = np.clip(rgb, 0, 1)[::-1]
    image.pixels.foreach_set(pixels.ravel())
    image.file_format = "JPEG"
    image.save(filepath=os.path.join(OUT, name), quality=85)


def noise(size, cells, rng=rng):
    """Smooth noise that repeats seamlessly. With an `rng` of its own, everything after it stays the same."""
    grid = rng.random((cells, cells))
    at = np.arange(size) * cells / size
    low = at.astype(int)
    t = at - low
    t = t * t * (3 - 2 * t)
    high = (low + 1) % cells
    top = grid[low][:, low] * (1 - t) + grid[low][:, high] * t
    bottom = grid[high][:, low] * (1 - t) + grid[high][:, high] * t
    return top * (1 - t[:, None]) + bottom * t[:, None]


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


def save_sound(name, signal, peak=0.9, fade=True):
    """`fade` avoids a click at the end; loops have none."""
    signal = signal.copy()
    if fade:
        length = min(300, signal.size // 4)
        signal[-length:] *= np.linspace(1, 0, length)
    signal = signal / np.abs(signal).max() * peak
    with wave.open(os.path.join(OUT, name + ".wav"), "wb") as file:
        file.setnchannels(1)
        file.setsampwidth(2)
        file.setframerate(RATE)
        file.writeframes((signal * 32767).astype("<i2").tobytes())


# ---- Building blocks of sounds ----


def loop(signal, overlap=2500):
    """Blends the end into the beginning."""
    t = np.linspace(0, 1, overlap)
    signal = signal.copy()
    signal[:overlap] = signal[:overlap] * t + signal[-overlap:] * (1 - t)
    return signal[:-overlap]


def hiss(t, cutoff):
    return filtered(rng.normal(size=t.size), cutoff)


def ring(t, partials):
    """Struck metal: a list of (pitch, decay, loudness)."""
    return sum(np.sin(2 * np.pi * f * t + f) * np.exp(-t * d) * g for f, d, g in partials)
