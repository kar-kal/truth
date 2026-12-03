# Investigation Playbooks

These are templates, not separate commands. The `/case` command selects one or more based on truthType and available evidence. Two cross-cutting rules apply before every numbered playbook.

## Cross-cutting: Scientific method

Before evidence collection, record a testable hypothesis, an IF-THEN prediction, and a controlled read-only test with `truth_hypothesis`. After evidence, record at least one independent `truth_replicate`. Then launch `truth-skeptic` or `truth-advocate` as a subagent to read the case before any verdict and record `truth_peer_review`. Only that reviewer subagent can write peer review; the main agent and human cannot. Compare observed results with the prediction. If inconclusive, revise and retest. A verdict without prediction, replication and independent subagent peer review is only an impression; human Accept/Override is calibration, not review.

## Cross-cutting: Re-verification and action consent

Use `/case verify <caseID>` to re-open a case with both `truth-skeptic` and `truth-advocate`; they must record independent peer reviews before any verdict is revised. Use `/case act <caseID> <action>` only when a case implies an external action: ask the human first, record `truth_consent`, and never write before approval. Human Accept/Override remains calibration, not peer review.

## Cross-cutting: Scientific classification

Every case opens as `unknown`. Classify truthType from the question and evidence with `truth_classify`; never assume `factual`. Reclassify if evidence changes the nature of the question. Playbooks are selected after classification, not before.

## Cross-cutting: External corroboration

Use external authoritative sources when the truth cannot be decided inside the repository. Record URL, `accessedAt`, and version/date. Search for contradiction as well as confirmation. If external access is unavailable, return `INSUFFICIENT EVIDENCE` and name the missing source.

## Cross-cutting: Meta investigation

When the question is about this engine itself, project files are claims, not proof. Check runtime evidence: `/api/skill`, `/api/command`, `/api/agent`, `opencode.log`, and actual session tool calls. A registered skill/tool is not the same as a used one. Inspect tool calls.

## 1. Pre-commit review
Truth: can this be submitted?
Evidence: worktree, upstream, staged diff, unstaged diff, recent commits.
Verdict: SHIP / REVISE / STOP.

## 2. Conflict mediation
Truth: what is the correct resolution?
Evidence: conflicted files, both sides of diff, surrounding code.
Verdict: resolution proposal with rationale.

## 3. PR narrative
Truth: what did this change actually do?
Evidence: commits, diff, related docs, external issue/PR if relevant.
Verdict: PR description with summary, test plan, risks.

## 4. Requirement filing
Truth: what problem must be solved?
Evidence: user text, repo context, related issues/docs.
Verdict: structured requirement draft; external action requires consent.

## 5. Bug hunt
Truth: where did the defect originate?
Evidence: symptom, logs, `git log --grep`, `git log -S`, blame, external issue tracker if relevant.
Verdict: suspect commit + causal chain.

## 6. Provenance
Truth: who/why changed this line?
Evidence: `git blame`, commit message, related diff.
Verdict: attribution with evidence refs.

## 7. Archaeology
Truth: how did this file become what it is?
Evidence: `git log --follow`, `git blame`, `git log -p`.
Verdict: timeline with key turning points.

## 8. Status deposition
Truth: what is the current state and what is blocked?
Evidence: VCS status, diff, recent commits, external CI status if available.
Verdict: yesterday / today / blockers.

## 9. Pattern bingo
Truth: which anti-patterns recur?
Evidence: categorized findings from prior cases.
Verdict: pattern frequency and prevention suggestions.

## 10. Release chronicle
Truth: what happened in this version?
Evidence: commit range, diff stat, issue references, external release docs if relevant.
Verdict: release notes with highlights, breaking changes, fixes.