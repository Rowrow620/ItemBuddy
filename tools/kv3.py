"""Read text KeyValues3, the format GameTracking-Deadlock stores the game's decompiled data in."""

import json
import re

# Flags such as panorama: or subclass: are dropped, as Modlock's kv3 command does.
TOKEN = re.compile(r"""
    (?P<skip>\s+|//[^\n]*|/\*.*?\*/|<!--.*?-->|[A-Za-z_]\w*:(?=\s*["{\[]))
  | (?P<multiline>\"\"\".*?\"\"\")
  | (?P<string>"(?:[^"\\]|\\.)*")
  | (?P<punct>[{}\[\]=,])
  | (?P<word>[^\s{}\[\]=,"]+)
""", re.S | re.X)


def tokens(text):
    position = 0
    for match in TOKEN.finditer(text):
        if match.start() != position:
            break
        position = match.end()
        if match.lastgroup != "skip":
            yield match.lastgroup, match.group()
    if position != len(text):
        raise ValueError(f"Unreadable KeyValues3 text at character {position}")


def scalar(kind, text):
    if kind == "string":
        return json.loads(text, strict=False)
    if kind == "multiline":
        return text[3:-3].removeprefix("\n").removesuffix("\n")
    if text in ("true", "false", "null"):
        return {"true": True, "false": False, "null": None}[text]
    for number in (int, float):
        try:
            return number(text)
        except ValueError:
            pass
    return text


def value(stream, kind, text):
    if text == "{":
        result = {}
        for kind, text in stream:
            if text == "}":
                return result
            if next(stream)[1] != "=":
                raise ValueError(f"Expected = after {text}")
            key = scalar(kind, text) if kind == "string" else text
            result[key] = value(stream, *next(stream))
    elif text == "[":
        result = []
        for kind, text in stream:
            if text == "]":
                return result
            if text != ",":
                result.append(value(stream, kind, text))
    elif kind != "punct":
        return scalar(kind, text)
    raise ValueError(f"Unexpected KeyValues3 token {text}")


def loads(text):
    stream = tokens(text)
    return value(stream, *next(stream))
