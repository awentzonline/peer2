"""Renders people or animals from .glb files, to look at them without the game.

Arguments after `--`: output.png, then [--clip name=fraction] [--moves moves.glb] [--face] and files.
Without --moves the clips are those of each file. --cell and --middle fit the picture to other sizes
than that of people. See `people.sh`.
"""

import argparse
import math
import sys

import bpy
from mathutils import Vector

parser = argparse.ArgumentParser()
parser.add_argument("out")
parser.add_argument("files", nargs="+")
parser.add_argument("--moves", help="file with the clips")
parser.add_argument("--clip", action="append", default=[], help="name=fraction; each makes a row, or a cell if there is one file")
parser.add_argument("--face", action="store_true", help="only the heads")
parser.add_argument("--columns", type=int, default=6, help="without clips, or with only one file")
parser.add_argument("--turn", type=float, default=25)
parser.add_argument("--cell", type=float, nargs=2, help="width and height of each, in metres")
parser.add_argument("--middle", type=float, help="height of the middle of the picture")
args = parser.parse_args(sys.argv[sys.argv.index("--") + 1 :])

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def load(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    return [obj for obj in bpy.data.objects if obj not in before]


actions = {}
if args.moves:
    for obj in load(args.moves):
        obj.hide_render = True
    actions = {action.name.removesuffix("_Rig"): action for action in bpy.data.actions}
rows = args.clip or [""]
wide, high = (0.55, 0.6) if args.face else (1.3, 2.25)
if args.cell:
    wide, high = args.cell
places = [(i, j) for j in range(len(rows)) for i in range(len(args.files))]
if not args.clip:
    places = [(i % args.columns, i // args.columns) for i in range(len(args.files))]
if args.clip and len(args.files) == 1:
    places = [(j % args.columns, j // args.columns) for j in range(len(rows))]
if args.face:
    places = [(i, 0) for i in range(len(args.files))]
columns, lines = max(i for i, _ in places) + 1, max(j for _, j in places) + 1
for index, wanted in enumerate(rows):
    for number, path in enumerate(args.files):
        i, j = places[index * len(args.files) + number]
        known = set(bpy.data.actions)
        rig = next(obj for obj in load(path) if obj.type == "ARMATURE")
        own = {action.name.split("_Rig")[0].split(".")[0]: action for action in bpy.data.actions if action not in known}
        rig.location = (i * wide, 0, -j * high)
        rig.rotation_mode = "XYZ"
        rig.rotation_euler = (0, 0, math.radians(args.turn))
        name, _, fraction = wanted.partition("=")
        if name:
            action = (actions or own)[name].copy()
            start, end = action.frame_range
            shift = 1 - (start + (end - start) * float(fraction or 0))
            for curve in action.fcurves:
                for key in curve.keyframe_points:
                    key.co.x += shift
                    key.handle_left.x += shift
                    key.handle_right.x += shift
            rig.animation_data_create().action = action

light = bpy.data.objects.new("Sun", bpy.data.lights.new("Sun", "SUN"))
light.data.energy, light.rotation_euler = 3.2, (0.8, 0.15, -0.5)
scene.collection.objects.link(light)
world = scene.world = bpy.data.worlds.new("World")
world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (0.55, 0.62, 0.7, 1)
camera = bpy.data.objects.new("Camera", bpy.data.cameras.new("Camera"))
camera.data.type = "ORTHO"
middle = args.middle if args.middle is not None else 1.68 if args.face else 1.0
camera.location = Vector(((columns - 1) * wide / 2, -20, middle - (lines - 1) * high / 2))
camera.rotation_euler = (math.radians(90), 0, 0)
camera.data.ortho_scale = max(columns * wide, lines * high)
scene.collection.objects.link(camera)
scene.camera = camera
scene.render.engine = "BLENDER_EEVEE_NEXT"
scene.view_settings.view_transform = "Standard"
cell = 1600 / max(columns * wide, lines * high)
scene.render.resolution_x, scene.render.resolution_y = int(columns * wide * cell), int(lines * high * cell)
scene.render.filepath = args.out
scene.frame_set(1)
bpy.ops.render.render(write_still=True)
