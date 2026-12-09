# Verification

What has been run against the real engine, and what it proves.

## Local suite

`node --test test/*.test.js` · 81 tests · core, executor, store (including concurrent
appends and the git anchor), CLI, property invariants, red team, architecture guards.

## Runtime acceptance

OpenCode v2.4.5, plugin `github:kar-kal/truth` (loaded copy 87f34eb at the time),
case `case-20261206-dfb5f1`, 2026-12-06.

- Question: is the package root wired to the OpenCode plugin entry?
- Claim: the package root exports the OpenCode plugin entry.
- Checks: `c1` file-contains `package.json` `./src/opencode/plugin.js`; `c2` file-exists
  `src/opencode/plugin.js`; `c3` file-exists a missing path with `expect: fail`
  (negative control).

| Step | Derived status |
| --- | --- |
| first `truth_run` | `PROBABLE` |
| second `truth_run` (replication) | `VERIFIED` |
| `truth-reviewer` subagent support review `R1` | `VERIFIED` |
| CLI challenge `R2` | `CONTESTED` |
| CLI `override R2` | `VERIFIED` |

The chain stayed `match` (10 entries). The raw ledger is
[`acceptance/case-20261206-dfb5f1.jsonl`](acceptance/case-20261206-dfb5f1.jsonl).
`R2` is a CLI-recorded challenge used to exercise the human exit, not an independent
reviewer's finding; its note says so.

## Runtime acceptance after reload (session rule)

OpenCode v2.4.5, plugin reloaded from `main` after `1a7af8d`, case
`case-20261206-f11e7b`, 2026-12-06.

- A probe case confirmed the running code records `session` on claims and rejects
  `truth_review` from the build agent (`Rejected: only independent reviewer
  subagents may record peer review; got build`).
- Question: does an independent support review gate VERIFIED?
- Claim: the package root exports the OpenCode plugin entry.
- Checks: `c1` file-contains `package.json` `./src/opencode/plugin.js`; `c2`
  file-exists `src/opencode/plugin.js`.

| Step | Derived status |
| --- | --- |
| first `truth_run` | `PROBABLE` |
| second `truth_run` (replication) | `PROBABLE` (needs an independent support review) |
| `truth-reviewer` support review `R1` | `VERIFIED` |

The raw ledger is
[`acceptance/case-20261206-f11e7b.jsonl`](acceptance/case-20261206-f11e7b.jsonl).

## Runtime acceptance for the permission/location tightening

OpenCode v2.5.0, standalone private server with an isolated config home, local plugin
directory loaded (entrypoint verified in the server log), case `case-20261209-9f5481`,
2026-12-09:

- Question: does target.txt contain hello?
- Checks: `c1` file-contains target.txt `hello`.
- Steps: two `truth_run` executions (new `hashV: 2` evidence hashes, detail
  `pattern found at byte offset 0`), then the hidden `truth-reviewer` subagent was
  launched by name, checked the file with its read tools, and recorded a support
  review. Final derived status: `VERIFIED`, chain `match` (4 entries).

The raw ledger is
[`acceptance/case-20261209-9f5481.jsonl`](acceptance/case-20261209-9f5481.jsonl).

Operational note: when the `github:kar-kal/truth` plugin is already installed
globally, a local-directory entry with the same plugin id is deduplicated to the
installed copy (observed in the server log), so acceptance of local changes needs an
isolated config such as the standalone run above.

## Permission probes (real runtime, isolated config)

OpenCode v2.5.0 standalone, local plugin, 2026-12-09.

Live prompt for command checks: a case with a consented command check
(`printf ran >> marker.txt`) was run headlessly once. The server log/output showed
`permission requested: truth_execute (printf ran >> marker.txt); auto-rejecting`,
the tool call failed closed, `marker.txt` was never created, and no observation was
appended. In an interactive client the same request waits for the human's decision.

Reviewer restrictions: the `truth-reviewer` subagent was tasked to actually invoke
shell, write, and `truth_run` before reviewing (case `case-20261209-ba33cd`). Its
session record shows tool calls only to `truth_show`, `read`, and `truth_review`:
the denied tools are not exposed to the reviewer session at all, `probe.txt` was
never created, and the legitimate review completed (`VERIFIED`). The raw ledger is
[`acceptance/case-20261209-ba33cd.jsonl`](acceptance/case-20261209-ba33cd.jsonl).

Found while probing: `validateCheck` normalized explicitly supplied
`expectedExit`/`expectedStatus` to the validator function instead of the number
(JSON serialization then dropped the field). Fixed with a regression test; the new
read-path entry validation is what surfaced it at write time.

