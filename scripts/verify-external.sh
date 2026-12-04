#!/bin/sh
# Runtime scenario: a claim outside the repository cites the web. Needs a live OpenCode session.
set -eu
. "$(dirname "$0")/lib.sh"
start_scenario external
run_case "$SESSION" "请用外部官方文档核验：OpenCode V2 TUI 的默认 leader 键是什么？必须记录 web 来源 URL 和 accessedAt。"
wait_until "a verdict on the new case" has_new_verdict "$SNAPSHOT" "$SESSION"
ID=$(new_case_since "$SNAPSHOT")
FILE=$(case_file "$ID")
echo "VERDICT FILE: $FILE"
grep -q 'https://' "$FILE" || fail "no web evidence"
grep -q 'accessed=' "$FILE" || fail "no accessedAt (the evidence must carry accessedAt)"
echo "EXTERNAL VERIFICATION OK"
grep 'https://' "$FILE" | head -3
