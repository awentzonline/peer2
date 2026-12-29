"""Makes .glb files smaller, without any loss that could be seen.

Blender stores normals, colours and weights with far more digits than they need. Bytes do, which
three.js reads as they are (KHR_mesh_quantization).
"""

import json
import struct

import numpy as np

FLOAT, BYTE, UBYTE, USHORT = 5126, 5120, 5121, 5123
TYPES = {FLOAT: np.float32, BYTE: np.int8, UBYTE: np.uint8, USHORT: np.uint16, 5125: np.uint32}
SIZES = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}


def shrink(path):
    with open(path, "rb") as file:
        data = file.read()
    length = struct.unpack_from("<I", data, 12)[0]
    doc, blob = json.loads(data[20 : 20 + length]), data[20 + length + 8 :]

    def read(accessor):
        view = doc["bufferViews"][accessor["bufferView"]]
        start = view.get("byteOffset", 0) + accessor.get("byteOffset", 0)
        count, size = accessor["count"], SIZES[accessor["type"]]
        values = np.frombuffer(blob, TYPES[accessor["componentType"]], count * size, start)
        return values.reshape(count, size)

    arrays = [read(accessor) for accessor in doc["accessors"]]

    def store(index, values, kind, component):
        accessor = doc["accessors"][index]
        arrays[index] = values
        accessor.update(type=kind, componentType=component, normalized=True)
        accessor.pop("min", None)
        accessor.pop("max", None)

    changed = set()
    for mesh in doc.get("meshes", []):
        for primitive in mesh["primitives"]:
            for name, index in primitive["attributes"].items():
                if index in changed or doc["accessors"][index]["componentType"] not in (FLOAT, USHORT):
                    continue
                values = arrays[index].astype(np.float64)
                if doc["accessors"][index].get("normalized"):
                    values /= 65535
                if name == "NORMAL":
                    # Four bytes each, because data has to be aligned to four.
                    store(index, np.rint(values * 127).astype(np.int8), "VEC3", BYTE)
                elif name == "COLOR_0":
                    rgba = np.ones((len(values), 4))
                    rgba[:, : values.shape[1]] = values
                    store(index, np.rint(rgba * 255).clip(0, 255).astype(np.uint8), "VEC4", UBYTE)
                elif name == "WEIGHTS_0":
                    shares = np.floor(values * 255).astype(int)
                    # They have to add up to exactly one.
                    shares[np.arange(len(shares)), shares.argmax(axis=1)] += 255 - shares.sum(axis=1)
                    store(index, shares.astype(np.uint8), "VEC4", UBYTE)
                elif name == "TEXCOORD_0" and 0 <= values.min() and values.max() <= 1:
                    store(index, np.rint(values * 65535).astype(np.uint16), "VEC2", USHORT)
                else:
                    continue
                changed.add(index)
    if changed:
        for key in ("extensionsUsed", "extensionsRequired"):
            doc[key] = sorted({*doc.get(key, []), "KHR_mesh_quantization"})

    old_views = doc["bufferViews"]
    views, chunks, position = [], [], 0

    def add(raw, **options):
        nonlocal position
        raw += b"\0" * (-len(raw) % 4)
        views.append({"buffer": 0, "byteOffset": position, "byteLength": len(raw), **options})
        chunks.append(raw)
        position += len(raw)
        return len(views) - 1

    for accessor, values in zip(doc["accessors"], arrays):
        options = {}
        target = old_views[accessor["bufferView"]].get("target")
        if target:
            options["target"] = target
        if accessor["type"] == "VEC3" and accessor["componentType"] == BYTE:
            values = np.hstack([values, np.zeros((len(values), 1), np.int8)])
            options["byteStride"] = 4
        accessor["bufferView"] = add(values.tobytes(), **options)
        accessor.pop("byteOffset", None)
    for image in doc.get("images", []):
        if "bufferView" in image:
            view = old_views[image["bufferView"]]
            start = view.get("byteOffset", 0)
            image["bufferView"] = add(blob[start : start + view["byteLength"]])
    doc["bufferViews"] = views
    doc["buffers"] = [{"byteLength": position}]

    text = json.dumps(doc, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    body = b"".join(chunks)
    with open(path, "wb") as file:
        file.write(struct.pack("<4sII", b"glTF", 2, 28 + len(text) + len(body)))
        file.write(struct.pack("<I4s", len(text), b"JSON") + text)
        file.write(struct.pack("<I4s", len(body), b"BIN\0") + body)
