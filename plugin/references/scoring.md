# Scoring and Verdict Rules

## Evidence tiers

| Tier | Source | How to use |
| --- | --- | --- |
| L1 | Repository VCS, files, diff, blame, runtime API/log of this engine | Strong evidence for local or runtime facts |
| L2 | Official external docs, upstream repository, RFC, package registry, issue tracker | Strong evidence for external facts |
| L3 | Independent third party, community, news, benchmarks | Weak alone; needs corroboration |
| L4 | User text or model memory | For `normative`/`generative` it is the primary constraint; for `factual`/`causal` it is only a lead |

Never let style outrun evidence. Only evidence with `source` + `ref` + `claim` enters a verdict.

## Scientific classification

Do not hardcode or guess the truthType. Open a case with `unknown`, then classify from the question and the evidence using `truth_classify` with a written rationale.

Scientific sequence:

1. Observe: what is being asked, and what evidence is available?
2. Hypothesize: which truthType best fits the question?
3. Classify: record the type and rationale before choosing a playbook.
4. Gather evidence, attempt falsification, then verdict.
5. If new evidence changes the type, reclassify and note it.

A classification without rationale is not evidence.

## Scientific method requirements

For `factual`, `causal`, and `predictive` cases, a strong verdict requires:

1. A testable and refutable `hypothesis` and an IF-THEN `prediction` recorded with `truth_hypothesis`.
2. A read-only `testDesign` with variables and controls; record uncertainty and alternative hypotheses.
3. Observed evidence compared against the prediction.
4. At least one independent `truth_replicate`.
5. At least one `truth_peer_review` from an independent `truth-skeptic` or `truth-advocate` subagent. The main agent and human cannot record peer review; only the reviewer subagent can. Launch the reviewer before writing the verdict.

`FOUND` requires prediction check + replication + independent subagent peer review. `INSUFFICIENT` is used when the evidence itself is insufficient. Human Accept/Override is calibration, never peer review. If results are inconclusive, revise the hypothesis and retest instead of forcing a verdict.

## Action and consent

A case may conclude that an external action is needed. The action is not part of the verdict. Use `/case act <caseID> <action>`:

1. Ask the human with the question tool: approve / edit / cancel.
2. Only after explicit approval, perform the action and record `truth_consent`.
3. If cancelled, record the rejection and stop.
4. Never perform a write operation before approval.

## Truth-type weighting

- `factual` / `causal`: prefer L1/L2; L4 is only a lead.
- `normative` / `generative`: L4 defines the goal; L1/L2 test feasibility and constraints.
- `predictive`: require at least two independent signals and state uncertainty.
- `operational`: L1 runtime state is authoritative.

## External verification (trigger-based)

Activate external search when the claim depends on information outside the repository:

- third-party library or API behavior
- external system state
- standards, versions, release dates
- recent events or production incidents
- any claim where the repo alone cannot decide the truth

Rules:

- Use authoritative external sources; record URL, `accessedAt`, and version/date when available.
- For external factual claims with confidence > 0.85, require one L2 source or two independent L3 sources.
- Search for contradicting external evidence too, not only confirmation.
- If external tools are unavailable, use `INSUFFICIENT EVIDENCE` and name the missing source.

## Meta investigation (truth about the engine itself)

When the question is about this project's own design or runtime behavior:

- Project files state intent, not runtime fact.
- Runtime evidence is L1: `/api/skill`, `/api/command`, `/api/agent`, `opencode.log`, and actual session messages/tool calls.
- A document claim must be checked against runtime evidence before becoming a verdict.
- Always inspect tool calls, not only registries: a registered skill/tool is not the same as a used one.

## Verdict status

- `FOUND`: direct evidence supports the claim and counterexamples were considered.
- `PROBABLE`: evidence supports the claim but some refs are weak or indirect.
- `CONTESTED`: strong counterexamples remain unresolved.
- `INSUFFICIENT`: required evidence is missing; state exactly what is missing.

## Confidence guide

- 0.90–1.00: multiple strong refs, no surviving counterexample
- 0.70–0.89: strong refs, minor unresolved counterexamples
- 0.50–0.69: mostly weak refs or unresolved contradiction
- below 0.50: use INSUFFICIENT instead of presenting a weak verdict

## Expression

The verdict is professional content. Delivery may be detective-like: case file, clue, suspect, falsification test. Never invent a ref, a URL, a commit, or a quote.