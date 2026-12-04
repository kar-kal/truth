# Commands and tools

The complete surface. `/case rules` prints the rulebook; this file is the reference
for what each command and tool does.

## `/case` commands

| Command | Effect |
| --- | --- |
| `/case <question>` | open a case, anchor a fresh chain, send the investigation procedure |
| `/case ledger [query]` | list cases, optionally filtered by question or current claim |
| `/case rules` | print the rulebook and playbooks |
| `/case show <caseID>` | render status, missing conditions, chain state, K and entries |
| `/case act <caseID> <action>` | request consent for an external action |
| `/case rereview <caseID>` | waive unverified/legacy entries, reset the budget, re-anchor |
| `/case reanchor <caseID>` | re-anchor the chain after a human-verified edit |
| `/case waive <caseID> <entryID>...` | waive unverified or legacy entries |
| `/case budget reset <caseID>` | reset the review budget for the current K |
| `/case overrule <caseID> <reviewID> <reason>` | human ruling on one review; history is kept |
| `/case rollback <caseID> <verdictID>` | make a prior verdict current again |

Reserved words used wrongly never open a case. `/case open <reserved word> ...` is the
escape hatch for a question that starts with one.

## Choosing depth

`/case` is the only investigation entry. The model restates the question and proposes:

- **quick** — evidence and a verdict at the honest status, usually `PROBABLE`; no
  reviewers;
- **full** — both reviewers, replication and the full ladder; only after the user
  confirms, or when the user explicitly asks for `FOUND`/review.

`/case verify` was retired; full review is confirmed in the conversation. The maintenance
subcommands above do not start investigations.

## `truth_*` tools

| Tool | Purpose | Key fields |
| --- | --- | --- |
| `truth_classify` | set the truthType | `truthType`, `rationale` |
| `truth_hypothesis` | record a testable hypothesis | `hypothesis`, `prediction`, `testDesign` |
| `truth_evidence` | attach evidence | `source`, `ref`, `claim`, `tier` (`L1–L4`); optional `artifact` |
| `truth_falsify` | record a counterexample or its resolution | `counterexample`, `outcome` (`survives`/`withstood`), `resolves` |
| `truth_replicate` | record the investigator's own second path | `method`, `result` |
| `truth_verdict` | record the requested verdict | `claim`, `confidence`, `status`, `falsificationTest`, `predictionOutcome` |
| `truth_peer_review` | record one independent review | `verdict`, `note`, `reviewedKey`; optional `partial`, `addresses`, `replication` (with `replay` for `FOUND`) |
| `truth_calibrate` | record human acceptance or override | `decision`, `note`, `action` |
| `truth_consent` | record a decision on a pending action | `action`, `token`, `decision` |

Tool input is schema-checked and append-only. Reviewers may call only
`truth_peer_review`; every other truth tool is rejected for them. A review whose
`reviewedKey` is not the current K is rejected with the current K.

## Proof artifacts

`truth_evidence` may include an `artifact`:

- `kind`: `file`, `script`, `url` or `command`
- `locator`: path, URL or command reference
- `sha256`: content hash; required and verified for local `file`/`script`
- `command`, `exitCode`, `environment`: how it was produced
- `outputSha256`: hash of the observed output

A reviewer replication may include a `replay`:

- `command`, `exitCode`: what the reviewer ran
- `outputSha256`: hash of the observed output
- `matched`: whether it matched the prediction
- `outputRef`: optional local file hashed by the engine at write time

`FOUND` condition 3 accepts only `check: replayed` with `matched: true` and an output
hash that matches a recorded artifact. A declared replication remains `PROBABLE`.

`truth_evidence` accepts `source: "case:<id>"` to cite a prior case. The evidence entry
records that case's K and derived status at citation time; a case cannot cite itself.
