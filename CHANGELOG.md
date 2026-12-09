# Changelog

## [0.6.7] - 2026-12-10

### Changed

- Investigation reports must quote the claim text and name any undecided part;
  checks should exercise the claim itself and group assertions per source.
- `truth_show` is described as the resume path for a fresh session.


## [0.6.6] - 2026-12-10

### Changed

- The `/case` investigation prompt is now universal: it first clarifies intent
  and operational criteria (bounded at two rounds), states the narrow claim
  before gathering evidence, and forbids exploring unrelated directories or
  reading plugin source to debug gates.


## [0.6.5] - 2026-12-10

### Added

- Reviews record the reviewer model (audit metadata; derivation unchanged).

### Changed

- The investigation prompt asks for the reviewer by case id only, without an
  expected verdict.


## [0.6.4] - 2026-12-10

### Changed

- An active challenge now derives `CONTESTED` even before checks are observed
  (refuted still dominates), matching the documented status ladder.
- `truth_review` requires `claimDigest` at the tool surface, pinning the review
  to the claim version read.

### Fixed

- Evidence blobs are published atomically and rewritten unconditionally, so a
  partial file from a killed write is repaired instead of trusted by existence.
- Removed dead exports (`ENTRY_KINDS`); `DEFAULT_TIMEOUT_MS` now backs the
  executor defaults.


## [0.6.3] - 2026-12-10

### Changed

- The live permission prompt now also covers the plugin's own http checks
  (scoped by case metadata); general webfetch calls are unaffected.
- `truth doctor` counts empty (claim-less) cases in its summary.
- CLI `run` exits 1 when nothing was run; schema/ledger input errors exit 2.
- Check validation errors name the required fields for the type.

### Fixed

- Investigation and reviewer prompts now carry the report elements, compaction
  resume hint, and a file-contents-are-evidence instruction found missing in
  end-to-end experience walkthroughs.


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
