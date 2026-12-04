#!/bin/sh
# The full local matrix: static and behavior tests, then the seven runtime scenarios. Needs a live session.
# Every wait inside a scenario ends after TRUTH_TIMEOUT_S of wall-clock time, and every call to the
# OpenCode CLI runs under its own limit (see scripts/lib.sh). Each scenario removes the session it created.
set -eu
BASE="${TRUTH_BASE:-$(cd "$(dirname "$0")/.." && pwd -P)}"

echo "== static and behavior tests =="
"$BASE/scripts/verify.sh"

echo
echo "== A8 self-test of the runtime machinery =="
"$BASE/scripts/self-test.sh"

for scenario in model meta science scientific smoke reverify external; do
  echo
  echo "== runtime: $scenario =="
  "$BASE/scripts/verify-$scenario.sh"
done

echo
echo "ALL VERIFICATIONS OK"
