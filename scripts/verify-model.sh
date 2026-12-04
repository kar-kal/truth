#!/bin/sh
# Runtime scenario: a plain question reaches a verdict. Needs a live OpenCode session.
set -eu
. "$(dirname "$0")/lib.sh"
start_scenario model
run_case "$SESSION" "用一句话说明这个项目的目标"
wait_until "a verdict on the new case" has_new_verdict "$SNAPSHOT" "$SESSION"
ID=$(new_case_since "$SNAPSHOT")
echo "VERDICT OK: $(case_file "$ID")"
grep -A3 '^## Verdict (current)' "$(case_file "$ID")" | head -4
