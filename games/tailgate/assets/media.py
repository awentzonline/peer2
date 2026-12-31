"""Paints the textures and synthesizes the sounds. Those of bodies are the ones of Trailblazer."""
import os
import shutil

import numpy as np
from media_tools import OUT, RATE, filtered, hiss, loop, noise, ring, rng, save_image, save_sound, seconds, tone, voice

# ---- Textures ----


def dirt(size=512):
    """The road: tyre tracks run along u."""
    n = noise(size, 6) * 0.3 + noise(size, 24) * 0.25 + noise(size, 90) * 0.25 + noise(size, 256) * 0.2
    pebbles = np.clip(noise(size, 200) - 0.86, 0, 1) * 2.2
    v = np.linspace(0, 1, size)[:, None]
    ruts = sum(np.exp(-(((v - at) / 0.05) ** 2)) for at in (0.29, 0.71))
    tread = 0.5 + 0.5 * np.sign(np.sin(np.arange(size)[None, :] * 2 * np.pi * 32 / size + v * 60))
    shade = 0.36 + n * 0.42 - ruts * (0.09 + 0.05 * tread)
    return shade[..., None] * np.array([1.0, 0.77, 0.55]) + pebbles[..., None]


def field(size=512):
    n = noise(size, 5) * 0.35 + noise(size, 30) * 0.25 + noise(size, 128) * 0.4
    dry = np.clip(noise(size, 9) * 1.6 - 0.5, 0, 1)[..., None]
    green, straw = np.array([0.42, 0.5, 0.22]), np.array([0.66, 0.58, 0.31])
    return (0.55 + 0.6 * n[..., None]) * (green * (1 - dry) + straw * dry)


def sky(width=1024, height=512):
    """The evening when they came."""
    v = np.linspace(0, 1, height)
    stops = [0, 0.35, 0.62, 0.82, 1]
    tones = np.array([[0.13, 0.17, 0.36], [0.33, 0.33, 0.56], [0.83, 0.5, 0.48], [0.99, 0.73, 0.46], [1.0, 0.85, 0.6]])
    image = np.stack([np.interp(v, stops, tones[:, c]) for c in range(3)], axis=1)[:, None, :].repeat(width, axis=1)
    clouds = np.zeros((height, width))
    for cells, weight in ((4, 0.5), (9, 0.3), (22, 0.2)):
        tile = np.repeat(noise(512, cells), 3, axis=1)[:, :width]
        clouds += tile[:height] * weight
    clouds = (np.clip((clouds - 0.52) * 3.4, 0, 0.8) * (0.3 + 0.7 * v[:, None]))[..., None]
    lit = np.array([1.0, 0.62, 0.5]) * (0.55 + 0.45 * v[:, None, None])
    image = image * (1 - clouds) + clouds * lit
    for _ in range(170):
        x, y = rng.integers(0, width - 1), int(rng.random() ** 1.6 * height * 0.5)
        image[y, x] += 0.5 * rng.random() * (1 - y / (height * 0.5))
    return image


save_image("dirt.jpg", dirt())
save_image("field.jpg", field())
save_image("sky.jpg", sky())

# ---- The truck ----

t = seconds(1.0)
engine = np.zeros(t.size)
for i, strength in enumerate(np.tile([1, 0.55, 0.9, 0.45, 1, 0.75, 0.5, 0.85], 4)):  # 32 bangs per second, uneven
    since = (t - i / 32) % 1.0
    engine += strength * np.sin(2 * np.pi * 64 * since) * np.exp(-since * 36)
    engine += strength * 0.35 * np.sin(2 * np.pi * 148 * since) * np.exp(-since * 60)
save_sound("engine", np.tanh(engine * 2.2), 0.7, fade=False)

metal = [(211, 9, 1), (347, 11, 0.8), (593, 14, 0.7), (977, 19, 0.5), (1613, 26, 0.35)]
t = seconds(0.9)
save_sound("crash", hiss(t, 3200) * np.exp(-t * 13) * 2.4 + tone(70 * np.exp(-t * 9) + 35) * np.exp(-t * 8) * 1.5 + ring(t, metal) * 0.45)
t = seconds(1.1)
save_sound("clank", sum(ring(np.maximum(t - at, 0), metal) * (t >= at) * g for at, g in ((0, 1), (0.24, 0.6), (0.42, 0.4), (0.54, 0.25))), 0.6)
t = seconds(0.5)
save_sound("land", hiss(t, 480) * np.exp(-t * 14) * 3 + tone(80 * np.exp(-t * 10) + 36) * np.exp(-t * 11))


