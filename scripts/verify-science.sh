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
opencode api session.command --param sessionID="$SESSION" --data '{"name":"case","text":"这是一个规范性问题：当前仓库可以提交吗？请按科学方法先分类（truth_classify）再取证，不要假设 factual。"}' >/dev/null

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
    grep -q '^truthType: unknown' "$LATEST" && { rm -f "$BEFORE"; echo "FAIL: truthType still unknown" >&2; exit 1; }
    grep -q '^## Classification' "$LATEST" || { rm -f "$BEFORE"; echo "FAIL: no classification rationale" >&2; exit 1; }
    rm -f "$BEFORE"
    echo "SCIENTIFIC CLASSIFICATION OK"
    grep -A3 '^truthType' "$LATEST" | head -4
    grep -A3 '^## Classification' "$LATEST" | head -4
    exit 0
  fi
  sleep 5
done

rm -f "$BEFORE"
