#!/bin/sh
set -eu
REPO_URL="${TRUTH_REPO:-git@github.com:kar-kal/truth.git}"
# Fallback for machines without SSH keys. It is derived from REPO_URL so that a TRUTH_REPO override never
# silently installs the upstream plugin instead of the requested one.
REPO_HTTPS="${TRUTH_REPO_HTTPS:-$(printf '%s' "$REPO_URL" | sed -E 's#^git@([^:/]+):#https://\1/#; s#^ssh://git@([^/]+)/#https://\1/#')}"
DEST="${TRUTH_HOME:-$HOME/.config/opencode/plugins/truth}"
CFG="${OPENCODE_CONFIG:-$HOME/.config/opencode/opencode.json}"
# TRUTH_REF pins the installation to a commit or tag (AD-10). Empty means the default branch.
REF="${TRUTH_REF:-}"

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

if [ -n "$REF" ]; then
  # A pinned ref must exist: a failed fetch or checkout aborts the install, it does not
  # fall back to the default branch.
  git -C "$DEST" fetch --depth 1 origin "$REF"
  git -C "$DEST" checkout -q --detach "$REF"
fi

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd -P)"
# Prefer the editor inside the freshly cloned repo: under the documented "curl ... | sh"
# the script has no directory of its own ($0 is the shell), and the clone is the only
# reliable source; a git-checkout invocation falls back to the script's own tree.
EDITOR_SCRIPT="$DEST/scripts/config_edit.py"
[ -f "$EDITOR_SCRIPT" ] || EDITOR_SCRIPT="$SCRIPT_DIR/config_edit.py"
[ -f "$EDITOR_SCRIPT" ] || EDITOR_SCRIPT="$SCRIPT_DIR/scripts/config_edit.py"
[ -f "$EDITOR_SCRIPT" ] || EDITOR_SCRIPT="$(cd "$SCRIPT_DIR/.." && pwd -P)/config_edit.py"
[ -f "$EDITOR_SCRIPT" ] || EDITOR_SCRIPT="$(cd "$SCRIPT_DIR/.." && pwd -P)/config_edit.py"
python3 "$EDITOR_SCRIPT" add "$DEST/plugin" "$CFG"

echo "truth installed: $DEST/plugin"