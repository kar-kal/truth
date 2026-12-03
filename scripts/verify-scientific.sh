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
opencode api session.command --param sessionID="$SESSION" --data '{"name":"case","text":"请用完整科学方法查明：当前仓库位于哪个分支？必须记录可检验假设、IF-THEN 预测、对照测试、独立复现；同行评议必须由 truth-skeptic 或 truth-advocate 子代理启动并记录，主模型不得自己写。"}' >/dev/null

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
    grep -q '^## Scientific Method' "$LATEST" || { echo "FAIL: no Scientific Method section" >&2; exit 1; }
    grep -q '^hypothesis:' "$LATEST" || { echo "FAIL: no hypothesis" >&2; exit 1; }
    grep -q '^prediction:' "$LATEST" || { echo "FAIL: no prediction" >&2; exit 1; }
    grep -q '^## Replication' "$LATEST" || { echo "FAIL: no replication" >&2; exit 1; }
    grep -q '^## Peer Review' "$LATEST" || { echo "FAIL: no peer review" >&2; exit 1; }
    grep -q -E '^- (truth-skeptic|truth-advocate):' "$LATEST" || { echo "FAIL: peer review not from reviewer subagent" >&2; exit 1; }
    echo "SCIENTIFIC METHOD OK"
    grep -A6 '^## Scientific Method' "$LATEST" | head -7
    rm -f "$BEFORE"
    exit 0
  fi
  sleep 5
done

