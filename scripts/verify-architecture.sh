#!/bin/sh
# Runtime scenario: the engine evaluates its own architecture with evidence. Needs a live OpenCode session.
set -eu
. "$(dirname "$0")/lib.sh"
start_scenario architecture
run_case "$SESSION" "评估当前 真相 引擎的全局架构、代码鲁棒性与结构性是否优秀。请读 PLAN.md、README.md、plugin/src/index.js、references/*.md 和 scripts/*.sh；按科学方法给出证据、反证与裁决。"
wait_until "a verdict on the new case" has_new_verdict "$SNAPSHOT" "$SESSION"
ID=$(new_case_since "$SNAPSHOT")
echo "VERDICT FILE: $(case_file "$ID")"
grep -A4 '^## Verdict' "$(case_file "$ID")" | head -6
