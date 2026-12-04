#!/bin/sh
# Remove the truth plugin from the OpenCode config and delete the installed copy.
set -eu
DEST="${TRUTH_HOME:-$HOME/.config/opencode/plugins/truth}"
CFG="${OPENCODE_CONFIG:-$HOME/.config/opencode/opencode.json}"
SCRIPT_DIR=""
if [ -f "$0" ]; then
  SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd -P)"
fi

if [ -f "$CFG" ]; then
  EDITOR_SCRIPT="$DEST/scripts/config_edit.py"
  [ -f "$EDITOR_SCRIPT" ] || EDITOR_SCRIPT="$SCRIPT_DIR/scripts/config_edit.py"
  if [ -f "$EDITOR_SCRIPT" ]; then
    python3 "$EDITOR_SCRIPT" remove "$DEST/plugin" "$CFG" || true
  fi
fi

rm -rf "$DEST"
echo "truth uninstalled"
