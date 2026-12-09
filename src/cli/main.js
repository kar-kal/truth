// The command line. It is the only writer of observations: `run` executes the checks
// and appends what the executor reported. There is no command that records a status.
import { join } from "node:path"
import { caseStore, gitHeadStore } from "../store/casestore.js"
import { project } from "../core/projection.js"
import { derive } from "../core/policy.js"
import { addClaim, addCommand, addObservation, addReview } from "../core/ledger.js"
import { runCheck } from "../exec/checks.js"
import { planRun } from "../exec/runplan.js"
import { externalChecksText, renderCase, renderPacket } from "../render/case.js"

export class UsageError extends Error {}

const USAGE = [
  "truth init <question>",
  "truth claim <caseID> <claim> --check '<json>' [--check '<json>'] [--human]",
  "truth run <caseID> [--allow-command]   (command/http need consent first)",
  "truth review <caseID> --reviewer <name> --verdict support|challenge --note <text>",
  "truth show <caseID>",
  "truth list",
  "truth consent <caseID> --reason <text>   (allows command/http checks on the current claim)",
  "truth waive <caseID> <checkID...> --reason <text>",
  "truth override <caseID> <reviewID> --reason <text>",
  "truth reanchor <caseID> --reason <text>",
  "truth packet <caseID>            (blind review packet: claim, checks, observations)",
  "truth doctor [--prune]           (check every case file, anchor, and evidence blob; prune orphan blobs older than 1h)",
  "global: --anchor sidecar|git     (default: $TRUTH_ANCHOR or sidecar)",
].join("\n")

function setFlag(flags, name, value) {
  if (flags[name] === undefined) flags[name] = value
  else if (Array.isArray(flags[name])) flags[name].push(value)
  else flags[name] = [flags[name], value]
}

function parseArgs(argv) {
  const positional = []
  const flags = {}
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg.startsWith("--")) {
      const name = arg.slice(2)
      const value = argv[index + 1]
      if (value === undefined || value.startsWith("--")) {
        setFlag(flags, name, true)
      } else {
        setFlag(flags, name, value)
        index += 1
      }
    } else {
      positional.push(arg)
    }
  }
  return { positional, flags }
}

const nowIso = () => new Date().toISOString()

function checksFrom(flags) {
  const raw = flags.check === undefined ? [] : (Array.isArray(flags.check) ? flags.check : [flags.check])
  return raw.map((value, index) => {
    if (typeof value !== "string") throw new UsageError("--check " + (index + 1) + " needs a JSON value")
    try {
      return JSON.parse(value)
    } catch {
      throw new UsageError("--check " + (index + 1) + " is not valid JSON")
    }
  })
}

