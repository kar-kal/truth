# Scoring and Verdict Rules

The policy of the v2.4 engine. The ledger derives the status; a model may request one,
but it cannot write one directly.

## Choosing a case and depth

The model restates the question in one sentence, states what the user will do with the
answer, and proposes a depth. The user confirms the expensive path.

| Depth | Use when | Reviewers | Normal result |
| --- | --- | --- | --- |
| quick | exploratory; understand; answerable with 1-2 read-only checks | none | `PROBABLE` or `INSUFFICIENT` |
| full | the claim will be acted on or published; the user asks for `FOUND`/review; the case corrects an existing one | both | `FOUND`, or `CONTESTED`/`PROBABLE` with reasons |

Do not open a case merely to assert a fact. For a simple question, answer directly and
label the evidence provisional. A case may stop at `PROBABLE`; the derivation names what
is missing. Do not start reviewers before the user confirms full (unless the user
explicitly asked for full). If intent is ambiguous or the claim is consequential, ask one
question: Quick / Full / Cancel.

## Evidence tiers

| Tier | Source | How to use |
| --- | --- | --- |
| L1 | Repository VCS, files, diff, blame, runtime API/log of this engine | Strong evidence for local or runtime facts |
| L2 | Official external docs, upstream repository, RFC, package registry, issue tracker | Strong evidence for external facts |
| L3 | Independent third party, community, news, benchmarks | Weak alone; needs corroboration |
| L4 | User text or model memory | For `normative`/`generative` it is the primary constraint; for `factual`/`causal` it is only a lead |

Only evidence with `source` + `ref` + `claim` + `tier` enters a verdict. The tier is
recorded in the ledger; a claim does not become L1 because a tool call was verified.
An entry recorded without a complete tool provenance is marked `unverified` and blocks
`FOUND` until a human waives it or the evidence is recorded again.

## Proof artifacts and replay

Evidence may carry an `artifact`:

| Field | Meaning |
| --- | --- |
| `kind` | `file`, `script`, `url` or `command` |
| `locator` | path, URL or command reference |
| `sha256` | content hash (required and verified for `file`/`script`) |
| `command`, `exitCode`, `environment` | how the artifact was produced |
| `outputSha256` | hash of the observed output |
| `check` | `verified` for a matched local hash, `external` otherwise |

A reviewer replication may carry a `replay` block:

| Field | Meaning |
| --- | --- |
| `command` | what the reviewer ran |
| `exitCode` | observed exit code |
| `outputSha256` | hash of the observed output |
| `matched` | whether the output matched the prediction |
| `outputRef` | optional local file the engine hashes at write time |

`FOUND` condition 3 accepts only `replication.check = replayed` with
`replay.matched = true` and an output hash. A declared replication remains a
`PROBABLE` review. The engine verifies content and output hashes; it does not execute
arbitrary scripts.

## Truth types

A case opens as `unknown`. Its truthType is decided from the question and the evidence,
never assumed, and is reclassified when the evidence changes the nature of the question.

- `factual` / `causal`: prefer L1/L2; L4 is only a lead.
- `normative` / `generative`: L4 defines the goal; L1/L2 test feasibility and constraints.
- `predictive`: require at least two independent signals and state uncertainty.
- `operational`: L1 runtime state is authoritative.

## The eight conditions for FOUND

`FOUND` requires all eight, evaluated on one content key K. K covers the classification,
the current hypothesis, every evidence and counterexample entry, and the current verdict.

| # | Condition |
| --- | --- |
| 1 | A classification exists, plus valid evidence (verified, source, ref, claim, tier). `factual`/`causal`/`predictive`/`operational` cases need at least one L1/L2 source; `normative`/`generative` may rely on L4. |
| 2 | The latest hypothesis precedes all evidence, has an IF-THEN prediction and a read-only test design, and the verdict's `predictionOutcome` is `confirmed`. |
| 3 | A verified, non-partial peer replication from a different session than the verdict, bound to K, with `outcome: confirmed` and `check: replayed` (matched output hash). The investigator's own replication does not count. |
| 4 | At least one counterexample was considered. |
| 5 | A verified, non-partial support review from a different session than the verdict, bound to K. |
| 6 | No active challenge: no challenge that is not superseded, lifted, waived or overruled. |
| 7 | No open `unverified` or `legacy` entries. |
| 8 | Recorded confidence is between 0.5 and 1. |

