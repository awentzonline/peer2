"""Makes up people, one .glb each. Arguments after `--`: folder, how many, first seed."""

import os
import sys

from human import Human, generate
from shrink import shrink

folder, count, first = sys.argv[sys.argv.index("--") + 1 :]
for seed in range(int(first), int(first) + int(count)):
    path = os.path.join(folder, f"person_{seed:04}.glb")
    human = Human.random(seed, realistic=False)
    generate(human, path)
    shrink(path)
    print("PERSON", human)