def honk(pitch, length):
    t = seconds(length)
    wave = sum(np.sign(np.sin(2 * np.pi * pitch * k * t)) * g for k, g in ((1, 1), (1.26, 0.7)))
    return filtered(wave, 2300) * np.minimum(1, np.minimum(t * 90, (length - t) * 60))


# Five trumpets under the hood play what everybody knows.
tune = [(392, 0.13), (392, 0.13), (392, 0.13), (523, 0.3), (659, 0.34)]
save_sound("horn", np.concatenate([np.concatenate([honk(p, d), np.zeros(int(0.03 * RATE))]) for p, d in tune]), 0.45)

# ---- Guns and what they do ----

t = seconds(0.8)
save_sound("rifle", hiss(t, 5200) * np.exp(-t * 30) * 3.4 + hiss(t, 900) * np.exp(-t * 7) * 0.9 + tone(130 * np.exp(-t * 18) + 45) * np.exp(-t * 14) * 1.6)
save_sound("shotgun", hiss(t, 2600) * np.exp(-t * 17) * 3.6 + hiss(t, 500) * np.exp(-t * 6) * 1.5 + tone(95 * np.exp(-t * 14) + 38) * np.exp(-t * 9) * 2)
t = seconds(0.9)
save_sound("launch", hiss(t, 300 + 3800 * np.minimum(1, t * 7) * np.exp(-t * 3)) * np.exp(-t * 3.4) * 2.4 + tone(60 + 30 * t) * np.exp(-t * 10) * 1.4)
t = seconds(1.8)
save_sound("explosion", hiss(t, 200 + 3000 * np.exp(-t * 6)) * np.exp(-t * 2.8) * 3 + tone(65 * np.exp(-t * 4) + 26) * np.exp(-t * 2.6) * 1.3)
t = seconds(0.25)
save_sound("ping", ring(t, [(1870, 22, 1), (2960, 30, 0.6), (4210, 40, 0.3)]) + hiss(t, 6000) * np.exp(-t * 90), 0.5)
t = seconds(0.35)
save_sound("zap", tone(1500 * np.exp(-t * 9) + 260 + 130 * np.sign(np.sin(t * 380))) * np.exp(-t * 9) + 0.3 * tone(2400 * np.exp(-t * 14) + 90) * np.exp(-t * 12), 0.6)
t = seconds(0.55)
whine = tone(np.round(520 + 200 * np.sign(np.sin(2 * np.pi * 20 * t)))) + 0.5 * tone(1040 + 0 * t) + 0.6 * tone(110 + 0 * t)
save_sound("beam", loop(whine + hiss(t, 1200) * 0.5), 0.5, fade=False)
t = seconds(2.2)
hum = tone(92 + 7 * np.sin(2 * np.pi * t)) + 0.5 * tone(277 + 22 * np.sin(4 * np.pi * t)) + 0.28 * tone(620 + 90 * np.sin(6 * np.pi * t))
save_sound("hum", loop(hum), 0.4, fade=False)
t = seconds(2.0)
crackle = hiss(t, 500) * 0.4
for _ in range(50):
    i = rng.integers(0, t.size - 400)
    crackle[i : i + 400] += rng.normal(size=400) * np.exp(-np.arange(400) / 40) * rng.random()
save_sound("fire", loop(crackle), 0.5, fade=False)

# ---- Throats ----

t = seconds(1.05)
glide = np.interp(t, [0, 0.12, 0.45, 0.5, 0.62, 1.05], [330, 560, 640, 360, 420, 190])
loud = np.interp(t, [0, 0.05, 0.42, 0.49, 0.55, 0.9, 1.05], [0, 1, 1, 0.08, 1, 0.7, 0])
ee, aw = voice(glide, [(310, 70, 1), (2300, 180, 0.8), (3000, 220, 0.4)], 0.2), voice(glide, [(620, 90, 1), (980, 110, 0.8), (2500, 220, 0.3)], 0.25)
save_sound("yeehaw", loud * np.where(t < 0.49, ee, aw), 0.7)
t = seconds(0.75)
save_sound("holler", voice(np.interp(t, [0, 0.15, 0.75], [260, 430, 170]), [(700, 100, 1), (1150, 130, 0.7), (2600, 220, 0.3)], 0.5) * np.interp(t, [0, 0.04, 0.5, 0.75], [0, 1, 0.7, 0]), 0.7)
t = seconds(0.6)
squeal = 900 + 420 * np.sin(2 * np.pi * 17 * t) - 700 * t
save_sound("squeal", voice(squeal, [(1400, 180, 1), (2700, 260, 0.8)], 0.35) * np.interp(t, [0, 0.03, 0.35, 0.6], [0, 1, 0.8, 0]), 0.6)
t = seconds(0.5)
save_sound("gibber", voice(420 + 210 * np.sign(np.sin(2 * np.pi * 9 * t)) + 60 * np.sin(90 * t), [(900, 120, 1), (2100, 200, 0.8)], 0.15) * np.abs(np.sin(np.pi * 5 * t)) * np.interp(t, [0, 0.4, 0.5], [1, 1, 0]), 0.45)

