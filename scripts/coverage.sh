#!/bin/sh
# A9/D13 — per-module coverage via the node test runner's built-in instrumentation.
# Zero dependencies. No threshold and no CI gate (D13): this is the measuring stick,
# run by hand when someone wants the numbers.
set -eu
BASE="$(cd "$(dirname "$0")/.." && pwd -P)"
cd "$BASE/plugin"
exec node --test --experimental-test-coverage "test/**/*.test.js"