## Final-code acceptance (0.6.0 tightening)

OpenCode v2.5.0 standalone, isolated config, local plugin, 2026-12-09:

- Strict replication: case `case-20261209-51c16a` reached `VERIFIED` with the check
  rendered `[replicated]` (last two runs agreeing). The reviewer permission probe
  again found shell/write/`truth_run` unexposed in its session, `probe.txt` absent,
  and completed its review. Raw ledger:
  [`acceptance/case-20261209-51c16a.jsonl`](acceptance/case-20261209-51c16a.jsonl).
- Live prompt: a consented command check (`case-20261209-133fad`) run headlessly
  printed `permission requested: truth_execute (printf ran >> marker.txt);
  auto-rejecting`; the marker file was never created and no observation was
  appended. (One initial attempt hit a transient model-unavailable error before any
  tool ran and was retried.)

## Blind-reviewer acceptance (0.6.1 refinement)

OpenCode v2.5.0 standalone, isolated config, local plugin, 2026-12-10:

- Case `case-20261209-365a67` reached `VERIFIED`; the reviewer session record shows
  tool calls only to `truth_show`, `read`, and `truth_review`, its `truth_show`
  returned the blind packet, and no status line or reviews section appears anywhere
  in that session. Its review was pinned with the packet's `claimDigest`.
  Raw ledger:
  [`acceptance/case-20261209-365a67.jsonl`](acceptance/case-20261209-365a67.jsonl).
- Command prompt probe on `case-20261209-636b3b` again failed closed
  (`permission requested: truth_execute …; auto-rejecting`, marker absent, zero
  observations).

## Contract and durability probes

SDK types checked in the installed `@opencode/plugin` declarations: tool context
fields are required, and registrations created during `setup` attach to the plugin
scope so unloading disposes them (the adapter relies on this). Property tests now
also assert the strict replication invariant under `VERIFIED`.

Runtime probes (2026-12-10, local code):

- Approval chain: a session-scoped `truth_execute` deny rule blocked the run
  (no marker, no observation). An explicit ask rule produced a sighted pending
  `truth_execute` request that was then granted and executed (marker created,
  observation recorded); baseline runs executed after the connected client granted
  faster than polling could sight, complementing the headless auto-reject probes.
- Cross-process lock: a second process got BUSY while held; after `kill -9` of the
  holder, a recovery append succeeded once the lease expired (3.3 s) and the killed
  transaction never landed. Three parallel processes serialized correctly.
- Crash injection: 25 SIGKILLs at random points during append loops produced 23
  clean matches and 2 anchor mismatches (ledger renamed, anchor not yet updated),
  each healed by `reanchor`; zero torn or broken ledgers.
- Blob orphans: a TOCTOU-rejected run leaves its blob unreferenced (1 file per
  distinct rejected output). Doctor now reports orphans and `--prune` removes
  those older than one hour under the case lock.

## Experience remediation probes

Full walkthroughs (CLI journey including tamper/reanchor/waive recovery, an unaided
`/case` run, and the web UI session view) produced prompt, wording, and exit-code
fixes. The http live-prompt probe: a consented http check run headlessly printed
`permission requested: webfetch (http://127.0.0.1:8797/target.txt); auto-rejecting`
before any fetch — the local server's access log stayed empty and no observation
was recorded.

## Review-polish acceptance

Standalone runtime (2026-12-10): a reviewer launched by case id only recorded its
support review with `model: "opencode-go/muse-ember-1.1-free#default"` taken from
its session, and the case reached `VERIFIED`.

## Universal investigation prompt acceptance

Unaided `/case` run (2026-12-10) on a decidable question: the model converged
without a clarification round, recorded the claim with replicated checks, and
reached `VERIFIED` with a digest-pinned review; a follow-up unaided run after the wording refinements again converged without a clarification round and reached `VERIFIED` with a blind reviewer. The prompt's step 0 requires
intent/criteria clarification (at most two rounds) before recording, prohibits
exploring unrelated directories, and stops without a claim when criteria would
have to be invented.

## Found during acceptance

The adapter claimed "reviewer subagents only" but accepted any agent identity for
`truth_review`. Fixed in `6901799` (`adapter: only reviewer subagents may record peer
review`). The running copy was 87f34eb, so the fix applies after the next plugin reload.

## Not verified

- Reviewer independence beyond role and session; same-family blind spots remain.
- Command checks run with the user's permissions; there is no OS sandbox.
- Replication is a second engine run, not a second environment.
- The anchor is local (sidecar file or git ref); a pushed ref is only as trustworthy
  as the remote.
- Multi-user concurrency beyond the per-case lock.