# Truth engine

A truth engine for coding sessions: a claim enters as a case, is attacked with
counterexamples, replicated, reviewed by independent subagents, and only then earns
`FOUND`. The engine is a ledger, not a chat prompt. The model records facts; the ledger
derives the status and names exactly what is missing.

This is the v2.2 surface-deletion follow-up of the v2 clean-room rebuild. v2 removed
the v1 code and the second state calculation; v2.1 tightened the theory into three
predicates and two tables; v2.2 removes the last orchestration duplication and moves
presentation out of the core, without adding tools or commands. The v1 implementation is sealed at git tag
`v1-archive`; v2 shares the policy documents but none of v1's source.

## Quick start

```sh
# from a checkout
sh install.sh

# or from the public repository
curl -fsSL https://raw.githubusercontent.com/kar-kal/truth/main/install.sh | sh
```

Restart OpenCode, then:

```
/case does this repository define a stable plugin entry point?
```

The command creates a case file and sends an investigation procedure. The model records
entries with the `truth_*` tools. Reviewers run as `truth-skeptic` and
`truth-advocate` subagents.

Uninstall:

```sh
sh uninstall.sh
```

`TRUTH_HOME`, `OPENCODE_CONFIG`, `TRUTH_REPO`, `TRUTH_REF`, and `TRUTH_SRC` override
the install location, config file, repository, pinned ref, and local source.

## What the engine guarantees

| Guarantee | Mechanism |
| --- | --- |
| The status cannot be dictated | The tool records a requested status; the policy ladder derives the actual one and lists missing conditions |
| Content changes invalidate reviews | Every entry that supports the verdict enters the content key K; a review binds to K and a stale review is rejected |
| Evidence cannot be silently forgotten | Every append is hash-chained to the previous row; the head is anchored in platform storage; a mismatch caps the result at `PROBABLE` |
| Evidence has a recorded grade | Every evidence entry carries `tier: L1|L2|L3|L4`; factual/causal/predictive/operational cases need at least one L1/L2 source |
| Prediction precedes evidence | The latest hypothesis must be recorded before every evidence entry (ledger order), and its prediction outcome must be `confirmed` |
| A reviewer must be a reviewer | `truth_peer_review` fails closed unless the calling agent is `truth-skeptic` or `truth-advocate`; reviewers may call no other truth tool |
| Review is session-independent | Conditions 3 and 5 require the review session to differ from the verdict session; model lineage is recorded when the platform exposes it |
| Fabricated resolutions fail | A `withstood` counterexample must name an existing `survives` entry |
| Review spam is bounded | Two reviews per role per content key, checked in the ledger |
| A stuck case has a human exit | `reanchor`, `waive`, `budget reset`, `overrule`, `rollback`; every command is appended with its reason |
| External actions are not smuggled into a verdict | `/case act` mints a token; `truth_consent` records the human's decision against it |

## How a task becomes a status

```
/case question
   │
   ├─ classify ─ hypothesis + prediction + test design
   ├─ evidence ─ counterexample ─ replication
   ├─ verdict (requested status + predictionOutcome)
   ├─ reviewers (truth-skeptic, truth-advocate) ── peer reviews bound to K
   └─ derive: INSUFFICIENT · CONTESTED · PROBABLE · FOUND
```

The derivation is total: every well-formed ledger yields exactly one of the four
statuses, and every condition that is unmet is named. See
[`references/scoring.md`](references/scoring.md).

## The commands

| Command | Effect |
| --- | --- |
| `/case <question>` | open a case, anchor a fresh chain, send the investigation procedure |
| `/case ledger [query]` | list cases, optionally filtered by question or current claim |
| `/case rules` | print the rulebook and playbooks |
| `/case show <caseID>` | render status, missing conditions, chain state, K and entries |
| `/case verify <caseID>` | start both reviewers on the current K |
| `/case act <caseID> <action>` | request consent for an external action |
| `/case rereview <caseID>` | waive unverified/legacy entries, reset the budget, re-anchor |
| `/case reanchor <caseID>` | re-anchor the chain after a human-verified edit |
| `/case waive <caseID> <entryID>...` | waive unverified or legacy entries |
| `/case budget reset <caseID>` | reset the review budget for the current K |
| `/case overrule <caseID> <reviewID> <reason>` | human ruling on one review; history is kept |
| `/case rollback <caseID> <verdictID>` | make a prior verdict current again |

## The tools

`truth_classify`, `truth_hypothesis`, `truth_evidence`, `truth_falsify`,
`truth_replicate`, `truth_verdict`, `truth_peer_review`, `truth_calibrate`,
`truth_consent`.

