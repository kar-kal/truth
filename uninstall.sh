#!/bin/sh
set -eu
DEST="${TRUTH_HOME:-$HOME/.config/opencode/plugins/truth}"
CFG="${OPENCODE_CONFIG:-$HOME/.config/opencode/opencode.json}"

if [ -f "$CFG" ]; then
  SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd -P)"
  EDITOR_SCRIPT="$DEST/scripts/config_edit.py"
  [ -f "$EDITOR_SCRIPT" ] || EDITOR_SCRIPT="$SCRIPT_DIR/config_edit.py"
  [ -f "$EDITOR_SCRIPT" ] || EDITOR_SCRIPT="$SCRIPT_DIR/scripts/config_edit.py"
  [ -f "$EDITOR_SCRIPT" ] || EDITOR_SCRIPT="$(cd "$SCRIPT_DIR/.." && pwd -P)/config_edit.py"
  python3 "$EDITOR_SCRIPT" remove "$DEST/plugin" "$CFG" || true
fi

rm -rf "$DEST"
echo "truth uninstalled"