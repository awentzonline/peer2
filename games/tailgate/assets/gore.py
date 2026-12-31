"""Builds what is inside of cousins, and what is inside of aliens."""
import os
import sys

from innards import make

OUT = sys.argv[sys.argv.index("--") + 1]
GREEN = {
    "meat": "#3f9a3a", "raw": "#7ad84a", "fresh": "#58b83e", "dark": "#2a6a2c", "fat": "#d6e8a0", "bone": "#dfeadb", "gut": "#9ad08a", "gut_dark": "#5f9f66",
    "brain": "#c79ae0", "brain_dark": "#9a6ac0", "iris": "#2c1440", "white": "#17141f", "liver": "#1f5a3c", "lung": "#a8d88a", "stomach": "#b8c25a", "kidney": "#4a3a7a",
    "vein": "#7a4ab0", "marrow": "#5a9a2a", "tongue": "#8a5ac0",
}  # fmt: skip

make(os.path.join(OUT, "gore.glb"))
make(os.path.join(OUT, "slime.glb"), GREEN)
