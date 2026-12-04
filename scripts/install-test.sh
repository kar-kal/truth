#!/bin/sh
# Install and uninstall against a throwaway HOME. No network: the source is this tree.
set -eu
ROOT="$(cd "$(dirname "$0")/.." && pwd -P)"
TMP="$(mktemp -d "${TMPDIR:-/tmp}/truth-install.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT
export TRUTH_HOME="$TMP/home/.config/opencode/plugins/truth"
export OPENCODE_CONFIG="$TMP/home/.config/opencode/opencode.json"
export TRUTH_SRC="$ROOT"

mkdir -p "$(dirname "$OPENCODE_CONFIG")"
printf '{"$schema":"https://opencode.ai/config.json","plugins":["/keep/this/plugin"]}\n' > "$OPENCODE_CONFIG"

sh "$ROOT/install.sh" >/dev/null
[ -f "$TRUTH_HOME/plugin/src/index.js" ] || { echo "install: plugin missing" >&2; exit 1; }
[ -f "$TRUTH_HOME/references/scoring.md" ] || { echo "install: references missing" >&2; exit 1; }
[ ! -d "$TRUTH_HOME/plugin/test" ] || { echo "install: tests were shipped" >&2; exit 1; }
[ ! -f "$TRUTH_HOME/scripts/verify.sh" ] || { echo "install: dev scripts were shipped" >&2; exit 1; }
grep -q "$TRUTH_HOME/plugin" "$OPENCODE_CONFIG" || { echo "install: not registered" >&2; exit 1; }
grep -q "/keep/this/plugin" "$OPENCODE_CONFIG" || { echo "install: clobbered another plugin" >&2; exit 1; }

sh "$ROOT/install.sh" >/dev/null
COUNT="$(grep -c "$TRUTH_HOME/plugin" "$OPENCODE_CONFIG" || true)"
[ "$COUNT" = "1" ] || { echo "install: duplicate registration ($COUNT)" >&2; exit 1; }

# The documented "curl ... | sh" path must not fail because $0 has no directory.
cat "$ROOT/install.sh" | TRUTH_SRC="$ROOT" TRUTH_HOME="$TRUTH_HOME" OPENCODE_CONFIG="$OPENCODE_CONFIG" sh >/dev/null
[ -f "$TRUTH_HOME/plugin/src/index.js" ] || { echo "piped install: plugin missing" >&2; exit 1; }

# The clone path: local file URL, no network, same cleanup contract.
CLONE_HOME="$TMP/clone-home/.config/opencode/plugins/truth"
CLONE_CFG="$TMP/clone-home/.config/opencode/opencode.json"
mkdir -p "$(dirname "$CLONE_CFG")"
printf '{"$schema":"https://opencode.ai/config.json","plugins":[]}\n' > "$CLONE_CFG"
TRUTH_SRC= TRUTH_REPO="file://$ROOT" TRUTH_REF=main TRUTH_HOME="$CLONE_HOME" OPENCODE_CONFIG="$CLONE_CFG" sh "$ROOT/install.sh" >/dev/null
[ -f "$CLONE_HOME/plugin/src/index.js" ] || { echo "clone install: plugin missing" >&2; exit 1; }
[ ! -d "$CLONE_HOME/plugin/test" ] || { echo "clone install: tests were shipped" >&2; exit 1; }
[ ! -d "$CLONE_HOME/.git" ] || { echo "clone install: .git was shipped" >&2; exit 1; }
[ ! -d "$CLONE_HOME/.opencode" ] || { echo "clone install: dev config was shipped" >&2; exit 1; }
TRUTH_HOME="$CLONE_HOME" OPENCODE_CONFIG="$CLONE_CFG" sh "$ROOT/uninstall.sh" >/dev/null

sh "$ROOT/uninstall.sh" >/dev/null
[ ! -d "$TRUTH_HOME" ] || { echo "uninstall: directory remains" >&2; exit 1; }
! grep -q "$TRUTH_HOME/plugin" "$OPENCODE_CONFIG" || { echo "uninstall: still registered" >&2; exit 1; }
grep -q "/keep/this/plugin" "$OPENCODE_CONFIG" || { echo "uninstall: clobbered another plugin" >&2; exit 1; }
echo "install/uninstall OK"
