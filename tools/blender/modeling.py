"""Helpers for building low-poly models from coloured blocks. Runs inside Blender.

Models stand on the ground at the origin and face -Y, which becomes +Z in glTF and three.js.
"""
import math

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.render.fps = 30


def srgb(hex_color):
    """'#rrggbb' as the linear colour that Blender works with."""
    channels = [int(hex_color[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    return [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in channels] + [1.0]


def material(name, glow=0.0):
    """One material for everything: the colours are stored in the vertices."""
    found = bpy.data.materials.get(name)
    if found:
        return found
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    shader = nodes["Principled BSDF"]
    shader.inputs["Roughness"].default_value = 0.85
    if glow:
        # Emission cannot use vertex colours in glTF, so glowing parts share one colour.
        shader.inputs["Base Color"].default_value = srgb("#ffb347")
        shader.inputs["Emission Color"].default_value = srgb("#ff9a2e")
        shader.inputs["Emission Strength"].default_value = glow
    else:
        color = nodes.new("ShaderNodeVertexColor")
        color.layer_name = "Color"
        links.new(color.outputs["Color"], shader.inputs["Base Color"])
    return mat


class Model:
    """Collects blocks, then joins them into one mesh, optionally weighted to bones."""

    def __init__(self, name):
        self.name = name
        self.mesh = bmesh.new()
        self.color = self.mesh.loops.layers.float_color.new("Color")
        self.weights = self.mesh.verts.layers.deform.verify()
        self.bones = []
        self.glows = False

    def _add(self, part, color, bone, at, turn, taper, bevel, glow):
        low = min(v.co.z for v in part.verts)
        high = max(v.co.z for v in part.verts)
        for v in part.verts:
            t = (v.co.z - low) / max(high - low, 1e-6)
            v.co.x *= 1 + (taper - 1) * t
            v.co.y *= 1 + (taper - 1) * t
        if bevel:
            bmesh.ops.bevel(
                part, geom=part.edges[:], offset=bevel, segments=1, affect="EDGES", clamp_overlap=True
            )
        rotation = Euler([math.radians(a) for a in turn]).to_matrix().to_4x4()
        bmesh.ops.transform(part, matrix=Matrix.Translation(at) @ rotation, verts=part.verts)

        if bone is not None and bone not in self.bones:
            self.bones.append(bone)
        self.glows = self.glows or glow
        copies = {}
        for v in part.verts:
            copy = copies[v] = self.mesh.verts.new(v.co)
            if bone is not None:
                copy[self.weights][self.bones.index(bone)] = 1.0
        shade = srgb(color)
        for face in part.faces:
            new = self.mesh.faces.new([copies[v] for v in face.verts])
            new.material_index = 1 if glow else 0
            for loop in new.loops:
                loop[self.color] = shade
        part.free()

    def box(self, size, at, color, bone=None, turn=(0, 0, 0), taper=1.0, bevel=0.03, glow=False):
        part = bmesh.new()
        bmesh.ops.create_cube(part, size=1)
        bmesh.ops.scale(part, vec=size, verts=part.verts)
        self._add(part, color, bone, at, turn, taper, bevel, glow)

    def tube(self, radius, height, at, color, bone=None, turn=(0, 0, 0), taper=1.0, sides=8, glow=False):
        part = bmesh.new()
        bmesh.ops.create_cone(
            part, cap_ends=True, segments=sides, radius1=radius, radius2=radius, depth=height
        )
        self._add(part, color, bone, at, turn, max(taper, 0.001), 0, glow)

    def ball(self, size, at, color, bone=None, detail=1, glow=False, turn=(0, 0, 0)):
        part = bmesh.new()
        bmesh.ops.create_icosphere(part, subdivisions=detail, radius=0.5)
        bmesh.ops.scale(part, vec=size, verts=part.verts)
        self._add(part, color, bone, at, turn, 1.0, 0, glow)

    def build(self):
        bmesh.ops.recalc_face_normals(self.mesh, faces=self.mesh.faces[:])
        data = bpy.data.meshes.new(self.name)
        self.mesh.to_mesh(data)
        self.mesh.free()
        data.materials.append(material("Painted"))
        if self.glows:
            data.materials.append(material("Glow", glow=4))
        obj = bpy.data.objects.new(self.name, data)
        for bone in self.bones:
            obj.vertex_groups.new(name=bone)
        bpy.context.collection.objects.link(obj)
        return obj


def rig(obj, joints):
    """Creates an armature. `joints` maps each bone to its parent and its pivot.

    All bones point straight up, whatever they move, so that angles mean the same everywhere:
    see `animate`.
    """
    armature = bpy.data.armatures.new("Rig")
    rig_obj = bpy.data.objects.new("Rig", armature)
    bpy.context.collection.objects.link(rig_obj)
    bpy.context.view_layer.objects.active = rig_obj
    bpy.ops.object.mode_set(mode="EDIT")
    for name, (parent, pivot) in joints.items():
        bone = armature.edit_bones.new(name)
        bone.head = pivot
        bone.tail = Vector(pivot) + Vector((0, 0, 0.1))
        if parent:
            bone.parent = armature.edit_bones[parent]
    bpy.ops.object.mode_set(mode="OBJECT")
    obj.parent = rig_obj
    obj.modifiers.new("Rig", "ARMATURE").object = rig_obj
    for bone in rig_obj.pose.bones:
        bone.rotation_mode = "XYZ"
    return rig_obj


def animate(rig_obj, name, frames, keys, loop=False):
    """Creates one clip from `keys`: a list of (time from 0 to 1, pose).

    A pose maps bones to (pitch, yaw, roll) in degrees; missing bones are at rest. For parts that
    hang (arms, legs), a negative pitch swings forward and a positive roll swings to the
    character's left. For parts that stand (spine, head), a positive pitch leans forward. 'move'
    shifts the whole body by (left, up, forward).
    """
    action = bpy.data.actions.new(name)
    action.use_fake_user = True
    rig_obj.animation_data_create()
    rig_obj.animation_data.action = action
    if loop:
        keys = [*keys, (1, keys[0][1])]
    for time, pose in keys:
        frame = round(time * frames)
        unknown = set(pose) - {bone.name for bone in rig_obj.pose.bones} - {"move"}
        assert not unknown, f"{name}: no such bones: {unknown}"
        for bone in rig_obj.pose.bones:
            bone.rotation_euler = [math.radians(a) for a in pose.get(bone.name, (0, 0, 0))]
            bone.keyframe_insert("rotation_euler", frame=frame)
            if bone.parent is None:
                bone.location = pose.get("move", (0, 0, 0))
                bone.keyframe_insert("location", frame=frame)
    for curve in action.fcurves:
        for point in curve.keyframe_points:
            point.interpolation = "BEZIER"
            point.handle_left_type = point.handle_right_type = "AUTO_CLAMPED"


def export(path):
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        export_animation_mode="ACTIONS",
        export_anim_single_armature=True,
        export_optimize_animation_size=True,
        export_apply=False,
    )


def sheet(model, rows, color, closed=False):
    """Adds a surface through a grid of points: a list of rows, all with the same length.

    Unlike blocks it has points in between, so that the game can bend it. `closed` joins the last
    point of each row to its first.
    """
    points = [[model.mesh.verts.new(p) for p in row] for row in rows]
    shade = srgb(color)
    count = len(points[0])
    for lower, upper in zip(points, points[1:]):
        for i in range(count if closed else count - 1):
            corners = [lower[i], lower[(i + 1) % count], upper[(i + 1) % count], upper[i]]
            if len({tuple(round(c, 5) for c in v.co) for v in corners}) < 3:
                continue
            face = model.mesh.faces.new(corners)
            for loop in face.loops:
                loop[model.color] = shade


def slab(model, corners, thickness, color, across=4, along=4, bulge=0.0):
    """A bendable plate between four corners (near left, near right, far right, far left)."""
    a, b, c, d = (Vector(p) for p in corners)
    normal = (b - a).cross(d - a).normalized()

    def grid(offset, arch):
        rows = []
        for j in range(along + 1):
            t = j / along
            row = []
            for i in range(across + 1):
                s = i / across
                p = a.lerp(b, s).lerp(d.lerp(c, s), t)
                lift = arch * (1 - (2 * s - 1) ** 2) * (1 - (2 * t - 1) ** 4)
                row.append(p + normal * (offset + lift))
            rows.append(row)
        return rows

    top, bottom = grid(0, bulge), grid(-thickness, bulge * 0.7)
    sheet(model, top, color)
    sheet(model, bottom, color)
    for near, far in ((top[0], bottom[0]), (top[-1], bottom[-1])):
        sheet(model, [near, far], color)
    for i in (0, -1):
        sheet(model, [[row[i] for row in top], [row[i] for row in bottom]], color)
