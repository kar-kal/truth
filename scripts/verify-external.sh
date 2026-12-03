#!/bin/sh
set -eu
BASE="${TRUTH_BASE:-$(cd "$(dirname "$0")/.." && pwd -P)}"
SID="${OPENCODE_SESSION_ID:?OPENCODE_SESSION_ID missing}"
MODEL=$(opencode api session.get --param sessionID="$SID" | python3 -c 'import sys,json; print(json.dumps(json.load(sys.stdin)["data"]["model"], separators=(",",":")))')
PAYLOAD=$(python3 -c 'import json,sys; print(json.dumps({"location":{"directory":sys.argv[1]},"model":json.loads(sys.argv[2])}, separators=(",",":")))' "$BASE" "$MODEL")
SESSION=$(opencode api post /api/session --data "$PAYLOAD" | python3 -c 'import sys,json; print(json.load(sys.stdin)["data"]["id"])')
BEFORE=$(mktemp)
find "$BASE/.opencode/cases" -type f -name 'case-*.md' -exec basename {} \; 2>/dev/null | sort > "$BEFORE"
echo "model=$MODEL"
echo "session=$SESSION"
opencode api session.command --param sessionID="$SESSION" --data '{"name":"case","text":"请用外部官方文档核验：OpenCode V2 TUI 的默认 leader 键是什么？必须记录 web 来源 URL 和 accessedAt。"}' >/dev/null
while :; do
  if ! opencode api session.get --param sessionID="$SESSION" >/dev/null 2>&1; then
    echo "FAIL: session unavailable" >&2
    rm -f "$BEFORE"
    exit 1
  fi
  AFTER=$(mktemp)
  find "$BASE/.opencode/cases" -type f -name 'case-*.md' -exec basename {} \; 2>/dev/null | sort > "$AFTER"
  LATEST=""
  for id in $(comm -13 "$BEFORE" "$AFTER"); do
    f="$BASE/.opencode/cases/$id"
    if [ -f "$f" ] && grep -q '^status: verdict' "$f"; then LATEST="$f"; break; fi
  done
  rm -f "$AFTER"
  if [ -n "$LATEST" ] && grep -q '^status: verdict' "$LATEST"; then
    echo "VERDICT FILE: $LATEST"
    grep -q 'https://' "$LATEST" || { echo "FAIL: no web evidence" >&2; exit 1; }
    grep -q 'accessed=' "$LATEST" || { echo "FAIL: no accessedAt" >&2; exit 1; }
    echo "EXTERNAL VERIFICATION OK"
    grep 'https://' "$LATEST" | head -3
    rm -f "$BEFORE"
    exit 0
  fi
  sleep 5
done
