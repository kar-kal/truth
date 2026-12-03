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
opencode api session.command --param sessionID="$SESSION" --data '{"name":"case","text":"用一句话说明这个项目的目标"}' >/dev/null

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
    rm -f "$BEFORE"
    echo "VERDICT OK: $LATEST"
    grep -A2 '^## Verdict' "$LATEST" | head -3
    opencode api session.delete --param sessionID="$SESSION" >/dev/null 2>&1 || true
    exit 0
  fi
  sleep 5
done

AFTER=$(mktemp)
find "$BASE/.opencode/cases" -type f -name 'case-*.md' -exec basename {} \; 2>/dev/null | sort > "$AFTER"
echo "DEBUG new cases:" >&2
for id in $(comm -13 "$BEFORE" "$AFTER"); do
  echo "  $id: $(grep -m1 '^status:' "$BASE/.opencode/cases/$id.md" 2>/dev/null || echo NOFILE)" >&2
done
rm -f "$AFTER" "$BEFORE"
