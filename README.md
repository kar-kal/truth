# Truth engine

A truth engine for coding sessions. A claim enters as a case; evidence,
counterexamples, replication and independent review are recorded in a ledger; the
ledger derives `INSUFFICIENT`, `CONTESTED`, `PROBABLE` or `FOUND`. The model records
facts; it does not write the status. Current release: **v2.4.0**.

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

The command creates a case file and sends an investigation procedure. The model
records entries with the `truth_*` tools; `truth-skeptic` and `truth-advocate` review
as independent subagents.

Uninstall:

```sh
sh uninstall.sh
```

Install paths and refs: `TRUTH_HOME`, `OPENCODE_CONFIG`, `TRUTH_REPO`, `TRUTH_REF`,
`TRUTH_SRC`.

## How it works

```
/case question
   │
   ├─ classify ─ hypothesis + prediction + test design
   ├─ evidence ─ counterexample ─ replication
   ├─ verdict (requested status + predictionOutcome)
   ├─ reviewers ── peer reviews bound to K
   └─ derive: INSUFFICIENT · CONTESTED · PROBABLE · FOUND
```

`FOUND` requires one content key K to satisfy all eight conditions: classified
evidence, prediction before evidence, a confirmed prediction outcome, a counterexample,
an independent peer replication, an independent support review, no active challenge or
open unverified entry, and confidence in `[0.5, 1]`. The requested status is an upper
bound; every unmet condition is named. The full policy is
[`references/scoring.md`](references/scoring.md).

## Guarantees

| Guarantee | Mechanism |
| --- | --- |
| The status cannot be dictated | The tool records a request; the policy ladder derives the actual status |
| Content changes invalidate reviews | Everything the verdict rests on enters K; a review binds to K and a stale key is rejected |
| The ledger is tamper-evident | Every row hashes the previous row; the head is anchored outside the file; a mismatch caps the result at `PROBABLE` |
| Evidence has a grade and an order | Every evidence entry carries `tier: L1–L4`; the hypothesis must precede all evidence |
| Review is independent in identity and session | Reviewers may only call `truth_peer_review`; conditions 3 and 5 require a different session from the verdict |
| Replication is replayed | `FOUND` requires a matched replay with an output hash, not a declared replication |
| Fabricated resolutions fail | A `withstood` counterexample must name an existing `survives` entry |
| Proof is artifact-hashed | Local file/script artifacts are hashed at write time; a mismatch is rejected |
| A stuck case has a human exit | `reanchor`, `waive`, `budget reset`, `overrule`, `rollback`; every command is appended with its reason |

## Commands

| Command | Effect |
| --- | --- |
| `/case <question>` | open a case, anchor a chain, send the investigation procedure |
| `/case ledger [query]` | list cases, filtered by question or current claim |
| `/case show <caseID>` | render status, missing conditions, chain, K and entries |
| `/case act <caseID> <action>` | request consent for an external action |
| `/case rules` | print the rulebook and playbooks |

Depth is chosen in the conversation, not by a second command: the model restates the
intent, proposes **quick** (answer at `PROBABLE`, no reviewers) or **full** (reviewers),
and starts reviewers only after the user confirms. The full command table and the nine
`truth_*` tools are in [`docs/COMMANDS.md`](docs/COMMANDS.md).

## Architecture

```
plugin/src/
  core/          pure domain: schema · chain · journal · projection · policy · ledger
                 grammar · config · constants · roles · commands
  adapters/      casestore (locks, chain head, atomic writes, legacy detection)
                 render · rules
  registration/  provenance · tools · commands · cases · presenter · agents · index
```

- **One schema** owns entry shape, K membership and field validation.
- **One ledger** owns state transitions: budgets, targets, stale keys, resolutions.
- **One projection** computes K, evidence, counterexamples, challenges and order.
- **One policy table** evaluates the eight conditions; **one command table** defines
  the vocabulary; **one renderer** owns presentation.
- **Derived views are never written into the case file.** `/case show` renders them on
  demand.

The case format, invariant list and ownership boundaries are in
[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Verification

```sh
sh scripts/verify.sh
```

Runs the unit/contract/architecture suite, an end-to-end ledger smoke run, and an
install/uninstall test (including the piped and cloned installs). The same script runs
in CI (`.github/workflows/verify.yml`). The installed footprint is runtime only; tests
and development scripts are not copied.

Runtime acceptance on OpenCode v2.4.4, the acceptance snapshots and the exact known
gaps are in [`docs/VERIFICATION.md`](docs/VERIFICATION.md).

## Known limits

- **Reviewer independence is institutional, not cognitive.** Separate roles and
  sessions can still share a model family; the engine cannot detect correlated blind
  spots. Model lineage is recorded when the platform exposes it.
- **Replication is artifact-hashed, not auto-executed.** `FOUND` requires a matched
  `replay` with an output hash; the engine verifies hashes but does not run the command
  or read the reviewer's transcript.
- **Consent is model-mediated.** The engine records the human's decision; it does not
  intercept the external action.
- **v1 cases are read-only.** Legacy files are skipped; migration is manual and
  owner-requested.
- **Rollback restores a prior verdict as current; it does not rewrite history.** v1
  history remains under `v1-archive`.
