# Scoring and Verdict Rules

The policy of the v2.1 engine. The ledger derives the status; a model may request one,
but it cannot write one directly.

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

## Truth types

A case opens as `unknown`. Its truthType is decided from the question and the evidence,
never assumed, and is reclassified when the evidence changes the nature of the question.

- `factual` / `causal`: prefer L1/L2; L4 is only a lead.
- `normative` / `generative`: L4 defines the goal; L1/L2 test feasibility and constraints.
- `predictive`: require at least two independent signals and state uncertainty.
- `operational`: L1 runtime state is authoritative.

## When a case is required

The full procedure is for claims you will act on, publish, or use to correct an existing
case. Exploratory working judgment needs no case. A case may stop at `PROBABLE` when
review or replication is not warranted — the derivation says so and names what is
missing; do not record ceremony just to reach `FOUND`.

## The eight conditions for FOUND

`FOUND` requires all eight, evaluated on one content key K. K covers the classification,
the current hypothesis (statement, prediction, test design), every evidence entry, every
counterexample entry, and the current verdict (claim, confidence, requested status,
falsification test, prediction outcome). Reviews, calibrations, consents and commands do
not change K; anything a verdict rests on does.

1. A classification is recorded, and at least one valid evidence entry exists
   (verified provenance, source, ref, claim, tier). A `factual`, `causal`, `predictive`
   or `operational` case also needs at least one L1/L2 source; `normative` and
   `generative` cases may rely on L4 as their primary constraint.
2. The latest hypothesis was recorded before all evidence (ledger order), has a
   non-empty IF-THEN prediction and a read-only test design, and the current verdict has
   `predictionOutcome: confirmed`. The ledger order is the auditable proxy; it does not
   prove what the investigator knew before opening the case.
3. A verified, non-partial peer review from a different session than the verdict, bound
   to the current K, that includes a `replication` block with `outcome: confirmed`. The
   investigator's own replication does not satisfy this condition.
4. At least one counterexample entry was considered.
5. A verified, non-partial `support` peer review from a different session than the
   verdict, bound to the current K.
6. No active challenge: no challenge review that is neither superseded by the same
   role's full review on the same K, lifted by a later support after a content change,
   waived, nor overruled by a human.
7. No open `unverified` or `legacy` entries (waived entries are closed).
8. Recorded confidence is between 0.5 and 1.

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

- Reviewer replication is structurally checked and K-bound; the ledger does not replay
  the reviewer's session transcript. `replication.check` is `declared` unless a platform
  adapter can verify it, and the status never pretends otherwise.
- Reviewer independence is session-level and role-level. The engine cannot detect two
  models sharing the same training blind spots.

## Case reuse

`truth_evidence` may cite a prior case with `source: "case:<id>"`. The evidence entry
records that case's K and derived status at citation time, so a later change to the cited
case does not silently change what was relied on. A case cannot cite itself.
