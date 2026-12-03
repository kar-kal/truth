# Scoring and Verdict Rules

The policy of the engine, and the only place it lives. The session directive carries the rules about
where evidence comes from; the `/case` prompt carries the procedure that applies this policy.

## Evidence tiers

| Tier | Source | How to use |
| --- | --- | --- |
| L1 | Repository VCS, files, diff, blame, runtime API/log of this engine | Strong evidence for local or runtime facts |
| L2 | Official external docs, upstream repository, RFC, package registry, issue tracker | Strong evidence for external facts |
| L3 | Independent third party, community, news, benchmarks | Weak alone; needs corroboration |
| L4 | User text or model memory | For `normative`/`generative` it is the primary constraint; for `factual`/`causal` it is only a lead |

Only evidence with `source` + `ref` + `claim` enters a verdict.

## Truth types and evidence

- `factual` / `causal`: prefer L1/L2; L4 is only a lead.
- `normative` / `generative`: L4 defines the goal; L1/L2 test feasibility and constraints.
- `predictive`: require at least two independent signals and state uncertainty.
- `operational`: L1 runtime state is authoritative.

## What each verdict status means

- `INSUFFICIENT`: the evidence itself is missing; state exactly what is missing.
- `CONTESTED`: a counterexample survives unresolved.
- `PROBABLE`: evidence supports the claim but some refs are weak or indirect.
- `FOUND`: direct evidence supports the claim and counterexamples were considered. It needs valid evidence, a recorded prediction, one replication, and a peer review by an independent reviewer subagent (`truth-skeptic` or `truth-advocate`); a human's calibration is not a peer review.

Enforced by the tool layer today: the four needs of `FOUND`, and "no evidence → `INSUFFICIENT`". Not yet enforced: the counterexample requirement and the confidence floor (see `REFACTOR-PLAN.md`, AD-4).

## Confidence

- 0.90–1.00: multiple strong refs, no surviving counterexample
- 0.70–0.89: strong refs, minor unresolved counterexamples
- 0.50–0.69: mostly weak refs or unresolved contradiction
- below 0.50: use INSUFFICIENT instead of presenting a weak verdict

## External and runtime evidence

Activate external search when the claim depends on information outside the repository: third-party
library or API behavior, external system state, standards, versions, release dates, recent events,
or any claim the repo alone cannot decide.

- Use authoritative sources; record URL, `accessedAt`, and version/date when available.
- For external factual claims with confidence above 0.85, require one L2 source or two independent L3 sources.
- Search for contradicting evidence too, not only confirmation.
- When the question is about the engine itself, runtime evidence outranks documents: API registries, logs, and actual session tool calls. A registered tool is not a used one; inspect the calls.

## Honesty

Never invent a ref, a URL, a commit, or a quote.