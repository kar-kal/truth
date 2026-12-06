// The OpenCode server adapter. It talks to the platform only through the context
// passed by @opencode/plugin, so it is SDK-free and testable with a fake context.
// It registers the truth_* tools and the truth-reviewer subagent.
import { join } from "node:path"
import { caseStore, gitHeadStore } from "../store/casestore.js"
import { project } from "../core/projection.js"
import { derive } from "../core/policy.js"
import { addClaim, addObservation, addReview } from "../core/ledger.js"
import { runCheck } from "../exec/checks.js"
import { renderCase } from "../render/case.js"

export const REVIEWER_AGENT = "truth-reviewer"

const REVIEWER_PROMPT = [
  "You are an independent reviewer for a truth case.",
  "Read the case with truth_show, then check its evidence yourself: open the referenced files or run the same read-only checks.",
  "Record exactly one review with truth_review, bound to the current claim: verdict support or challenge, and a note naming what you checked.",
  "You may not record evidence or change the ledger; only the engine writes observations.",
].join("\n")

const nowIso = () => new Date().toISOString()
const reply = (content) => ({ content })
const rejection = (error) => ({ content: "Rejected: " + error.message })
const schema = (properties, required = []) => ({ type: "object", properties, required, additionalProperties: false })

export async function registerTruth(ctx, options = {}) {
  const directory = ctx.location?.directory ?? process.cwd()
  const root = options.root ?? join(directory, ".truth")
  const anchor = options.anchor ?? (process.env.TRUTH_ANCHOR === "git" ? "git" : "sidecar")
  const store = caseStore({
    root,
    ...(anchor === "git" ? { headStore: gitHeadStore({ repo: directory }) } : {}),
  })

  const describe = async (caseId) => {
    const loaded = await store.read(caseId)
    if (!loaded) throw new Error("unknown case: " + caseId)
    const projection = project(loaded.entries)
    const result = derive(projection, { chainState: loaded.chain.state })
    return { loaded, projection, result }
  }

  const reviewerAllowed = new Set(["truth_review", "truth_show"])
  const guard = (context, toolName) => {
    if (context?.agent === REVIEWER_AGENT && !reviewerAllowed.has(toolName)) {
      throw new Error(context.agent + " is a reviewer and may only read the case and record truth_review")
    }
  }

  const definitions = [
    {
      name: "case",
      description: "Open a new truth case for a question and return its id.",
      input: schema({ question: { type: "string" } }, ["question"]),
      execute: async (input) => reply((await store.create(input.question)).id),
    },
    {
      name: "claim",
      description: "Record a claim with the checks that would decide it. The engine runs the checks; the model cannot record an observation or a status.",
      input: schema({
        caseId: { type: "string" },
        claim: { type: "string" },
        checks: { type: "array", minItems: 1, items: { type: "object" } },
      }, ["caseId", "claim", "checks"]),
      execute: async (input, context) => {
        guard(context, "truth_claim")
        const loaded = await store.append(input.caseId, "opencode:claim", (entries) =>
          addClaim(entries, { ...input, origin: "model" }, nowIso()))
        const projection = project(loaded.entries)
        return reply(renderCase(loaded, projection, derive(projection, { chainState: loaded.chain.state })))
      },
    },
    {
      name: "run",
      description: "Execute the checks of the latest claim and record the engine's observations. Command checks run only with allowCommand: true.",
      input: schema({
        caseId: { type: "string" },
        allowCommand: { type: "boolean" },
      }, ["caseId"]),
      execute: async (input, context) => {
        guard(context, "truth_run")
        const { loaded } = await describe(input.caseId)
        if (loaded.chain.state !== "match") throw new Error("the ledger does not match its anchor (" + loaded.chain.state + "); a human reanchor is required")
        const claim = project(loaded.entries).latestClaim
        if (!claim) throw new Error("the case has no claim; record one first")
        const outcomes = []
        for (const check of claim.checks) {
          if (check.type === "command" && input.allowCommand !== true) continue
          const outcome = await runCheck(check, { cwd: directory, timeoutMs: check.timeoutMs })
          const blob = outcome.output ? await store.writeBlob(input.caseId, outcome.output) : null
          outcomes.push({ check, outcome, blob })
        }
        if (outcomes.length === 0) return reply("nothing was run: command checks need allowCommand: true")
        const next = await store.append(input.caseId, "opencode:run", (entries) => {
          let list = entries
          for (const { check, outcome, blob } of outcomes) {
            list = addObservation(list, {
              checkId: check.id,
              ok: outcome.ok,
              detail: outcome.detail,
              outputSha256: outcome.outputSha256,
              ...(blob ? { blob: blob.ref } : {}),
              durationMs: outcome.durationMs,
            }, nowIso())
          }
          return list
        })
        const projection = project(next.entries)
        return reply(renderCase(next, projection, derive(projection, { chainState: next.chain.state })))
      },
    },
    {
      name: "review",
      description: "Record one independent review bound to the current claim. Reviewer subagents only; the reviewer identity comes from the agent, not from input.",
      input: schema({
        caseId: { type: "string" },
        verdict: { type: "string", enum: ["support", "challenge"] },
        note: { type: "string" },
      }, ["caseId", "verdict", "note"]),
      execute: async (input, context) => {
        const reviewer = context?.agent
        if (typeof reviewer !== "string" || reviewer.length === 0) throw new Error("a review needs a reviewer identity")
        const loaded = await store.append(input.caseId, "opencode:review", (entries) =>
          addReview(entries, { caseId: input.caseId, verdict: input.verdict, note: input.note, reviewer }, nowIso()))
        const projection = project(loaded.entries)
        return reply(renderCase(loaded, projection, derive(projection, { chainState: loaded.chain.state })))
      },
    },
    {
      name: "show",
      description: "Show a case: derived status, missing reasons, claim, checks, observations, reviews and commands.",
      input: schema({ caseId: { type: "string" } }, ["caseId"]),
      execute: async (input) => {
        const { loaded, projection, result } = await describe(input.caseId)
        return reply(renderCase(loaded, projection, result))
      },
    },
    {
      name: "list",
      description: "List the cases in this project with their derived status.",
      input: schema({}),
      execute: async () => {
        const ids = await store.listCaseIds()
        if (ids.length === 0) return reply("no cases")
        const lines = []
        for (const id of ids.slice().reverse()) {
          try {
            const { loaded, result } = await describe(id)
            lines.push(id + " · " + result.status + " · " + loaded.header.question)
          } catch (error) {
            lines.push(id + " · UNREADABLE · " + error.message)
          }
        }
        return reply(lines.join("\n"))
      },
    },
  ]

  const wrap = (fn) => async (input, context) => {
    try {
      return await fn(input, context)
    } catch (error) {
      return rejection(error)
    }
  }

  const toolRegistration = await ctx.tool.transform((editor) => {
    editor.namespace({ name: "truth", description: "Evidence-led truth cases: the model proposes checks, the engine runs them, the ledger derives the status." })
    for (const tool of definitions) {
      editor.add({
        name: tool.name,
        description: tool.description,
        input: tool.input,
        options: { namespace: "truth", codemode: true },
        execute: wrap(tool.execute),
      })
    }
  })

  let agentRegistration = null
  if (ctx.agent?.transform) {
    agentRegistration = await ctx.agent.transform((editor) => {
      editor.update(REVIEWER_AGENT, (agent) => {
        agent.description = "Independent reviewer for truth cases: reads a case, checks its evidence and records one review bound to the current claim."
        agent.mode = "subagent"
        agent.system = REVIEWER_PROMPT
      })
    })
  }

  return async () => {
    await toolRegistration?.dispose?.()
    await agentRegistration?.dispose?.()
  }
}