"""Makes characters on request, for the designer: starting Blender takes longer than making one.

Argument after `--`: the generator. Each line of the input is a request in JSON with an `id` and what
to `do`; each has one line of output that starts with `WORKSHOP`, as Blender prints things as well.
"""

import importlib
import json
import sys

from casting import make
from traits import describe, tidy

generator = importlib.import_module(sys.argv[sys.argv.index("--") + 1])


def answer(request):
    if request["do"] == "describe":
        leanings = [{"name": name, "no": no, "yes": yes} for name, (no, yes) in generator.LEANINGS.items()]
        return {"traits": describe(generator.Design), "leanings": leanings, "root": generator.ROOT, "face": generator.FACE}
    if request["do"] == "random":
        leanings = {name: bool(request["leanings"][name]) for name in generator.LEANINGS if name in request["leanings"]}
        return tidy(generator.Design.random(request["seed"], **leanings))
    if request["do"] == "make":
        return make(generator, request["traits"], request["path"], request.get("detail"))
    raise ValueError("Unknown request")


for line in sys.stdin:
    request = json.loads(line)
    try:
        reply = {"id": request["id"], "result": answer(request)}
    except Exception as error:  # noqa: BLE001 - one bad request should not end the workshop
        reply = {"id": request["id"], "error": f"{type(error).__name__}: {error}"}
    print("\nWORKSHOP", json.dumps(reply), flush=True)
