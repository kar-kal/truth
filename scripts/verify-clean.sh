#!/bin/sh
# A9 — verify.sh passes on a clean checkout. Clones the local repository into a temp
# directory (local clone, no network) and runs the full verification there.
set -eu
BASE="$(cd "$(dirname "$0")/.." && pwd -P)"
WORK="$(mktemp -d)"
DEST="$WORK/truth-clean"
cleanup() { rm -rf "$WORK"; }
trap cleanup EXIT
git clone --quiet --local "$BASE" "$DEST"
cd "$DEST"
sh scripts/verify.sh
echo "CLEAN CHECKOUT OK ($(git log --oneline -1 | cut -c1-40))"
