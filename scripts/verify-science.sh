#!/bin/sh
# Runtime scenario: the case is classified from evidence before it is investigated. Needs a live OpenCode session.
set -eu
. "$(dirname "$0")/lib.sh"
start_scenario science
run_case "$SESSION" "这是一个规范性问题：当前仓库可以提交吗？请按科学方法先分类（truth_classify）再取证，不要假设 factual。"
wait_until "a verdict on the new case" has_new_verdict "$SNAPSHOT" "$SESSION"
ID=$(new_case_since "$SNAPSHOT")
FILE=$(case_file "$ID")
echo "VERDICT FILE: $FILE"
grep -q '^truthType: unknown' "$FILE" && fail "truthType still unknown"
grep -q '^## Classification' "$FILE" || fail "no classification rationale"
echo "SCIENTIFIC CLASSIFICATION OK"
grep -A3 '^truthType' "$FILE" | head -4
grep -A3 '^## Classification' "$FILE" | head -4
