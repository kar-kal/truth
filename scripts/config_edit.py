#!/usr/bin/env python3
"""Add or remove the truth plugin path in an OpenCode config.

The edit is narrow: only the "plugins" array is rewritten. Comments and formatting
elsewhere survive. Every result is re-parsed and checked before it is written, and the
previous file is kept as CONFIG.truth-backup.
"""
import json
import os
import re
import shutil
import sys

BS = chr(92)


def strip_jsonc(text):
    out = []
    i = 0
    n = len(text)
    while i < n:
        c = text[i]
        if c == '"':
            out.append(c)
            i += 1
            while i < n:
                c = text[i]
                out.append(c)
                if c == BS and i + 1 < n:
                    out.append(text[i + 1])
                    i += 2
                    continue
                i += 1
                if c == '"':
                    break
            continue
        if c == "/" and i + 1 < n and text[i + 1] == "/":
            while i < n and text[i] != "\n":
                i += 1
            continue
        if c == "/" and i + 1 < n and text[i + 1] == "*":
            i += 2
            while i + 1 < n and not (text[i] == "*" and text[i + 1] == "/"):
                i += 1
            i += 2
            continue
        out.append(c)
        i += 1
    return re.sub(r",([\s]*[}\]])", r"\1", "".join(out))


def parse(text):
    return json.loads(strip_jsonc(text))


def array_bounds(text):
    m = re.search(r'"plugins"\s*:\s*\[', text)
    if not m:
        return None
    depth = 1
    i = m.end()
    start = i
    in_str = False
    while i < len(text):
        c = text[i]
        if in_str:
            if c == BS:
                i += 2
                continue
            if c == '"':
                in_str = False
            i += 1
            continue
        if c == '"':
            in_str = True
        elif c == "[":
            depth += 1
        elif c == "]":
            depth -= 1
            if depth == 0:
                return start, i
        i += 1
    return None


def render_array(items):
    if not items:
        return ""
    # The caller has already consumed the opening bracket; render the interior only.
    pretty = json.dumps(items, indent=2, ensure_ascii=False)[1:-1]
    return "\n" + pretty.replace("\n", "\n    ") + "\n  "


def write_checked(path, text, expected, present):
    data = parse(text)
    plugins = data.get("plugins")
    if not isinstance(plugins, list):
        raise SystemExit("refusing to write: plugins is not a list")
    if (expected in plugins) != present:
        raise SystemExit("refusing to write: intended plugin state is not present")
    shutil.copyfile(path, path + ".truth-backup")
    with open(path, "w", encoding="utf-8") as handle:
        handle.write(text)
        if not text.endswith("\n"):
            handle.write("\n")


def main():
    if len(sys.argv) != 4 or sys.argv[1] not in ("add", "remove"):
        raise SystemExit("usage: config_edit.py add|remove PLUGIN_PATH CONFIG_FILE")
    action, plugin_path, config_path = sys.argv[1], sys.argv[2], sys.argv[3]
    if not os.path.exists(config_path):
        with open(config_path, "w", encoding="utf-8") as handle:
            handle.write('{"$schema":"https://opencode.ai/config.json","plugins":[]}\n')
    with open(config_path, "r", encoding="utf-8") as handle:
        text = handle.read()
    data = parse(text)
    plugins = data.get("plugins", [])
    if not isinstance(plugins, list):
        raise SystemExit("plugins must be a list")

    if action == "add":
        if plugin_path in plugins:
            print("already registered: " + plugin_path)
            return
        new_plugins = plugins + [plugin_path]
    else:
        if plugin_path not in plugins:
            print("not registered: " + plugin_path)
            return
        new_plugins = [item for item in plugins if item != plugin_path]

    bounds = array_bounds(text)
    if bounds is None:
        data["plugins"] = new_plugins
        new_text = json.dumps(data, indent=2, ensure_ascii=False) + "\n"
    else:
        start, end = bounds
        new_text = text[:start] + render_array(new_plugins) + text[end:]
    write_checked(config_path, new_text, plugin_path, action == "add")
    print(("registered: " if action == "add" else "unregistered: ") + plugin_path)


if __name__ == "__main__":
    main()
