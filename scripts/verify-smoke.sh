#!/bin/sh
# Runtime scenario: /case creates a case file, end to end. Needs a live OpenCode session.
set -eu
. "$(dirname "$0")/lib.sh"
start_scenario smoke
run_case "$SESSION" "smoke test case creation"
wait_until "a new case file" has_new_case "$SNAPSHOT"
echo "case creation OK: $(case_file "$(new_case_since "$SNAPSHOT")")"
