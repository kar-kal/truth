#!/bin/sh
# Static and behavioral verification: the syntax of every module and script, then the whole test suite.
# Needs no live session and no OpenCode server, so this is what CI runs. The runtime matrix is
# scripts/verify-all.sh. What replaced the former string assertions is listed in scripts/MAPPING.md.
set -eu
BASE="${TRUTH_BASE:-$(cd "$(dirname "$0")/.." && pwd -P)}"
fail() { echo "FAIL: $1" >&2; exit 1; }

# The module list is read from the tree; it is never spelled out.
find "$BASE/plugin/src" "$BASE/plugin/test" "$BASE/scripts" -name '*.js' -print0 | xargs -0 -n 1 node --check || fail "module syntax"
for f in "$BASE"/scripts/*.sh "$BASE/install.sh" "$BASE/uninstall.sh"; do sh -n "$f" >/dev/null || fail "shell syntax $f"; done
echo "== syntax OK =="

npm test --prefix "$BASE/plugin"
echo "ALL OK"