export async function main(argv = process.argv.slice(2), io = {}) {
  const cwd = io.cwd ?? process.cwd()
  const stdout = io.stdout ?? ((line) => console.log(line))
  const stderr = io.stderr ?? ((line) => console.error(line))
  const { positional, flags } = parseArgs(argv)
  const root = process.env.TRUTH_DIR || join(cwd, ".truth")
  const anchorKind = typeof flags.anchor === "string" ? flags.anchor : (process.env.TRUTH_ANCHOR ?? "sidecar")
  const store = caseStore({
    root,
    ...(anchorKind === "git" ? { headStore: gitHeadStore({ repo: cwd }) } : {}),
  })
  const [name, ...rest] = positional

  const describe = async (caseId) => {
    const loaded = await store.read(caseId)
    if (!loaded) throw new UsageError("unknown case: " + caseId)
    const projection = project(loaded.entries)
    const result = derive(projection, { chainState: loaded.chain.state })
    return { loaded, projection, result }
  }

  try {
    switch (name) {
      case "init": {
        const question = rest.join(" ").trim()
        if (!question) throw new UsageError("init needs a question")
        const loaded = await store.create(question)
        stdout(loaded.id)
        return 0
      }
      case "claim": {
        const [caseId, ...words] = rest
        if (!caseId || words.length === 0) throw new UsageError("claim needs <caseID> <claim>")
        const checks = checksFrom(flags)
        if (checks.length === 0) throw new UsageError("claim needs at least one --check '<json>'")
        const origin = flags.human ? "human" : "model"
        const loaded = await store.append(caseId, "cli:claim", (entries) =>
          addClaim(entries, { claim: words.join(" "), checks, origin, session: flags.session }, nowIso()))
        const projection = project(loaded.entries)
        stdout(renderCase(loaded, projection, derive(projection, { chainState: loaded.chain.state })))
        return 0
      }
      case "run": {
        const [caseId] = rest
        if (!caseId) throw new UsageError("run needs <caseID>")
        const before = await describe(caseId)
        if (before.loaded.chain.state !== "match") {
          throw new UsageError("the ledger does not match its anchor (" + before.loaded.chain.state + "); reanchor first")
        }
        const claim = before.projection.latestClaim
        if (!claim) throw new UsageError("the case has no claim; record one first")
        const plan = planRun(before.projection, { allowCommand: Boolean(flags["allow-command"]) })
        for (const { check, reason } of plan.skipped) {
          stdout(reason === "allow-command"
            ? "skipped command check " + check.id + " (pass --allow-command to execute it)"
            : "skipped " + check.type + " check " + check.id + " (a human must consent: truth consent " + caseId + " --reason <text>)")
        }
        const results = []
        for (const check of plan.eligible) {
          const result = await runCheck(check, { cwd, timeoutMs: check.timeoutMs })
          const blob = result.output ? await store.writeBlob(caseId, result.output) : null
          results.push({ check, result, blob })
        }
        if (results.length === 0) {
          stdout("nothing was run")
          return 1
        }
        const loaded = await store.append(caseId, "cli:run", (entries) => {
          let next = entries
          for (const { check, result, blob } of results) {
            next = addObservation(next, {
              checkId: check.id,
              ok: result.ok,
              detail: result.detail,
              outputSha256: result.outputSha256,
              ...(blob ? { blob: blob.ref } : {}),
              durationMs: result.durationMs,
              expectedClaimDigest: before.projection.claimDigest,
            }, nowIso())
          }
          return next
        })
        const projection = project(loaded.entries)
        stdout(renderCase(loaded, projection, derive(projection, { chainState: loaded.chain.state })))
        return 0
      }
      case "review": {
        const [caseId] = rest
        if (!caseId) throw new UsageError("review needs <caseID>")
        if (typeof flags.reviewer !== "string" || typeof flags.verdict !== "string" || typeof flags.note !== "string") {
          throw new UsageError("review needs --reviewer, --verdict and --note")
        }
        const loaded = await store.append(caseId, "cli:review", (entries) =>
          addReview(entries, { reviewer: flags.reviewer, verdict: flags.verdict, note: flags.note, session: flags.session, ...(typeof flags.model === "string" ? { model: flags.model } : {}) }, nowIso()))
        const projection = project(loaded.entries)
        stdout(renderCase(loaded, projection, derive(projection, { chainState: loaded.chain.state })))
        return 0
      }
      case "show": {
        const [caseId] = rest
        if (!caseId) throw new UsageError("show needs <caseID>")
        const { loaded, projection, result } = await describe(caseId)
        stdout(renderCase(loaded, projection, result))
        return 0
      }
      case "packet": {
        const [caseId] = rest
        if (!caseId) throw new UsageError("packet needs <caseID>")
        const { loaded, projection } = await describe(caseId)
        stdout(renderPacket(loaded, projection))
        return 0
      }
      case "doctor": {
        const ids = await store.listCaseIds()
        const counts = { ok: 0, mismatch: 0, none: 0, broken: 0, unreadable: 0 }
        let empty = 0
        for (const id of ids) {
          try {
            const loaded = await store.read(id)
            if (loaded.entries.length === 0) empty += 1
            const key = loaded.chain.state === "match" ? "ok" : loaded.chain.state
            let suffix = ""
            if (key === "ok") {
              const blobs = await store.verifyBlobs(id)
              if (!blobs.ok) {
                counts.unreadable += 1
                const problem = blobs.problems[0]
                stdout(id + " · unreadable · blob " + problem.id + " " + problem.problem + " (" + problem.ref + ")")
                continue
              }
              const orphans = await store.listOrphanBlobs(id)
              if (orphans.length > 0) {
                suffix = " · orphans " + orphans.length
                if (flags.prune) {
                  const pruned = await store.pruneOrphanBlobs(id)
                  suffix += " pruned " + pruned.pruned
                }
              }
            }
            counts[key] += 1
            stdout(id + " · " + key + " · " + loaded.header.question + suffix)
          } catch (error) {
            counts.unreadable += 1
            stdout(id + " · unreadable · " + error.message)
          }
        }
        stdout("cases " + ids.length + " · " + Object.entries(counts).map(([key, value]) => key + " " + value).join(" · ") + (empty > 0 ? " · empty " + empty : ""))
        return ids.length > 0 && counts.ok === ids.length ? 0 : (ids.length === 0 ? 0 : 1)
      }
      case "list": {
        const ids = await store.listCaseIds()
        if (ids.length === 0) {
          stdout("no cases")
          return 0
        }
        for (const id of ids.slice().reverse()) {
          let line
          try {
            const { loaded, result } = await describe(id)
            line = id + " · " + result.status + " · " + loaded.header.question
          } catch (error) {
            line = id + " · UNREADABLE · " + error.message
          }
          stdout(line)
        }
        return 0
      }
      case "consent": {
        const [caseId] = rest
        if (!caseId) throw new UsageError("consent needs <caseID>")
        if (typeof flags.reason !== "string") throw new UsageError("consent needs --reason")
        const before = await describe(caseId)
        stdout("consenting to: " + externalChecksText(before.projection.latestClaim))
        const loaded = await store.append(caseId, "cli:consent", (entries) =>
          addCommand(entries, { command: "consent", reason: flags.reason }, nowIso()))
        const projection = project(loaded.entries)
        stdout(renderCase(loaded, projection, derive(projection, { chainState: loaded.chain.state })))
        return 0
      }
      case "waive": {
        const [caseId, ...ids] = rest
        if (!caseId || ids.length === 0) throw new UsageError("waive needs <caseID> <checkID...>")
        if (typeof flags.reason !== "string") throw new UsageError("waive needs --reason")
        const loaded = await store.append(caseId, "cli:waive", (entries) =>
          addCommand(entries, { command: "waive", waivedIds: ids, reason: flags.reason }, nowIso()))
        const projection = project(loaded.entries)
        stdout(renderCase(loaded, projection, derive(projection, { chainState: loaded.chain.state })))
        return 0
      }
      case "override": {
        const [caseId, reviewId] = rest
        if (!caseId || !reviewId) throw new UsageError("override needs <caseID> <reviewID>")
        if (typeof flags.reason !== "string") throw new UsageError("override needs --reason")
        const loaded = await store.append(caseId, "cli:override", (entries) =>
          addCommand(entries, { command: "override", reviewId, reason: flags.reason }, nowIso()))
        const projection = project(loaded.entries)
        stdout(renderCase(loaded, projection, derive(projection, { chainState: loaded.chain.state })))
        return 0
      }
      case "reanchor": {
        const [caseId] = rest
        if (!caseId) throw new UsageError("reanchor needs <caseID>")
        if (typeof flags.reason !== "string") throw new UsageError("reanchor needs --reason")
        const before = await describe(caseId)
        if (before.loaded.chain.state === "broken") {
          throw new UsageError("the chain is internally broken at row " + before.loaded.chain.brokenAt + "; restore it from evidence instead")
        }
        stdout("old anchor: " + JSON.stringify(before.loaded.chain.anchor) + " · current head: " + before.loaded.chain.head)
        const loaded = await store.append(caseId, "cli:reanchor", (entries) =>
          addCommand(entries, { command: "reanchor", reason: flags.reason }, nowIso()), { allowMismatch: true })
        const projection = project(loaded.entries)
        stdout(renderCase(loaded, projection, derive(projection, { chainState: loaded.chain.state })))
        return 0
      }
      case undefined:
        throw new UsageError(USAGE)
      default:
        throw new UsageError("unknown command: " + name + "\n" + USAGE)
    }
  } catch (error) {
    if (error instanceof UsageError || error.code === "LEDGER_INVALID") {
      stderr(error.message)
      return 2
    }
    stderr("truth: " + error.message)
    return 1
  }
}