#!/bin/sh
# Runtime scenario: /case verify on an existing case records a review from each reviewer.
# TRUTH_REVERIFY_CASE selects the case; by default it is the most recently adjudicated one.
# Needs a live OpenCode session.
set -eu
. "$(dirname "$0")/lib.sh"
start_scenario reverify
CASE=${TRUTH_REVERIFY_CASE:-$(latest_verdict_case)}
[ -n "$CASE" ] || fail "no adjudicated case to re-verify; set TRUTH_REVERIFY_CASE"
# The review budget is per (role, content key): a case whose reviewers already spent
# their two reviews cannot gain more at the same key. The scenario plays the human and
# runs the healing command first — /case rereview zeroes the budget at the current key
# and re-anchors the chain.
run_case "$SESSION" "rereview $CASE"
BEFORE=$(file_mtime "$(case_file "$CASE")")
run_case "$SESSION" "verify $CASE"
wait_until "$CASE to be re-verified (a case the plugin no longer lists answers Unknown case and never changes)" \
  has_changed_since "$CASE" "$BEFORE" "$SESSION"
grep -q -E '^- R[0-9]+ truth-skeptic:' "$(case_file "$CASE")" || fail "no skeptic review"
grep -q -E '^- R[0-9]+ truth-advocate:' "$(case_file "$CASE")" || fail "no advocate review"
echo "VERIFY OK: $CASE re-verified"
grep -E '^(Derived status|Content key K):' "$(case_file "$CASE")" | tail -2
