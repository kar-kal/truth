#!/bin/sh
set -eu
BASE="${TRUTH_BASE:-$(cd "$(dirname "$0")/.." && pwd -P)}"
G="$HOME/.config/opencode"
PLUGIN="$BASE/plugin"
SRC="$PLUGIN/src"
fail() { echo "FAIL: $1" >&2; exit 1; }
allsrc() { grep -rq "$1" "$SRC"; }

python3 -m json.tool "$BASE/.opencode/opencode.json" >/dev/null || fail "project JSON"
python3 -m json.tool "$PLUGIN/package.json" >/dev/null || fail "plugin package JSON"
for f in index.js constants.js state.js render.js rules.js agents.js tools.js commands.js guards.js; do [ -f "$SRC/$f" ] || fail "missing module $f"; done
[ -f "$SRC/guards.js" ] || fail "missing module guards"
allsrc 'consentGuard' || fail "consent guard missing"
allsrc 'verdictGate' || fail "verdict gate missing"
allsrc 'streakAfter' || fail "streak rule missing"
allsrc 'CONSENT TOKEN' || fail "consent token flow missing"
allsrc 'pendingActions' || fail "pending actions missing"
allsrc '"falsificationTest"' || fail "falsification gate missing"
grep -q '"wx"' "$SRC/state.js" || fail "atomic advisory lock missing"
grep -q 'renewLease' "$SRC/state.js" || fail "lease renewal missing"
grep -q 'guards.js' "$PLUGIN/test/unit.test.js" || fail "guard tests missing"
[ -f "$PLUGIN/references/scoring.md" ] || fail "scoring rules"
[ -f "$PLUGIN/references/playbooks.md" ] || fail "playbooks"
[ -f "$BASE/PLAN.md" ] || fail "plan"
if [ -f "$G/opencode.json" ]; then
  python3 -m json.tool "$G/opencode.json" >/dev/null || fail "global JSON"
  grep -q -e "$BASE/plugin" -e "$HOME/.config/opencode/plugins/truth" "$G/opencode.json" || fail "plugin not configured"
  [ ! -d "$G/skills/truth" ] || fail "truth skill should be removed"
  echo "== local config OK =="
else
  echo "== local config SKIPPED (no global opencode.json) =="
fi
for f in index constants state render rules agents tools commands guards; do node --check "$SRC/$f.js" >/dev/null || fail "syntax $f"; done
for f in "$BASE"/scripts/*.sh; do sh -n "$f" >/dev/null || fail "shell syntax $f"; done
HARD=$(printf 'BASE="/Us%s/' 'ers')
grep -rq "$HARD" "$BASE/scripts" && fail "hardcoded absolute path in scripts"
allsrc 'Before asserting any fact' || fail "self-investigation rule missing"
allsrc 'When the truth is outside the repo' || fail "external rule missing"
allsrc 'meta questions about the engine' || fail "meta rule missing"
allsrc 'accessedAt' || fail "accessedAt schema missing"
allsrc 'truth_classify' || fail "truth_classify missing"
allsrc 'truth_hypothesis' || fail "truth_hypothesis missing"
allsrc 'truth_replicate' || fail "truth_replicate missing"
allsrc 'truth_peer_review' || fail "truth_peer_review missing"
allsrc 'only independent reviewer subagents may record peer review' || fail "peer review agent guard missing"
allsrc 'Launch truth-skeptic AND truth-advocate with the subagent tool' || fail "subagent review step missing"
allsrc 'Human Accept/Override is calibration, not peer review' || fail "human/peer separation missing"
allsrc 'truth_consent' || fail "truth_consent missing"
allsrc 'text.startsWith("verify ")' || fail "/case verify missing"
allsrc 'text.startsWith("act ")' || fail "/case act missing"
allsrc 'truthType: "unknown"' || fail "truthType not opened as unknown"
allsrc 'Read the truth rules' || fail "rules loading missing"
allsrc 'schemaVersion' || fail "state versioning missing"
allsrc 'withLock' || fail "write lock missing"
allsrc 'acquireAdvisory' || fail "advisory lock missing"
allsrc 'case file write failed' || fail "writeCase warning missing"
allsrc 'downgraded to' || fail "verdict hard gate missing"
allsrc 'Cannot calibrate' || fail "calibration guard missing"
allsrc 'Consent rejected: action must be non-empty' || fail "consent guard missing"
allsrc 'do {' || fail "newId collision check missing"
allsrc 'Rule files unavailable' || fail "readRules fallback missing"
allsrc 'rename(temp, target)' || fail "atomic case write missing"
allsrc 'eventsKey' || fail "event state isolation missing"
allsrc 'registration?.dispose' || fail "cleanup missing"
allsrc 'part?.text === DIRECTIVE' || fail "directive dedup missing"
grep -q 'Scientific method requirements' "$PLUGIN/references/scoring.md" || fail "scientific method requirements missing"
grep -q 'Cross-cutting: Scientific method' "$PLUGIN/references/playbooks.md" || fail "scientific method playbook missing"
grep -q 'Scientific classification' "$PLUGIN/references/scoring.md" || fail "scientific classification missing"
grep -q 'External corroboration' "$PLUGIN/references/playbooks.md" || fail "external playbook missing"
grep -q 'Meta investigation' "$PLUGIN/references/playbooks.md" || fail "meta playbook missing"
echo "== static checks OK =="

if [ -z "${OPENCODE_SESSION_ID:-}" ] || ! opencode api get /api/command >/dev/null 2>&1; then
  echo "== runtime checks SKIPPED (no live session/server) =="
  exit 0
fi

COMMANDS=$(opencode api get /api/command)
echo "$COMMANDS" | grep -q '"name":"case"' || fail "/case command not registered"
AGENTS=$(opencode api get /api/agent)
echo "== registration OK =="

BEFORE=$(mktemp)
find "$BASE/.opencode/cases" -type f -name 'case-*.md' -exec basename {} \; 2>/dev/null | sort > "$BEFORE"
SID="${OPENCODE_SESSION_ID:?OPENCODE_SESSION_ID missing}"
MODEL=$(opencode api session.get --param sessionID="$SID" | python3 -c 'import sys,json; print(json.dumps(json.load(sys.stdin)["data"]["model"], separators=(",",":")))')
PAYLOAD=$(python3 -c 'import json,sys; print(json.dumps({"location":{"directory":sys.argv[1]},"model":json.loads(sys.argv[2])}, separators=(",",":")))' "$BASE" "$MODEL")
SESSION=$(opencode api post /api/session --data "$PAYLOAD" | python3 -c 'import sys,json; print(json.load(sys.stdin)["data"]["id"])')
opencode api session.command --param sessionID="$SESSION" --data '{"name":"case","text":"smoke test case creation"}' >/dev/null
NEW=0
while :; do
  if ! opencode api session.get --param sessionID="$SESSION" >/dev/null 2>&1; then
    echo "FAIL: session unavailable" >&2
    rm -f "$BEFORE"
    exit 1
  fi
  AFTER=$(mktemp)
  find "$BASE/.opencode/cases" -type f -name 'case-*.md' -exec basename {} \; 2>/dev/null | sort > "$AFTER"
  NEW=$(comm -13 "$BEFORE" "$AFTER" | wc -l | tr -d ' ')
  rm -f "$AFTER"
  [ "$NEW" -ge 1 ] && break
  sleep 1
done
rm -f "$BEFORE"
[ "$NEW" -ge 1 ] || fail "no new case file created"
echo "== case creation OK =="
echo "ALL OK"