#!/bin/sh
set -eu
BASE="${TRUTH_BASE:-$(cd "$(dirname "$0")/.." && pwd -P)}"
SID="${OPENCODE_SESSION_ID:?OPENCODE_SESSION_ID missing}"
MODEL=$(opencode api session.get --param sessionID="$SID" | python3 -c 'import sys,json; print(json.dumps(json.load(sys.stdin)["data"]["model"], separators=(",",":")))')
PAYLOAD=$(python3 -c 'import json,sys; print(json.dumps({"location":{"directory":sys.argv[1]},"model":json.loads(sys.argv[2])}, separators=(",",":")))' "$BASE" "$MODEL")
SESSION=$(opencode api post /api/session --data "$PAYLOAD" | python3 -c 'import sys,json; print(json.load(sys.stdin)["data"]["id"])')
CASE=case-20261203-qrwur
F="$BASE/.opencode/cases/$CASE.md"
BEFORE=$(python3 -c 'import os,sys; print(int(os.path.getmtime(sys.argv[1])))' "$F")
echo "model=$MODEL"
echo "session=$SESSION"
opencode api session.command --param sessionID="$SESSION" --data '{"name":"case","text":"verify '"$CASE"'"}' >/dev/null
while :; do
  if ! opencode api session.get --param sessionID="$SESSION" >/dev/null 2>&1; then
    echo "FAIL: session unavailable" >&2
    exit 1
  fi
  NOW=$(python3 -c 'import os,sys; print(int(os.path.getmtime(sys.argv[1])))' "$F" 2>/dev/null || echo 0)
  if [ "$NOW" -gt "$BEFORE" ] && grep -q '^status: verdict' "$F"; then
    echo "VERIFY OK: $CASE re-verified"
    grep -E '^status:' "$F" | tail -2
    grep -q -- '^- truth-skeptic:' "$F" || { echo "FAIL: no skeptic review" >&2; exit 1; }
    grep -q -- '^- truth-advocate:' "$F" || { echo "FAIL: no advocate review" >&2; exit 1; }
    exit 0
  fi
  sleep 5
done
