# Verification

What has been run, what it proves, and what remains outside the mechanical core.

## Local verification

```sh
sh scripts/verify.sh
```

The script runs:

1. `node --test plugin/test/*.test.js` — 39 tests: core logic, adapters, registration
   contracts and architecture guards;
2. `node scripts/smoke.mjs` — a full case through the real registration, from empty
   ledger to `FOUND`;
3. `sh scripts/install-test.sh` — install, idempotent re-install, piped install,
   clone install, and uninstall against a throwaway home.

The installed copy is runtime-only: no `plugin/test`, no development scripts, no
`.git`, no `.opencode` config.

Individual commands: `cd plugin && npm test`, `node scripts/smoke.mjs`,
`sh scripts/install-test.sh`.

## CI

`.github/workflows/verify.yml` runs `sh scripts/verify.sh` on Ubuntu with Node 22 for
every push and pull request.

As of 2026-12-04, the final main-branch runs were:

| Version | Run | Result |
| --- | --- | --- |
| v2.4 proof artifacts | `47334903662` | success |
| v2.3 intent and depth | `47330724585` | success |
| v2.2.1 version metadata | `47324294016` | success |
| v2.2 surface deletion | `47322792663` | success |
| v2.1 theory predicates | `47320936874` | success |

## Runtime acceptance

Performed on OpenCode v2.4.4.

### v2.0: reviewer identity and the overrule exit

Case `case-20261204-75bf1a`, snapshot
[`runtime-acceptance-case-20261204-75bf1a.md`](runtime-acceptance-case-20261204-75bf1a.md).

- A real `truth-skeptic` subagent recorded a support review with verified provenance,
  a confirmed replication and the current K; the case reached `FOUND`.
- A real `truth-advocate` recorded a partial challenge; the case became `CONTESTED`.
- `/case overrule` recorded a human ruling on that specific review and the case returned
  to `FOUND`; the review was not deleted.
- A main-model call to `truth_peer_review` was rejected: `only independent reviewer
  subagents may record peer review; got build`.

That snapshot predates the tier rule; it is retained as a v2.0 record and is not
re-derived as `FOUND` under v2.1+.

### v2.1: tier and prediction order

Case `case-20261204-b841c5`, snapshot
[`runtime-acceptance-case-20261204-b841c5.md`](runtime-acceptance-case-20261204-b841c5.md).

- Evidence was recorded as `L1`; the hypothesis preceded the evidence; the derived
  status was `FOUND` after a real reviewer in a different session recorded support.
- The review's replication is `declared`: the ledger checked shape and K binding, not a
  replay of the reviewer's session.
- The platform did not expose a model id; provenance recorded `model: null` rather than
  guessing.

### v2.2

Surface deletion only: no tool, command, condition or runtime behavior changed. The
v2.1 acceptance case still derives `FOUND`. v2.2.1 only aligned
`plugin/package.json` with the release tag.

### v2.3

UX-only change: one investigation entry, depth proposed by the model and confirmed by
the user, and `/case verify` retired. The ledger, tools, conditions and K are unchanged.
Prompt regression tests cover the depth gate; the v2.1 acceptance case still derives
`FOUND`.

### v2.4: proof artifacts and replayed replication

Case `case-20261204-80fa5f`, snapshot
[`runtime-acceptance-case-20261204-80fa5f.md`](runtime-acceptance-case-20261204-80fa5f.md).

- Evidence carried a `file` artifact for `plugin/package.json` with a verified SHA-256.
- A real `truth-skeptic` recorded support with a `replay` whose `outputRef` was the same
  local file. The engine hashed the replay output, filled `outputSha256`, and matched it
  against the recorded artifact; `check` became `replayed`.
- The case reached `FOUND` with all eight conditions true.
- This is a file replay, not an arbitrary script execution: the engine verifies hashes,
  it does not run the reviewer's command.

The v2.1/v2.3 snapshots predate the replay requirement and remain historical records.

## What is not verified

- Reviewer cognition: separate sessions and roles do not prove independent judgment.
  Same-family models can share blind spots.
- Replication execution: `replication.check` remains `declared`; the reviewer's session
  transcript is not replayed.
- Consent: the engine records the human's decision; it does not intercept the external
  action.
- Multi-user or multi-machine concurrency beyond the per-case lock and stale-lease
  reaping.
- v1 migration: legacy files are skipped, not converted.

## Reproducing a runtime case

1. Install and restart OpenCode.
2. Run `/case <question>`.
3. Record classification, hypothesis, evidence (`tier` required), counterexample,
   verdict and start both reviewers.
4. End the turn; when the reviewer results arrive, compare and re-verdict if needed.
5. Run `/case show <caseID>` to see the derived status, missing conditions, chain and K.

`.opencode/cases` is user data and is git-ignored; only the snapshots under `docs/` are
committed.
