"""Builds what is inside of villagers, and what monsters have in place of it."""
import os
import sys

from innards import GREEN, make

OUT = sys.argv[sys.argv.index("--") + 1]
make(os.path.join(OUT, "gore.glb"))
make(os.path.join(OUT, "ichor.glb"), GREEN)
