// The command line. It is the only writer of observations: `run` executes the checks
// and appends what the executor reported. There is no command that records a status.
import { join } from "node:path"
import { caseStore, gitHeadStore } from "../store/casestore.js"
import { project } from "../core/projection.js"
import { derive } from "../core/policy.js"
import { addClaim, addCommand, addObservation, addReview } from "../core/ledger.js"
import { runCheck } from "../exec/checks.js"

export class UsageError extends Error {}

const USAGE = [
  "truth init <question>",
  "truth claim <caseID> <claim> --check '<json>' [--check '<json>'] [--human]",
  "truth run <caseID> [--allow-command]",
  "truth review <caseID> --reviewer <name> --verdict support|challenge --note <text>",
  "truth show <caseID>",
  "truth list",
  "truth waive <caseID> <checkID...> --reason <text>",
  "truth override <caseID> <reviewID> --reason <text>",
  "truth reanchor <caseID> --reason <text>",
  "truth packet <caseID>            (blind review packet: claim, checks, observations)",
  "truth doctor                     (check every case file and anchor)",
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

function checkFields(check) {
  const skip = new Set(["id", "type", "expect"])
  return Object.entries(check)
    .filter(([key]) => !skip.has(key))
    .map(([key, value]) => key + "=" + JSON.stringify(value))
    .join(" ")
}

function statusLines(loaded, result) {
  const lines = ["status: " + result.status]
  if (result.raw !== result.status) lines.push("  (derived ladder: " + result.raw + ")")
  for (const reason of result.reasons) lines.push("  - " + reason)
  lines.push("chain: " + loaded.chain.state + " · " + loaded.chain.count + " entries · head " + loaded.chain.head.slice(0, 12))
  return lines
}

function showCase(loaded, projection, result) {
  const lines = [loaded.id + " · " + loaded.header.question, ...statusLines(loaded, result)]
  const claim = projection.latestClaim
  if (claim) {
    lines.push("claim " + claim.id + " (" + claim.origin + "): " + claim.claim)
    lines.push("K: " + projection.claimDigest)
    lines.push("checks:")
    for (const check of claim.checks) {
      const waived = projection.waivedIds.has(check.id) ? " [waived]" : ""
      lines.push("  " + check.id + " " + check.type + " expect=" + check.expect + waived + " " + checkFields(check))
      for (const observation of projection.byCheck.get(check.id) ?? []) {
        lines.push("    " + observation.id + " run " + observation.run + " " + (observation.ok ? "ok" : "VIOLATED") + " · " + observation.detail)
      }
    }
  }
  if (projection.reviews.length) {
    lines.push("reviews:")
    for (const review of projection.reviews) {
      const state = projection.activeChallenges.includes(review) ? "active" : "inactive"
      lines.push("  " + review.id + " " + review.reviewer + " " + review.verdict + " (" + state + "): " + review.note)
    }
  }
  if (projection.commands.length) {
    lines.push("commands:")
    for (const command of projection.commands) lines.push("  " + command.id + " " + command.command + ": " + command.reason)
  }
  return lines.join("\n")
}

// What a reviewer sees: the claim, its checks and the observations. No origin, no
// status, no other reviews, no commands.
function showPacket(loaded, projection) {
  const claim = projection.latestClaim
  if (!claim) throw new UsageError("the case has no claim to review")
  const lines = [
    "BLIND REVIEW PACKET · " + loaded.id,
    "question: " + loaded.header.question,
    "claim: " + claim.claim,
    "K: " + projection.claimDigest,
    "checks:",
  ]
  for (const check of claim.checks) {
    lines.push("  " + check.id + " " + check.type + " expect=" + check.expect + " " + checkFields(check))
    for (const observation of projection.byCheck.get(check.id) ?? []) {
      lines.push("    " + observation.id + " run " + observation.run + " " + (observation.ok ? "ok" : "VIOLATED")
        + " · " + observation.detail + (observation.outputSha256 ? " · output " + observation.outputSha256.slice(0, 16) : ""))
    }
  }
  lines.push("record a review: truth review " + loaded.id + " --reviewer <you> --verdict support|challenge --note <what you checked>")
  return lines.join("\n")
}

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
          addClaim(entries, { claim: words.join(" "), checks, origin }, nowIso()))
        const projection = project(loaded.entries)
        stdout(showCase(loaded, projection, derive(projection, { chainState: loaded.chain.state })))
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
        const results = []
        for (const check of claim.checks) {
          if (check.type === "command" && !flags["allow-command"]) {
            stdout("skipped command check " + check.id + " (pass --allow-command to execute it)")
            continue
          }
          const result = await runCheck(check, { cwd, timeoutMs: check.timeoutMs })
          const blob = result.output ? await store.writeBlob(caseId, result.output) : null
          results.push({ check, result, blob })
        }
        if (results.length === 0) {
          stdout("nothing was run")
          return 0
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
            }, nowIso())
          }
          return next
        })
        const projection = project(loaded.entries)
        stdout(showCase(loaded, projection, derive(projection, { chainState: loaded.chain.state })))
        return 0
      }
      case "review": {
        const [caseId] = rest
        if (!caseId) throw new UsageError("review needs <caseID>")
        if (typeof flags.reviewer !== "string" || typeof flags.verdict !== "string" || typeof flags.note !== "string") {
          throw new UsageError("review needs --reviewer, --verdict and --note")
        }
        const loaded = await store.append(caseId, "cli:review", (entries) =>
          addReview(entries, { reviewer: flags.reviewer, verdict: flags.verdict, note: flags.note }, nowIso()))
        const projection = project(loaded.entries)
        stdout(showCase(loaded, projection, derive(projection, { chainState: loaded.chain.state })))
        return 0
      }
      case "show": {
        const [caseId] = rest
        if (!caseId) throw new UsageError("show needs <caseID>")
        const { loaded, projection, result } = await describe(caseId)
        stdout(showCase(loaded, projection, result))
        return 0
      }
      case "packet": {
        const [caseId] = rest
        if (!caseId) throw new UsageError("packet needs <caseID>")
        const { loaded, projection } = await describe(caseId)
        stdout(showPacket(loaded, projection))
        return 0
      }
      case "doctor": {
        const ids = await store.listCaseIds()
        const counts = { ok: 0, mismatch: 0, none: 0, broken: 0, unreadable: 0 }
        for (const id of ids) {
          try {
            const loaded = await store.read(id)
            const key = loaded.chain.state === "match" ? "ok" : loaded.chain.state
            counts[key] += 1
            stdout(id + " · " + key + " · " + loaded.header.question)
          } catch (error) {
            counts.unreadable += 1
            stdout(id + " · unreadable · " + error.message)
          }
        }
        stdout("cases " + ids.length + " · " + Object.entries(counts).map(([key, value]) => key + " " + value).join(" · "))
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
      case "waive": {
        const [caseId, ...ids] = rest
        if (!caseId || ids.length === 0) throw new UsageError("waive needs <caseID> <checkID...>")
        if (typeof flags.reason !== "string") throw new UsageError("waive needs --reason")
        const loaded = await store.append(caseId, "cli:waive", (entries) =>
          addCommand(entries, { command: "waive", waivedIds: ids, reason: flags.reason }, nowIso()))
        const projection = project(loaded.entries)
        stdout(showCase(loaded, projection, derive(projection, { chainState: loaded.chain.state })))
        return 0
      }
      case "override": {
        const [caseId, reviewId] = rest
        if (!caseId || !reviewId) throw new UsageError("override needs <caseID> <reviewID>")
        if (typeof flags.reason !== "string") throw new UsageError("override needs --reason")
        const loaded = await store.append(caseId, "cli:override", (entries) =>
          addCommand(entries, { command: "override", reviewId, reason: flags.reason }, nowIso()))
        const projection = project(loaded.entries)
        stdout(showCase(loaded, projection, derive(projection, { chainState: loaded.chain.state })))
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
        stdout(showCase(loaded, projection, derive(projection, { chainState: loaded.chain.state })))
        return 0
      }
      case undefined:
        throw new UsageError(USAGE)
      default:
        throw new UsageError("unknown command: " + name + "\n" + USAGE)
    }
  } catch (error) {
    if (error instanceof UsageError) {
      stderr(error.message)
      return 2
    }
    stderr("truth: " + error.message)
    return 1
  }
}