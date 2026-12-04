# scripts/config_edit.py — ADD|REMOVE PLUGIN_PATH CONFIG_FILE
#
# Edits the plugins array of an opencode config the way AD-10 asks: tolerant of JSONC
# (comments and trailing commas), surgical (inserts or removes only the one element, so
# every comment and every byte of formatting elsewhere survives), validated (the result
# must still parse and carry the intended state, or nothing is written), and backed up
# (CONFIG_FILE.truth-backup holds the pre-edit text). Written for the python3 the
# installer already depends on; the only dodge is BS = chr(92), so the source carries no
# literal backslashes.
import json
import os
import re
import sys

BS = chr(92)


def jsonc_parse(text):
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
    return json.loads(re.sub(r",([\s]*[}\]])", r"\1", "".join(out)))


def array_bounds(text):
    m = re.search(r'"plugins"\s*:\s*\[', text)
    if not m:
        return None
    depth = 1
    i = m.end()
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
                break
        i += 1
    if depth != 0:
        return None
    return (m.start(), m.end(), i)


def main():
    if len(sys.argv) != 4 or sys.argv[1] not in ("add", "remove"):
        print("usage: config_edit.py add|remove PLUGIN_PATH CONFIG_FILE")
        raise SystemExit(2)
    mode, dest, path = sys.argv[1], sys.argv[2], sys.argv[3]
    with open(path, encoding="utf-8") as f:
        original = f.read()
    cfg = jsonc_parse(original)
    raw_plugins = cfg.get("plugins")
    plugins = raw_plugins if isinstance(raw_plugins, list) else []

    if mode == "add" and dest in plugins:
        print("truth is already registered in " + path)
        return
    if mode == "remove" and dest not in plugins:
        print("truth is not registered in " + path)
        return

    bounds = array_bounds(original)
    if bounds is not None:
        _, start, close = bounds
        body = original[start:close]
        if mode == "add":
            if dest in body:
                print("truth is already registered in " + path)
                return
            if body.strip() == "":
                # An empty array gains its first element without a trailing comma, so the
                # freshly created config stays strict JSON.
                new_text = original[:start] + "\n  " + json.dumps(dest) + original[start:]
            else:
                new_text = original[:start] + "\n  " + json.dumps(dest) + "," + original[start:]
        else:
            with_comma = json.dumps(dest) + ","
            new_body = body.replace(with_comma, "", 1) if with_comma in body else None
            if new_body is None and json.dumps(dest) in body:
                new_body = body.replace(json.dumps(dest), "", 1)
            if new_body is None:
                print("WARNING: could not edit the plugins array in place; comments may be lost.")
                cfg["plugins"] = [p for p in plugins if p != dest]
                new_text = json.dumps(cfg, indent=2, ensure_ascii=False) + "\n"
            else:
                new_text = original[:start] + new_body + original[close:]
    else:
        # No plugins key yet: add one right after the opening brace, surgically.
        brace = re.search(r"\{", original)
        if brace is None:
            print("WARNING: the config does not start with an object; comments may be lost.")
            cfg["plugins"] = [dest]
            new_text = json.dumps(cfg, indent=2, ensure_ascii=False) + "\n"
        else:
            new_text = original[:brace.end()] + '\n  "plugins": [' + json.dumps(dest) + '],' + original[brace.end():]

    check = jsonc_parse(new_text)
    check_plugins = check.get("plugins") if isinstance(check.get("plugins"), list) else []
    if (mode == "add" and dest not in check_plugins) or (mode == "remove" and dest in check_plugins):
        print("ERROR: the edit did not stick; nothing was written.")
        raise SystemExit(1)

    with open(path + ".truth-backup", "w", encoding="utf-8") as f:
        f.write(original)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        f.write(new_text)
    os.replace(tmp, path)
    print("ok: " + mode + " " + dest + " in " + path + " (backup at " + path + ".truth-backup)")


main()
