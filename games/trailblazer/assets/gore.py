"""Builds what is inside of people and animals."""
import os
import sys

from innards import make

make(os.path.join(sys.argv[sys.argv.index("--") + 1], "gore.glb"))
