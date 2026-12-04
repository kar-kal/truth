# Architecture

The engine is a ledger plus three pure functions. The theory is not spread across the
runtime; it is carried by a small number of invariants.

## Layers

```
plugin/src/
  core/          pure domain, no I/O
    schema       entry shapes, enums, K membership, field validation
    chain        canonical JSON, per-row hashes, chain verification
    journal      v2 file format (header + one JSON row per entry)
    projection   one read model: current hypothesis/verdict, K, order, challenges, budget
    policy       one table of eight FOUND conditions + the ladder
    ledger       state transitions: budgets, targets, stale keys, resolutions
    commands     one command vocabulary
    grammar      /case parser, derived from commands
    config       operational config with bounds
    constants    vocabulary and storage namespace
    roles        reviewer identities and permissions
  adapters/      I/O and presentation
    casestore    locks, atomic writes, chain-head anchor, legacy detection
    render       human-readable /case show
    rules        rulebook and playbooks
  registration/  platform wiring
    provenance   context-derived provenance (session, message, call, model when known)
    tools        nine truth_* tools
    commands     /case handler and prompts
    cases        service: mutate, derive, list
    presenter    one wording for tool replies and status lines
    agents       reviewer subagents
```

Dependencies point inward: `core` imports neither adapters nor registration; adapters
may import core; registration wires both.

## The invariants

**Facts and judgment are separate.** Entries are appended facts. `project(entries)` is
the only read model. `policy(projection)` is the only status judgment. The status is
never stored in the case file.

**K is the identity of the fact set.** K is a digest of:

- the latest classification (truthType + rationale);
- the latest hypothesis (statement, prediction, test design and optional notes);
- every evidence entry (source, ref, claim, tier, timestamp, version, cited case, artifact hash);
- every counterexample entry (counterexample, outcome, resolution);
- the current verdict (claim, confidence, requested status, falsification test,
  prediction outcome).

Reviews, calibrations, consents and commands are not in K. A review must bind to the
current K; content changes make old reviews stale. Rollback re-appends a command that
makes a prior verdict current, so K returns to that verdict's content.

**Status is a pure function.**

```
status = min(requested, policy(project(entries)))
```

The request is an upper bound. `INSUFFICIENT` has no valid evidence, no verdict or
confidence below 0.5. `CONTESTED` has an unresolved counterexample, a refuted
replication, an active challenge or a refuted prediction. `FOUND` requires all eight
conditions. Otherwise the result is `PROBABLE` with the missing conditions named.

**Human corrections are commands, not edits.** `reanchor`, `waive`, `budget`,
`overrule`, `rollback` and `rereview` append entries with their reason or payload.
`overrule` rules on a specific review without deleting it. A broken internal chain
cannot be re-anchored; only an anchor mismatch can.

**Derived views are never stored.** `/case show` renders status, missing conditions,
chain, K and entries on demand.

## Proof artifacts

Evidence may carry an `artifact` with a locator and content hash. Local `file`/`script`
artifacts are hashed at write time; a mismatch is rejected. URL/command artifacts are
marked `external` and must be re-checked by a reviewer.

A reviewer replication may carry a `replay` with the command, exit code, output hash and
`matched`. Condition 3 accepts only `check: replayed`, `matched: true`, and an output
hash that equals a recorded artifact's `sha256` or `outputSha256`. The engine verifies
hashes; it does not execute arbitrary scripts.

## Case file format

```
{"truth":"v2","id":"case-YYYYMMDD-xxxxxx","question":"…","createdAt":"…"}
{"e":{"id":"L1","kind":"classification",…},"h":"<hash>"}
{"e":{"id":"H1","kind":"hypothesis",…},"h":"<hash>"}
{"e":{"id":"E1","kind":"evidence",…},"h":"<hash>"}
…
```

One header line, then one row per entry. A row hash covers the entry and the previous
hash; the first hash covers the header. The head and entry count are anchored in
OpenCode storage under a v2 namespace. v1 files are detected, reported as legacy and
skipped.

## Ownership boundaries

- `schema` owns shape, enums, K membership and field validation.
- `ledger` owns state-dependent rules: targets, budgets, stale review keys, fabricated
  resolutions, consent tokens.
- `render` owns presentation. Nothing in `core` formats a user view.
- `registration/cases` owns orchestration; `casestore` only locks, reads, appends,
  hashes and anchors.

The architecture test (`plugin/test/architecture.test.js`) guards the single-bearer
rules: K and status have one computation, command vocabulary has one definition,
dependencies point inward, and presentation stays out of core.
