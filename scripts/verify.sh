#!/bin/sh
# The full local verification: unit/contract tests, then an end-to-end ledger smoke run.
set -eu
cd "$(dirname "$0")/.."
node --test plugin/test/*.test.js
node scripts/smoke.mjs
sh scripts/install-test.sh
echo "VERIFY OK"