Three fields carry the scientific method into the ledger:

- `truth_hypothesis` requires an IF-THEN `prediction` and a read-only `testDesign`.
- `truth_evidence` requires `tier: L1|L2|L3|L4`. A verified tool call is not a grade;
  the source tier is its own claim and is recorded as such.
- `truth_verdict` requires `predictionOutcome: confirmed | refuted | revised`.
  `FOUND` condition 2 accepts only `confirmed`; `refuted` forces `CONTESTED`.

## Architecture

```
plugin/src/
  core/          pure domain: schema · chain · journal · projection · policy · ledger
                 grammar · config · constants · roles
  adapters/      casestore (locks, chain head, atomic writes, legacy detection)
                 render · rules
  registration/  provenance · tools · commands · cases · presenter · agents · index
```

- **One schema** defines every entry shape, which fields enter K, and validation.
- **One command table** defines every verb; grammar, help, constants and the ledger schema
  derive from it.
- **One projection** computes the current view: current hypothesis and verdict, evidence,
  counterexamples, challenges, waivers, budget, K, hypothesis/evidence order. No consumer
  recomputes it.
- **One policy table** evaluates the eight conditions and the ladder.
- **One presenter** speaks for tool replies, the ledger and `/case show`.
- **Derived views are never written into the case file.** `/case show` renders them on
  demand, so they cannot go stale.

### Case file format

```
{"truth":"v2","id":"case-YYYYMMDD-xxxxxx","question":"…","createdAt":"…"}
{"e":{"id":"L1","kind":"classification",…},"h":"<hash>"}
{"e":{"id":"H1","kind":"hypothesis",…},"h":"<hash>"}
…
```

One header line, then one row per entry. Each row hash covers the entry and the previous
hash. The chain head and count are anchored in OpenCode storage under a v2 namespace.
v1 case files are detected, reported as legacy, and skipped; they are never migrated
automatically.

## Verification

```sh
sh scripts/verify.sh
```

Runs 36 unit/contract/architecture tests, an end-to-end ledger smoke run, and an
install/uninstall test against a throwaway home. The same script runs in CI
(`.github/workflows/verify.yml`). The installed footprint is runtime only: tests and
development scripts are not copied.

Runtime acceptance performed on OpenCode v2.4.4 (2026-12-04):

- v2.0: `case-20261204-75bf1a` reached `FOUND` with a real `truth-skeptic` subagent;
  a real `truth-advocate` partial challenge moved it to `CONTESTED`; `/case overrule`
  restored `FOUND` without deleting the review; a main-model `truth_peer_review` was
  rejected (`got build`). That snapshot predates the tier rule and is retained as a
  v2.0 record.
- v2.1: `case-20261204-b841c5` reached `FOUND` with L1 evidence, the hypothesis recorded
  before evidence, and a real reviewer in a different session; the review's replication
  is `declared`, and the platform did not expose a model id (`null`, not guessed).

v2.2 changes no runtime behavior; the v2.1 case remains the current runtime acceptance.
Snapshots are committed at
`docs/runtime-acceptance-case-20261204-75bf1a.md` and
`docs/runtime-acceptance-case-20261204-b841c5.md`; live files remain in the user's
`.opencode/cases` directory.

## Known limits

- **Reviewer independence is institutional, not cognitive.** Reviewers are separate
  subagent roles, sessions and permissions, but they can use the same model family and
  therefore share blind spots. Model lineage is recorded when the platform exposes it;
  v2.1 recorded `model: null` in the live case rather than inventing one.
- **Replication is structurally checked, not platform-replayed.** A reviewer replication
  records `call`, `outputRef`, `predicted` and `outcome`; the ledger checks the shape and
  K binding. It does not re-run the call or read the reviewer's session transcript.
- **Consent is model-mediated.** The engine records the human's decision; it does not
  intercept the external action.
- **Legacy cases are read-only.** v1 files are skipped; there is no automatic migration.
- **Rollback restores a prior verdict as current; it does not rewrite history.**
- **Git history retains v1 under `v1-archive`.** Removing it would be a separate,
  history-rewriting decision.

## Development

```sh
cd plugin && npm test          # unit + contract tests
node scripts/smoke.mjs         # end-to-end through the real registration
sh scripts/install-test.sh     # install/uninstall in a throwaway home
sh scripts/verify.sh           # all of the above
```

The engine is plain ESM and Node's built-in test runner; there are no runtime
dependencies outside Node and the OpenCode plugin API.
