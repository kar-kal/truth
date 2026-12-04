#!/bin/sh
# Install the truth engine into the user's OpenCode plugin directory.
# Works from a checkout and from "curl ... | sh": the script never reads stdin.
set -eu
REPO_URL="${TRUTH_REPO:-https://github.com/kar-kal/truth.git}"
DEST="${TRUTH_HOME:-$HOME/.config/opencode/plugins/truth}"
CFG="${OPENCODE_CONFIG:-$HOME/.config/opencode/opencode.json}"
REF="${TRUTH_REF:-}"

SCRIPT_DIR=""
if [ -f "$0" ]; then
  SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd -P)"
fi

if [ ! -f "$CFG" ]; then
  mkdir -p "$(dirname "$CFG")"
  printf '{"$schema":"https://opencode.ai/config.json","plugins":[]}\n' > "$CFG"
fi

clone() {
  mkdir -p "$(dirname "$DEST")"
  rm -rf "$DEST"
  if ! git clone --depth 1 "$REPO_URL" "$DEST"; then
    HTTPS="$(printf '%s' "$REPO_URL" | sed -E 's#^git@([^:/]+):#https://\1/#; s#^ssh://git@([^/]+)/#https://\1/#')"
    rm -rf "$DEST"
    git clone --depth 1 "$HTTPS" "$DEST"
  fi
  if [ -n "$REF" ]; then
    git -C "$DEST" fetch --depth 1 origin "$REF"
    git -C "$DEST" checkout -q --detach "$REF"
  fi
}

if [ -n "${TRUTH_SRC:-}" ]; then
  SRC="$TRUTH_SRC"
elif [ -n "$SCRIPT_DIR" ] && [ -f "$SCRIPT_DIR/plugin/package.json" ]; then
  SRC="$SCRIPT_DIR"
else
  clone
  SRC="$DEST"
fi

if [ "$(cd "$SRC" && pwd -P)" != "$(mkdir -p "$DEST" && cd "$DEST" && pwd -P)" ]; then
  rm -rf "$DEST/plugin" "$DEST/references" "$DEST/scripts"
  mkdir -p "$DEST"
  cp -R "$SRC/plugin" "$DEST/plugin"
  rm -rf "$DEST/plugin/test"
  cp -R "$SRC/references" "$DEST/references"
  mkdir -p "$DEST/scripts"
  cp "$SRC/scripts/config_edit.py" "$DEST/scripts/config_edit.py"
  for file in install.sh uninstall.sh README.md; do
    [ -f "$SRC/$file" ] && cp "$SRC/$file" "$DEST/$file"
  done
else
  # A clone carries the repository; keep only the runtime in the install.
  rm -rf "$DEST/.git" "$DEST/.opencode" "$DEST/.gitignore" "$DEST/plugin/test" "$DEST/docs" "$DEST/.github"
  rm -f "$DEST/BUILD-PLAN.md" "$DEST/V2.1-PLAN.md" "$DEST/PLAN.md" "$DEST/REFACTOR-PLAN.md"
  find "$DEST/scripts" -type f ! -name config_edit.py -delete 2>/dev/null || true
fi

EDITOR_SCRIPT="$DEST/scripts/config_edit.py"
[ -f "$EDITOR_SCRIPT" ] || EDITOR_SCRIPT="$SCRIPT_DIR/scripts/config_edit.py"
python3 "$EDITOR_SCRIPT" add "$DEST/plugin" "$CFG"

echo "truth installed: $DEST/plugin"
echo "restart OpenCode, then run /case <question>"
