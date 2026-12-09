# Changelog

## [0.6.2] - 2026-12-10

### Added

- `truth doctor` reports orphan evidence blobs and `--prune` deletes those older
  than one hour (grace for in-flight runs).

### Fixed

- Nothing behavior-facing; durability and approval paths are now covered by
  cross-process, kill-injection, and permission probes (see VERIFICATION.md).


## [0.6.1] - 2026-12-10

### Changed

- `truth_show` for the `truth-reviewer` agent now returns the blind packet (claim,
  checks, observations only); `truth_review` returns the blind packet with the
  recorded review id instead of the full case.
- `truth_review` accepts an optional `claimDigest` pinning the review to the
  version read; a stale digest is rejected.
- Investigation and reviewer prompts and tool descriptions tightened to the
  current semantics (consent first, stricter replication, no shell workarounds).

### Removed

- Capability guards for contract-guaranteed V2 APIs and the adapter's redundant
  cleanup disposal (the platform disposes registrations on unload).


## [0.6.0] - 2026-12-09

### Added

- `volatile: true` on a check declares output that legitimately varies run to run;
  it is digest-bound and visible to reviewers, and does not block `VERIFIED`.
- `truth doctor` verifies evidence blobs (missing or corrupt blobs are reported).
- Platform permission integration: `truth_run` asserts permissions, a
  `truth_execute` evaluate hook forces a live prompt for command checks, and the
  reviewer agent is restricted to read-only tools by declared permissions.
- Cases resolve under the calling session's location; plugin options pass through.

### Changed

- `VERIFIED` now requires every non-volatile check to be replicated, where
  replicated means the last two runs agree. Statuses are derived, so older cases
  may drop to `PROBABLE` until re-run; no ledger migration is needed.
- File replication hashes bind observed evidence (content hash, size, offset);
  older observations remain valid but cannot replicate against new runs.
- HTTP checks no longer follow redirects.
- Consent prompts name the full command/URL being approved.

### Fixed

- `waive` binds the claim digest it was issued under (legacy waivers bind to the
  claim current at the time); waivers no longer carry across claims.
- Explicit `expectedExit`/`expectedStatus` were normalized to the validator
  function and dropped on serialization.
- Lock heartbeat and ownership token; atomic anchor writes with fsync; command
  timeouts kill the whole process group; journals validate entries on read.

### Removed

- The unused `VERSION` constant; `package.json` is the only version source.
