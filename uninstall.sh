#!/bin/sh
set -eu
DEST="${TRUTH_HOME:-$HOME/.config/opencode/plugins/truth}"
CFG="${OPENCODE_CONFIG:-$HOME/.config/opencode/opencode.json}"

if [ -f "$CFG" ]; then
  python3 - "$CFG" "$DEST/plugin" <<'PY'
import json, os, sys
path, dest = sys.argv[1], sys.argv[2]
with open(path, encoding="utf-8") as f:
    cfg = json.load(f)
cfg["plugins"] = [p for p in cfg.get("plugins", []) if p != dest]
tmp = path + ".tmp"
with open(tmp, "w", encoding="utf-8") as f:
    json.dump(cfg, f, indent=2, ensure_ascii=False)
    f.write("\n")
os.replace(tmp, path)
PY
fi

rm -rf "$DEST"
echo "truth uninstalled"