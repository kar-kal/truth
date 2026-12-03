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
opencode api session.command --param sessionID="$SESSION" --data '{"name":"case","text":"评估当前 真相 引擎的全局架构、代码鲁棒性与结构性是否优秀。请读 PLAN.md、README.md、plugin/src/index.js、references/*.md 和 scripts/*.sh；按科学方法给出证据、反证与裁决。"}' >/dev/null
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
    grep -A4 '^## Verdict' "$LATEST" | head -6
    rm -f "$BEFORE"
    exit 0
  fi
  sleep 5
done
