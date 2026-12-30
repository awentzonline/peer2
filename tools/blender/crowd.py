"""Makes up people, one .glb each. Arguments after `--`: folder, how many, first seed.
With STYLE=realistic in the environment they are that, and with DETAIL=full as fine as possible."""

import os
import sys

from human import Human, generate
from shrink import shrink

folder, count, first = sys.argv[sys.argv.index("--") + 1 :]
for seed in range(int(first), int(first) + int(count)):
    path = os.path.join(folder, f"person_{seed:04}.glb")
    human = Human.random(seed, realistic=os.environ.get("STYLE") == "realistic", redneck=os.environ.get("REDNECK") == "yes")
    generate(human, path, os.environ.get("DETAIL", "game"))
    shrink(path)
    print("PERSON", human)
