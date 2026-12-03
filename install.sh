#!/bin/sh
set -eu
REPO_URL="${TRUTH_REPO:-git@github.com:kar-kal/truth.git}"
# Fallback for machines without SSH keys. It is derived from REPO_URL so that a TRUTH_REPO override never
# silently installs the upstream plugin instead of the requested one.
REPO_HTTPS="${TRUTH_REPO_HTTPS:-$(printf '%s' "$REPO_URL" | sed -E 's#^git@([^:/]+):#https://\1/#; s#^ssh://git@([^/]+)/#https://\1/#')}"
DEST="${TRUTH_HOME:-$HOME/.config/opencode/plugins/truth}"
CFG="${OPENCODE_CONFIG:-$HOME/.config/opencode/opencode.json}"

if [ ! -f "$CFG" ]; then
  mkdir -p "$(dirname "$CFG")"
  printf '{"$schema":"https://opencode.ai/config.json","plugins":[]}\n' > "$CFG"
fi

if [ -d "$DEST/.git" ]; then
  git -C "$DEST" pull --ff-only
else
  mkdir -p "$(dirname "$DEST")"
  if ! git clone --depth 1 "$REPO_URL" "$DEST"; then
    rm -rf "$DEST"
    git clone --depth 1 "$REPO_HTTPS" "$DEST"
  fi
fi

python3 - "$CFG" "$DEST/plugin" <<'PY'
import json, os, sys
path, dest = sys.argv[1], sys.argv[2]
with open(path, encoding="utf-8") as f:
    cfg = json.load(f)
plugins = [p for p in cfg.get("plugins", []) if p != dest]
plugins.append(dest)
cfg["plugins"] = plugins
tmp = path + ".tmp"
with open(tmp, "w", encoding="utf-8") as f:
    json.dump(cfg, f, indent=2, ensure_ascii=False)
    f.write("\n")
os.replace(tmp, path)
PY

echo "truth installed: $DEST/plugin"