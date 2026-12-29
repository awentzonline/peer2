"""What a generator can be asked for: fields of a dataclass that know their limits.

The character designer in `packages/designer` makes its controls from `describe`, so a trait that is
declared with one of these shows up there by itself. `create` checks what comes from a file.
"""

import re
from dataclasses import asdict, field, fields

HEX = re.compile(r"#[0-9a-f]{6}")


def _trait(default, group, kind, hint="", **limits):
    return field(default=default, metadata={"group": group, "kind": kind, "hint": hint, **limits})


def amount(default, group, hint="", low=0, high=1):
    return _trait(default, group, "amount", hint, low=low, high=high)


def count(default, group, high, hint=""):
    return _trait(default, group, "count", hint, low=0, high=high)


def choice(default, group, options, hint=""):
    return _trait(default, group, "choice", hint, options=list(options))


def flag(default, group, hint=""):
    return _trait(default, group, "flag", hint)


def color(default, group, palette=(), hint=""):
    """With `None` as default it is for something that not everybody has."""
    return _trait(default, group, "color", hint, palette=list(palette), optional=default is None)


def describe(design):
    """All traits of a dataclass, in order, as plain data."""
    return [{"name": f.name, "default": f.default, **f.metadata} for f in fields(design)]


def create(design, values):
    """An instance from plain data. Whatever is missing gets its default."""
    known = {f.name: f.metadata for f in fields(design)}
    for name, value in values.items():
        if name not in known:
            raise ValueError(f'There is no trait "{name}"')
        if not _fits(value, known[name]):
            raise ValueError(f"{name} cannot be {value!r}")
    return design(**values)


def tidy(person):
    """The traits of an instance as plain data, within their limits and without endless digits."""
    values = asdict(person)
    for f in fields(person):
        if f.metadata["kind"] == "amount":
            values[f.name] = round(min(f.metadata["high"], max(f.metadata["low"], values[f.name])), 3)
    return values


def _fits(value, limits):
    kind = limits["kind"]
    if kind == "choice":
        return value in limits["options"]
    if kind == "flag":
        return isinstance(value, bool)
    if kind == "color":
        return (value is None and limits["optional"]) or (isinstance(value, str) and bool(HEX.fullmatch(value)))
    whole = isinstance(value, int) and not isinstance(value, bool)
    return (whole or (kind == "amount" and isinstance(value, float))) and limits["low"] <= value <= limits["high"]
