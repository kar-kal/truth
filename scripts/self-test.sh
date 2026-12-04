#!/bin/sh
# A8 — the runtime scripts' self-test. Exercises the lib.sh machinery without asking a
# model anything: a stuck bounded call dies at its own limit; an impossible wait gives
# up loudly at the wall clock (and not much later); a session created the way the
# scenarios create them is removed by the cleanup path; and the script leaves no trace
# in the working tree. Needs the OpenCode CLI and a live server, like the scenarios.
# TRUTH_TIMEOUT_S and TRUTH_CALL_LIMIT_S are forced small here.
set -eu
BASE="$(cd "$(dirname "$0")/.." && pwd -P)"
TRUTH_BASE="$BASE"
TRUTH_TIMEOUT_S=2
TRUTH_POLL_S=1
TRUTH_CALL_LIMIT_S=10
export TRUTH_BASE TRUTH_TIMEOUT_S TRUTH_POLL_S TRUTH_CALL_LIMIT_S
. "$BASE/scripts/lib.sh"

pass() { echo "ok: $1"; }

# 1. bounded: a hanging command is killed at its own limit with exit 124, promptly.
t0=$(date +%s)
rc=0
bounded 1 sleep 30 >/dev/null 2>&1 || rc=$?
elapsed=$(( $(date +%s) - t0 ))
[ "$rc" -eq 124 ] || fail "bounded did not time out a hanging command (exit $rc)"
[ "$elapsed" -le 5 ] || fail "bounded took ${elapsed}s to enforce a 1s limit"
pass "a stuck bounded call times out (exit 124, ${elapsed}s)"

# 2. wait_until: an impossible check gives up loudly, at the wall clock and not much later.
# wait_until ends the scenario with fail() (exit 1) — run it in a subshell to catch that.
t0=$(date +%s)
rc=0
( wait_until "an impossible condition" [ -f "$BASE/no-such-file-should-ever-appear" ] ) >/dev/null 2>&1 || rc=$?
elapsed=$(( $(date +%s) - t0 ))
[ "$rc" -ne 0 ] || fail "wait_until succeeded on an impossible condition"
[ "$elapsed" -ge "$TRUTH_TIMEOUT_S" ] || fail "wait_until gave up early (${elapsed}s < ${TRUTH_TIMEOUT_S}s)"
[ "$elapsed" -le $(( TRUTH_TIMEOUT_S + TRUTH_POLL_S + 2 )) ] || fail "wait_until overshot (${elapsed}s)"
pass "an impossible wait gives up at the wall clock (${elapsed}s)"

# 3. session cleanup: a session created the way the scenarios create one is removed.
require_server
PAYLOAD=$(printf '{"location":{"directory":"%s"}}' "$BASE")
REPLY=$(api post /api/session --data "$PAYLOAD")
SESSION=$(printf '%s' "$REPLY" | python3 -c 'import sys,json; print(json.load(sys.stdin)["data"]["id"])')
[ -n "$SESSION" ] || fail "could not create a probe session"
session_alive "$SESSION" || fail "the probe session is not alive right after creation"
remove_session "$SESSION"
if session_alive "$SESSION"; then fail "the probe session survived its cleanup"; fi
pass "a created session is removed by the cleanup path"

# 4. no trace in the working tree.
dirty=$(git -C "$BASE" status --porcelain | head -5)
[ -z "$dirty" ] || fail "the working tree is dirty after the self-test: $dirty"
pass "git status --porcelain is empty"

echo "SELF-TEST OK"
