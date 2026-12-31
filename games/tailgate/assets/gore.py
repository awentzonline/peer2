"""Builds what is inside of cousins, and what is inside of aliens."""
import os
import sys

from innards import GREEN, make

OUT = sys.argv[sys.argv.index("--") + 1]

make(os.path.join(OUT, "gore.glb"))
make(os.path.join(OUT, "slime.glb"), GREEN)
