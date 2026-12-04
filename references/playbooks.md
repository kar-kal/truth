# Investigation Playbooks

Pick at most one template by question shape. If none fits, use the generic quick/full
loop. A template's "Verdict" is the claim's wording; the ledger status is derived
separately.

## 0. Quick check

Truth: is the claim true enough to answer now?
Evidence: one authoritative source plus one counterexample.
Verdict: ANSWER NOW / NEEDS FULL REVIEW.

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