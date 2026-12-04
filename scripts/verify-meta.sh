#!/bin/sh
# Runtime scenario: a question about the engine itself is answered from runtime evidence. Needs a live OpenCode session.
set -eu
. "$(dirname "$0")/lib.sh"
start_scenario meta
run_case "$SESSION" "真相 skill 是否在默认 /case 流程中被加载？请查注册状态、日志和实际 tool calls，不要只翻文档。"
wait_until "a verdict on the new case" has_new_verdict "$SNAPSHOT" "$SESSION"
wait_until "peer reviews on the new case" has_peer_reviews "$SNAPSHOT" "$SESSION"
ID=$(new_case_since "$SNAPSHOT")
FILE=$(case_file "$ID")
echo "VERDICT FILE: $FILE"
grep -q -E 'api|log|tool|execute' "$FILE" || fail "no runtime evidence"
grep -q -E '"status":"(FOUND|PROBABLE)"' "$FILE" || fail "verdict not supported"
grep -q -E 'peer review|truth-skeptic|truth-advocate' "$FILE" || fail "no peer-review accounting"
echo "META VERDICT OK"
grep -A3 '^## Verdict (current)' "$FILE" | head -4