K does not include reviews, calibrations, consents or commands. The requested status is
an upper bound; a stale review is rejected, not ignored.

A chain that no longer matches its anchor caps the result at `PROBABLE`; a human
`/case reanchor` or `/case rereview` heals it.

## The ladder

- `INSUFFICIENT`: no valid evidence, no verdict, or confidence below 0.5.
- `CONTESTED`: an unresolved counterexample, a refuted replication, an active challenge,
  or a refuted prediction outcome.
- `FOUND`: all eight conditions.
- `PROBABLE`: evidence exists but at least one condition is unmet; the derivation lists
  exactly which.

The requested status is an upper bound. Requesting `FOUND` never overrides a lower
derived status; requesting `PROBABLE` records a deliberately provisional result.

## Peer review

- Reviewers are independent subagent roles (`truth-skeptic`, `truth-advocate`). They
  may only call `truth_peer_review`; every other truth tool is rejected for them.
- Conditions 3 and 5 require the review session to differ from the verdict session. The
  review provenance records the model when the platform exposes it; a missing model is
  recorded as `null`, not guessed. Same-family cognitive correlation remains a disclosed
  limit, not a mechanical guarantee.
- A review must bind to the current K. A stale `reviewedKey` is rejected with the current
  K, not silently ignored.
- Each role has two reviews per content key. A human `/case budget reset` or a content
  change is required after that.
- A full review note must contain at least one checkable reference: a URL, file path,
  issue number, commit, or tool call.
- A partial review is allowed when something cannot be checked; it cannot satisfy
  conditions 3 or 5. A partial challenge is capped `CONTESTED` until a human
  `/case overrule <caseID> <reviewID> <reason>` rules on that specific review. The review
  is not deleted; the ruling is appended with its reason.
- A later full review of the same role on the same K supersedes its partial review. A
  support review can lift an earlier challenge from the same role only after K changes.

## Calibration, consent and external actions

- Calibration is the human's. `truth_calibrate` records `accept` or `override` and
  should say which action it changed, or state that it changed none.
- An external action is not part of the verdict. `/case act` creates a pending token;
  `truth_consent` records the human's decision against that exact token. The default
  flow is model-mediated: the engine records intent, it does not intercept the action.
- A consent token is single-use and expires.

## Confidence

- 0.90–1.00: multiple strong refs, no surviving counterexample
- 0.70–0.89: strong refs, minor unresolved counterexamples
- 0.50–0.69: mostly weak refs or unresolved contradiction
- below 0.50: use `INSUFFICIENT` instead of presenting a weak verdict

## External and runtime evidence

Activate external search when the claim depends on information outside the repository:
third-party library or API behavior, external system state, standards, versions, release
dates, recent events, or any claim the repo alone cannot decide.

- Record the URL, `accessedAt`, and version/date of each external source.
- For external factual claims with confidence above 0.85, require one L2 source or two
  independent L3 sources.
- Search for contradicting evidence too, not only confirmation.
- Runtime evidence about the engine is found at the registries `/api/skill`,
  `/api/command`, `/api/agent`, in opencode logs, and in the session's actual tool
  calls; a registered tool is not a used one.
- Tag each source with the tier it actually satisfies. A repository file or runtime log
  is L1; a tool call that merely recorded a memory is still L4.

## Known limits

- The engine verifies artifact and replay output hashes; it does not execute arbitrary
  scripts or replay the reviewer's session transcript. A declared replication remains
  `PROBABLE`; a matched replay with hashes is required for `FOUND`.
- Reviewer independence is session-level and role-level. The engine cannot detect two
  models sharing the same training blind spots.

## Case reuse

`truth_evidence` may cite a prior case with `source: "case:<id>"`. The evidence entry
records that case's K and derived status at citation time, so a later change to the cited
case does not silently change what was relied on. A case cannot cite itself.
