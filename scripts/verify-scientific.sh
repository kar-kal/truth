#!/bin/sh
# Runtime scenario: a question is answered with the full scientific method. Needs a live OpenCode session.
set -eu
. "$(dirname "$0")/lib.sh"
start_scenario scientific
run_case "$SESSION" "请用完整科学方法查明：当前仓库位于哪个分支？必须记录可检验假设、IF-THEN 预测、对照测试、独立复现；同行评议必须由 truth-skeptic 或 truth-advocate 子代理启动并记录，主模型不得自己写。"
wait_until "a verdict on the new case" has_new_verdict "$SNAPSHOT" "$SESSION"
ID=$(new_case_since "$SNAPSHOT")
FILE=$(case_file "$ID")
echo "VERDICT FILE: $FILE"
grep -q '^## Scientific Method' "$FILE" || fail "no Scientific Method section"
grep -q '^hypothesis:' "$FILE" || fail "no hypothesis"
grep -q '^prediction:' "$FILE" || fail "no prediction"
grep -q '^## Replication' "$FILE" || fail "no replication"
grep -q '^## Peer Review' "$FILE" || fail "no peer review"
grep -q -E '^- (truth-skeptic|truth-advocate):' "$FILE" || fail "peer review not from reviewer subagent"
echo "SCIENTIFIC METHOD OK"
grep -A6 '^## Scientific Method' "$FILE" | head -7
