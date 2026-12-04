# Scoring and Verdict Rules

The policy of the engine.

## Evidence tiers

| Tier | Source | How to use |
| --- | --- | --- |
| L1 | Repository VCS, files, diff, blame, runtime API/log of this engine | Strong evidence for local or runtime facts |
| L2 | Official external docs, upstream repository, RFC, package registry, issue tracker | Strong evidence for external facts |
| L3 | Independent third party, community, news, benchmarks | Weak alone; needs corroboration |
| L4 | User text or model memory | For `normative`/`generative` it is the primary constraint; for `factual`/`causal` it is only a lead |

Only evidence with `source` + `ref` + `claim` enters a verdict.

## Truth types

A case opens as `unknown`. Its truthType is decided from the question and the evidence, never assumed, and is reclassified when the evidence changes the nature of the question.

- `factual` / `causal`: prefer L1/L2; L4 is only a lead.
- `normative` / `generative`: L4 defines the goal; L1/L2 test feasibility and constraints.
- `predictive`: require at least two independent signals and state uncertainty.
- `operational`: L1 runtime state is authoritative.

## When a case is required

The full procedure is for claims you will act on, publish, or use to correct an existing case. Exploratory working judgment needs no case. A case may stop at `PROBABLE` when review or replication is not warranted — the derivation says so and names what is missing; do not record ceremony just to reach `FOUND`.

## Scientific method

A strong verdict on a `factual`, `causal` or `predictive` case rests on a recorded hypothesis with an IF-THEN prediction and a read-only test design, evidence compared against that prediction, at least one replication by an independent path, and a peer review by an independent reviewer subagent (`truth-skeptic` or `truth-advocate`).

## What each verdict status means

- `INSUFFICIENT`: the evidence needed is missing.
- `CONTESTED`: a counterexample survives unresolved.
- `PROBABLE`: evidence supports the claim but some refs are weak or indirect.
- `FOUND`: direct evidence supports the claim and counterexamples were considered. It needs valid evidence, a recorded prediction, one independent replication, and a peer review by an independent reviewer subagent; a human's calibration is not a peer review.

Which of these the tool layer enforces is listed in README.md, under 工程化保障.

## External actions

A case may conclude that an external action is needed. The action is not part of the verdict. An external action is performed only with the human's explicit approval, obtained through `/case act` and recorded with `truth_consent`.

## Confidence

- 0.90–1.00: multiple strong refs, no surviving counterexample
- 0.70–0.89: strong refs, minor unresolved counterexamples
- 0.50–0.69: mostly weak refs or unresolved contradiction
- below 0.50: use INSUFFICIENT instead of presenting a weak verdict

A calibration should say which action it changed, or state that it changed none.

## External and runtime evidence

Activate external search when the claim depends on information outside the repository: third-party
library or API behavior, external system state, standards, versions, release dates, recent events,
or any claim the repo alone cannot decide.

- Record the URL, `accessedAt`, and version/date of each external source.
- For external factual claims with confidence above 0.85, require one L2 source or two independent L3 sources.
- Search for contradicting evidence too, not only confirmation.
- Runtime evidence about the engine is found at the registries `/api/skill`, `/api/command`, `/api/agent`, in `opencode.log`, and in the session's actual tool calls; a registered tool is not a used one.