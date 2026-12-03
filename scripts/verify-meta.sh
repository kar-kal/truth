#!/bin/sh
set -eu

BASE="${TRUTH_BASE:-$(cd "$(dirname "$0")/.." && pwd -P)}"
SID="${OPENCODE_SESSION_ID:?OPENCODE_SESSION_ID missing}"

MODEL=$(opencode api session.get --param sessionID="$SID" | python3 -c 'import sys,json; print(json.dumps(json.load(sys.stdin)["data"]["model"], separators=(",",":")))')
PAYLOAD=$(python3 -c 'import json,sys; print(json.dumps({"location":{"directory":sys.argv[1]},"model":json.loads(sys.argv[2])}, separators=(",",":")))' "$BASE" "$MODEL")
SESSION=$(opencode api post /api/session --data "$PAYLOAD" | python3 -c 'import sys,json; print(json.load(sys.stdin)["data"]["id"])')

echo "model=$MODEL"
echo "session=$SESSION"

BEFORE=$(mktemp)
find "$BASE/.opencode/cases" -type f -name 'case-*.md' -exec basename {} \; 2>/dev/null | sort > "$BEFORE"
opencode api session.command --param sessionID="$SESSION" --data '{"name":"case","text":"真相 skill 是否在默认 /case 流程中被加载？请查注册状态、日志和实际 tool calls，不要只翻文档。"}' >/dev/null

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
    grep -q -E 'api|log|tool|execute' "$LATEST" || { rm -f "$BEFORE"; echo "FAIL: no runtime evidence" >&2; exit 1; }
    grep -q -E '^status: (FOUND|PROBABLE)' "$LATEST" || { rm -f "$BEFORE"; echo "FAIL: verdict not supported" >&2; exit 1; }
    grep -q -E 'peer review|truth-skeptic|truth-advocate' "$LATEST" || { rm -f "$BEFORE"; echo "FAIL: no peer-review accounting" >&2; exit 1; }
    rm -f "$BEFORE"
    echo "META VERDICT OK"
    grep -A2 '^## Verdict' "$LATEST" | head -3
    exit 0
  fi
  sleep 5
done

rm -f "$BEFORE"
