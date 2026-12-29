"""Reads the cast of a game: `assets/cast.json`, which the character designer writes.

    {"generator": "human", "folder": "people", "moves": "people/moves.glb",
     "characters": {"pioneer_0": {"name": "Ezra Boone", "traits": {"height": 1.8, ...}}}}

The generator is a module in this folder or in the game's own `assets/lib`. It has
- `Design`, a dataclass with fields from `traits.py`, and `Design.random(seed, **leanings)`
- `LEANINGS`, what `random` can be told: names, and what to call no and yes
- `ROOT`, the bone that carries all others, and `FACE`, the one to look at from close up
- `generate(design, path)`, which writes a .glb.
"""

import importlib
import json
import os

from shrink import shrink
from traits import create


def make(generator, traits, path):
    """One character in a file of their own."""
    generator.generate(create(generator.Design, traits), path)
    shrink(path)


def make_all(cast_path, media):
    """Everybody in a cast. Returns the folder that they are in."""
    with open(cast_path, encoding="utf-8") as file:
        cast = json.load(file)
    generator = importlib.import_module(cast["generator"])
    folder = os.path.join(media, cast["folder"])
    os.makedirs(folder, exist_ok=True)
    for name, character in cast["characters"].items():
        try:
            make(generator, character["traits"], os.path.join(folder, f"{name}.glb"))
        except ValueError as error:
            raise ValueError(f"{name}: {error}") from error
    return folder
