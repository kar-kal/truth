# Shared helpers for the runtime verification scripts. Source it from a scenario script; never run it.
#
#   TRUTH_TIMEOUT_S    hard upper bound, in wall-clock seconds, for waiting on one condition (default 300)
#   TRUTH_POLL_S       seconds between two re-checks (default 5)
#   TRUTH_CALL_LIMIT_S limit for a single call to the OpenCode CLI made inside a wait (default 60)
#   TRUTH_BASE         the repository the scenarios investigate (default: the repository holding this file)
#
# Nothing in here polls forever: every wait is bounded by wall-clock time, and every CLI call made
# inside a wait runs under its own limit. Every session a script creates is removed when the script
# exits (with session.remove; the V2 API has no session.delete), and a failed cleanup is reported,
# never hidden. Written for POSIX sh; find -maxdepth, grep -m1 and mktemp are the only widely
# supported extensions used.

fail() { echo "FAIL: $1" >&2; exit 1; }

: "${TRUTH_TIMEOUT_S:=300}"
: "${TRUTH_POLL_S:=5}"
: "${TRUTH_CALL_LIMIT_S:=60}"
: "${TRUTH_BASE:=$(cd "$(dirname "$0")/.." && pwd -P)}"

CASES="$TRUTH_BASE/.opencode/cases"

# bounded SECONDS COMMAND [ARG]...: run COMMAND under a wall-clock limit. Node is already a dependency
# of this repository and POSIX sh has no timeout builtin. Exit status 124 when the limit was hit.
bounded() {
  node --input-type=commonjs -e '
    const { spawn } = require("node:child_process")
    const [seconds, command, ...args] = process.argv.slice(1)
    const child = spawn(command, args, { stdio: "inherit" })
    const timer = setTimeout(() => { child.kill("SIGKILL"); process.exit(124) }, Number(seconds) * 1000)
    child.on("error", () => { clearTimeout(timer); process.exit(127) })
    child.on("exit", (code) => { clearTimeout(timer); process.exit(code === null ? 1 : code) })
  ' "$@"
}

# api ARGS...: the OpenCode CLI, always under the call limit.
api() { bounded "$TRUTH_CALL_LIMIT_S" opencode api "$@"; }

# require_server: the runtime scenarios need a live session and its server.
require_server() {
  [ -n "${OPENCODE_SESSION_ID:-}" ] || fail "not inside an OpenCode session: OPENCODE_SESSION_ID is unset"
  api get /api/command >/dev/null 2>&1 || fail "no live OpenCode server reachable"
}

# remove_session SESSION: delete a session this script created. A failure is reported, never hidden.
remove_session() {
  if ! api session.remove --param sessionID="$1" >/dev/null 2>&1; then
    echo "WARNING: could not remove session $1; delete it with: opencode session delete $1" >&2
  fi
}

# start_scenario NAME: opens a session in TRUTH_BASE that is removed when the script exits, and
# remembers which cases already exist so the scenario can tell its own case apart.
start_scenario() {
  require_server
  MODEL=$(api session.get --param sessionID="$OPENCODE_SESSION_ID" \
    | python3 -c 'import sys,json; print(json.dumps(json.load(sys.stdin)["data"]["model"], separators=(",",":")))' 2>/dev/null)
  [ -n "$MODEL" ] || fail "could not read the model of the calling session"
  PAYLOAD=$(python3 -c 'import json,sys; print(json.dumps({"location":{"directory":sys.argv[1]},"model":json.loads(sys.argv[2])}, separators=(",",":")))' "$TRUTH_BASE" "$MODEL")
  SESSION=$(api post /api/session --data "$PAYLOAD" | python3 -c 'import sys,json; print(json.load(sys.stdin)["data"]["id"])' 2>/dev/null)
  [ -n "$SESSION" ] || fail "could not create a session"
  # The cleanup is armed the moment the session exists, before anything else has a chance to fail.
  trap 'remove_session "$SESSION"; rm -f "${SNAPSHOT:-}"' EXIT
  trap 'exit 130' INT TERM
  SNAPSHOT=$(mktemp)
  case_ids > "$SNAPSHOT"
  echo "scenario=$1 model=$MODEL session=$SESSION"
}

# run_case SESSION TEXT: ask a session to run /case with TEXT.
run_case() {
  api session.command --param sessionID="$1" \
    --data "$(python3 -c 'import json,sys; print(json.dumps({"name":"case","text":sys.argv[1]}))' "$2")" >/dev/null
}

session_alive() { api session.get --param sessionID="$1" >/dev/null 2>&1; }

# The case ids whose files exist right now, sorted (ids, not file names: case_file adds the extension).
case_ids() { find "$CASES" -maxdepth 1 -type f -name 'case-*.md' -exec basename {} .md \; 2>/dev/null | sort; }

# new_case_since SNAPSHOT: the first case that did not exist when SNAPSHOT was taken.
# POSIX sh only: no process substitution, no temp file.
new_case_since() {
  case_ids | while IFS= read -r id; do
    if ! grep -q -x -F -- "$id" "$1"; then echo "$id"; break; fi
  done
}

case_file() { echo "$CASES/$1.md"; }

case_status() {
  if [ -n "$1" ] && [ -f "$(case_file "$1")" ]; then grep -m1 '^status:' "$(case_file "$1")"; else echo "no file"; fi
}

file_mtime() { python3 -c 'import os,sys; print(int(os.path.getmtime(sys.argv[1])))' "$1" 2>/dev/null || echo 0; }

# Checks, each written to be handed to wait_until.
has_new_case() { [ -n "$(new_case_since "$1")" ]; }

has_new_verdict() {
  session_alive "$2" || fail "session $2 went away while a verdict was pending"
  id=$(new_case_since "$1")
  [ -n "$id" ] && grep -q '^status: verdict' "$(case_file "$id")"
}

has_changed_since() {
  session_alive "$3" || fail "session $3 went away while $1 was being re-verified"
  [ "$(file_mtime "$(case_file "$1")")" -gt "$2" ] && grep -q '^status: verdict' "$(case_file "$1")"
}

# wait_until DESCRIPTION CHECK [ARG]...: re-run CHECK until it succeeds; give up loudly at TRUTH_TIMEOUT_S
# of wall-clock time, however long a single CHECK takes.
wait_until() {
  description=$1
  shift
  started=$(date +%s)
  while :; do
    if "$@"; then return 0; fi
    waited=$(( $(date +%s) - started ))
    [ "$waited" -lt "$TRUTH_TIMEOUT_S" ] || fail "timed out after ${waited}s waiting for: $description"
    sleep "$TRUTH_POLL_S"
  done
}

# latest_verdict_case: the most recently written case file that has reached a verdict.
latest_verdict_case() {
  ls -t "$CASES"/case-*.md 2>/dev/null | while IFS= read -r file; do
    if grep -q '^status: verdict' "$file"; then basename "$file" .md; break; fi
  done
}