# ---- Banjo ----


def pluck(pitch, length=0.9, bright=0.55):
    """A string that somebody lets go: noise that runs in circles and gets softer."""
    period = int(RATE / pitch)
    string = rng.uniform(-1, 1, period)
    out = np.empty(int(length * RATE))
    for i in range(out.size):
        k = i % period
        out[i] = string[k]
        string[k] = (bright * string[k] + (1 - bright) * string[(k + 1) % period]) * 0.991
    return out * np.exp(-np.arange(out.size) / RATE * 4.5)


# Rolls in G, with the high string in between, as every movie with a chase has them.
NOTES = {"G3": 196.0, "B3": 246.9, "C4": 261.6, "D4": 293.7, "E4": 329.6, "F4": 349.2, "F#4": 370.0, "G4": 392.0, "A4": 440.0, "B4": 493.9, "D5": 587.3}
strings = {name: pluck(pitch) for name, pitch in NOTES.items()}
bars = ["G3 B3 G4 D4 B3 G4 B3 D4", "G3 D4 G4 B4 G4 D4 B3 D4", "C4 E4 G4 C4 E4 G4 A4 G4", "G3 B3 G4 D4 B4 G4 D4 B3",
        "G3 B3 G4 D4 B3 G4 B3 D4", "F4 A4 G4 F4 D4 C4 B3 G3", "D4 F#4 A4 D4 F#4 A4 D5 A4", "G3 D4 G4 B4 G4 D4 G3 G3"]  # fmt: skip
beat = int(0.107 * RATE)
notes = " ".join(bars).split()
song = np.zeros(beat * len(notes))
for i, name in enumerate(notes):
    sound = strings[name] * (1 if i % 4 == 0 else 0.68)
    # What rings on at the end is heard at the beginning.
    np.add.at(song, (np.arange(sound.size) + i * beat) % song.size, sound)
save_sound("banjo", song, 0.6, fade=False)
sting = np.zeros(int(1.6 * RATE))
for i, name in enumerate(("G3", "B3", "D4", "G4", "B4", "D5")):
    sound = strings[name][: sting.size - i * 1300]
    sting[i * 1300 : i * 1300 + sound.size] += sound
save_sound("strum", sting, 0.7)
t = seconds(2.4)
wail = tone(180 + 260 * np.abs(np.sin(np.pi * t / 1.2))) + 0.4 * tone(362 + 520 * np.abs(np.sin(np.pi * t / 1.2)))
save_sound("alarm", filtered(np.tanh(wail * 2), 2200) * np.interp(t, [0, 0.1, 2, 2.4], [0, 1, 0.8, 0]), 0.45)

# What bodies sound like is the same everywhere; see SOUNDS.md of Trailblazer for the recordings.
other = os.path.join(os.path.dirname(__file__), "../../trailblazer/client/public/media")
for name in ("splat", "crunch", "gush", "squelch", "bite", "retch", "cough", "squits", "burp", "scream", "crickets"):
    shutil.copy(os.path.join(other, f"{name}.wav"), OUT)

# ---- Later additions: anywhere above, they would change the noise in everything after them ----

t = seconds(0.8)
save_sound("revolver", hiss(t, 3800) * np.exp(-t * 20) * 4 + hiss(t, 700) * np.exp(-t * 5) * 1.4 + tone(110 * np.exp(-t * 11) + 34) * np.exp(-t * 7) * 2.2)
t = seconds(0.35)
save_sound("ak", hiss(t, 4400) * np.exp(-t * 42) * 3.4 + hiss(t, 1100) * np.exp(-t * 16) + tone(150 * np.exp(-t * 30) + 60) * np.exp(-t * 24) * 1.7 + ring(t, [(2300, 40, 0.15)]))
t = seconds(0.5)
save_sound("pop", hiss(t, 2200) * np.exp(-t * 26) * 3 + tone(260 * np.exp(-t * 22) + 50) * np.exp(-t * 13) * 2 + hiss(t, 700) * np.exp(-t * 7) * np.abs(np.sin(t * 50)))
