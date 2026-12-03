#!/bin/sh
# The full local matrix: static and behavior tests, then every runtime scenario. Needs a live session.
# Every scenario is bounded by TRUTH_TIMEOUT_S (see scripts/lib.sh) and cleans up its own session.
set -eu
BASE="${TRUTH_BASE:-$(cd "$(dirname "$0")/.." && pwd -P)}"

echo "== static and behavior tests =="
"$BASE/scripts/verify.sh"

for scenario in model meta science scientific smoke reverify external; do
  echo
  echo "== runtime: $scenario =="
  "$BASE/scripts/verify-$scenario.sh"
done

echo
echo "ALL VERIFICATIONS OK"
