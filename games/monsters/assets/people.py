"""Builds the people in cast.json. The designer (`npm run design`) changes that; see casting.py."""
import os
import sys

from casting import make_all

make_all(os.path.join(os.path.dirname(__file__), "cast.json"), sys.argv[sys.argv.index("--") + 1])
