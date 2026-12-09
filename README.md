# truth

A check-executing truth engine for coding sessions. The model proposes a claim and
the checks that would decide it; the engine runs the checks, records the
observations in an append-only hash-chained ledger, and derives the status from the
observations alone. The model never writes a status or an observation.

## Status ladder

| Status | Meaning |
| --- | --- |
| `UNVERIFIED` | no claim, or at least one check has not been observed |
| `PROBABLE` | every check passed, but a condition for `VERIFIED` is missing (no replication, or no independent support review) |
| `VERIFIED` | every check passed, every non-volatile check was replicated (its last two runs agree), and (when the claim declares a session) an independent support review exists |
| `CONTESTED` | an active peer-review challenge |
| `REFUTED` | a check failed, or a counterexample check unexpectedly passed |

A ledger that no longer matches its anchor cannot reach `VERIFIED`: it is capped at `PROBABLE`.

Replication compares evidence hashes, not only outcomes. For file checks the output hash (formula `hashV: 2`) covers the observed content or metadata, so a file that changed while still passing does not replicate, and only the last two runs can replicate a check. Observations recorded before that formula change keep their recorded hashes and remain valid; run the checks twice after upgrading to replicate under the new formula. A check whose output legitimately varies run to run (timestamps, rotating content) can declare `"volatile": true`: it is part of the claim digest and visible to the reviewer, and it does not block `VERIFIED`, but at least one check must still replicate. Statuses are derived, never stored, so stricter rules may downgrade an older case to `PROBABLE` until it is re-run; no ledger migration is needed.

## Checks

A claim carries a non-empty list of checks. Each check has an `id`, a `type`, and an
optional `expect` (`pass`, the default, or `fail` for an adversarial check).

| Type | Fields |
| --- | --- |
| `file-exists` | `path` |
| `file-sha256` | `path`, `sha256` |
| `file-contains` | `path`, `pattern` |
| `command` | `command`, `expectedExit` (default 0) |
| `http` | `url`, `expectedStatus` (default 200) |

`command` and `http` checks are executed only after a human records a consent for
the current claim (`truth consent <caseID> --reason <text>` or `/case consent ...`);
`command` checks additionally need `--allow-command`. A new claim invalidates the
consent. Command output kept by the engine is capped at 128 KiB and marked truncated. HTTP response bodies are capped at 1 MiB, also marked truncated. HTTP checks do not follow redirects: the observed response is the declared URL\u2019s own, so claim a redirect target directly if you want to verify it.

## Install as an OpenCode plugin

```sh
opencode plugin add github:kar-kal/truth
```

The package root exports the OpenCode plugin (`src/opencode/plugin.js`); the engine is
also available as `truth/engine` and the CLI as the `truth` binary.

## Quick start (CLI)

```sh
truth init "is the package root the plugin entry?"
truth claim <caseID> "the package root exports the plugin entry" \
  --check '{"id":"c1","type":"file-contains","path":"package.json","pattern":"./src/opencode/plugin.js"}'
truth run <caseID>
truth run <caseID>        # a second run replicates deterministic checks
truth consent <caseID> --reason "run the build"   # a human allows command checks
truth run <caseID> --allow-command
truth show <caseID>
truth packet <caseID>     # what a blind reviewer may see
truth doctor              # check every case file, anchor, and evidence blob
```

The default anchor is a sidecar file under `.truth/anchors`. With `--anchor git` (or
`TRUTH_ANCHOR=git`) the head is stored as a blob in a git ref instead, so it can be
pushed to a remote:

```sh
git push origin 'refs/truth/anchors/*:refs/truth/anchors/*'
```

## Design

- The status is a pure function of the ledger: `derive(project(entries))`.
- Every row hashes the previous row; the head is anchored outside the case file.
- A claim's content digest binds reviews; changing the claim makes old reviews stale.
- Human corrections (`waive`, `override`, `reanchor`) are appended commands with a
  reason, never edits. `waive` and `consent` bind the claim digest they were issued
  under, so a waiver for one claim never silently applies to the next; legacy
  waivers without a digest bind to the claim that was current when issued.
- Observations are produced by the executor, not by the model.
- A claim recorded with a session (the plugin always records one) needs an independent
  support review for `VERIFIED`: the reviewer's session must differ from the claim's.
- The `truth-reviewer` agent is restricted by platform permissions (read-only tools
  plus `truth_show`/`truth_review`), and `truth_run` asserts platform permissions
  (`read` for file checks, `webfetch` for http, `truth_execute` for command)
  before touching files, network, or a shell. Cases are stored under each calling
  session's location, not the plugin's load location.

## OpenCode integration

`src/opencode/adapter.js` registers the `truth_*` tools and the `truth-reviewer`
subagent through an OpenCode V2 plugin context. It is SDK-free, so it is tested
with a fake context; `src/opencode/plugin.js` is the `@opencode/plugin` entry.

The plugin also registers a `/case` command:

- `/case <question>` opens a case and sends the investigation procedure;
- `/case show <id>` and `/case ledger [query]` inspect cases;
- `/case waive <id> <check...> --reason <text>`, `/case override <id> <review> --reason <text>`,
  `/case reanchor <id> --reason <text>` and `/case consent <id> --reason <text>` are the human
  decisions, appended with their reason.

Tool runs receive the session's abort signal, so stopping a session kills a running
command check.

## Configuration

Plugin options use the V2 object form in `opencode.jsonc`:

```jsonc
{
  "plugins": [
    { "package": "<truth plugin spec>", "options": { "anchor": "git" } }
  ]
}
```

`anchor` is `sidecar` (default) or `git`; `root` overrides the `.truth` directory.

Ledger consent always gates command/http checks inside the plugin. The plugin also
registers a permission `evaluate` hook that turns the default broad allow for its
`truth_execute` action — and for its own http checks, identified by case metadata —
into a live `ask` prompt at run time; an explicit configured `deny` remains final
and blocks the run. General `webfetch` calls and file `read` asserts follow your
normal rules. Set
`"commandPrompt": false` in the plugin options to opt out of the live prompt
(ledger consent still applies).

## Known limits

- The trust root is this machine and its user. An agent holding a shell can run the
  CLI (consent, waive, reanchor) directly, so the gates bind plugin-surface agents
  and leave an audit trail; they do not resist a hostile local process.
- The anchor lives on the same machine; an attacker who rewrites both the ledger and
  the anchor is not detected. Push the git anchor refs if you want the remote to
  witness the head.
- `claimDigest` binds claim content (text + checks) only. Session and origin are
  provenance, deliberately excluded; reviewer independence is evaluated from the
  recorded sessions at derivation time.
- `command` checks run with the user's permissions; there is no OS sandbox in v1.
  Timeouts kill the whole process group, not only the shell.
- HTTP checks do not follow redirects by design, and DNS rebinding between consent
  and fetch is not defended beyond that.
- Replication is a second engine run, not a second environment.
- Reviewer independence is institutional, not cognitive. The reviewer agent's tool
  permissions are plugin-declared and can be overridden by user config; the in-plugin
  agent check remains as a second line. The plugin never sets the reviewer's model,
  so configure a different model family for `truth-reviewer` in your agents config
  when a claim is consequential; recorded reviews carry the model used.
- Whole-ledger rewrite per append is deliberate at session scale; revisit only if
  single cases reach roughly ten thousand entries. Multi-user concurrency is only
  covered by the per-case lock.
- If `/case` does not appear, check for a shadowed config: `opencode.json` and
  `opencode.jsonc` in the same config directory shadow each other, which can
  silently drop the plugin entry.