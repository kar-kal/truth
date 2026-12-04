// The /case command. Reserved words used wrongly never open a case. The procedure
// prompt carries the layered policy and the asynchronous reviewer round contract.
import { randomBytes } from "node:crypto"
import { join } from "node:path"
import { readRules, RULES_DIR, RULE_FILES } from "../adapters/rules.js"
import { renderCase } from "../adapters/render.js"
import { SUMMARY, USAGE, parseCommand } from "../core/grammar.js"
import { commandProvenance } from "./provenance.js"
import { rejection, statusLine } from "./presenter.js"

export async function defineCommand(ctx, deps, cases) {
  const [rulebook, playbooks] = RULE_FILES.map((file) => join(RULES_DIR, file))
  const stamp = () => new Date(deps.now()).toISOString()

  return [await ctx.command.transform((editor) => {
    editor.add({
      name: "case",
      description: SUMMARY,
      execute: async (input) => {
        const parsed = parseCommand(input.prompt?.text)
        const say = (text) => ctx.session.synthetic({ sessionID: input.sessionID, text })
        const send = (text) => ctx.session.prompt({ ...input.prompt, sessionID: input.sessionID, text, delivery: input.delivery })
        const provenance = (command, payload) => commandProvenance(command, input.sessionID, payload)

        if (parsed.kind === "usage") return say(parsed.expected ? parsed.expected + "\n\n" + USAGE : USAGE)
        if (parsed.kind === "rules") return say(await readRules())

        if (parsed.kind === "ledger") {
          try {
            const result = await cases.list(parsed.query)
            const lines = ["TRUTH LEDGER · " + deps.casesDir, "cases: " + result.total]
            for (const row of result.rows) lines.push("- " + row.id + " · " + row.evaluation.status + " · entries=" + row.entries + " · " + row.question)
            if (result.legacy) lines.push("(skipped " + result.legacy + " legacy case file(s) from the previous engine; they migrate only on the owner's request)")
            if (parsed.query) lines.unshift("filter: " + parsed.query)
            return say(lines.join("\n"))
          } catch (error) {
            return say(rejection(error))
          }
        }

        if (parsed.kind === "case-id") {
          try {
            const described = await cases.describe(parsed.caseId)
            if (described.state === "missing") return say("Unknown case: " + parsed.caseId)
            return say(statusLine(parsed.caseId, described.evaluation) + "\nUse /case show " + parsed.caseId)
          } catch (error) {
            return say(rejection(error))
          }
        }

        if (parsed.kind === "rules") return say(await readRules())

        if (["show", "verify", "rereview", "reanchor", "waive", "budget", "overrule", "rollback"].includes(parsed.kind)) {
          let described
          try { described = await cases.describe(parsed.caseId) } catch (error) { return say(rejection(error)) }
          if (described.state === "missing") return say("Unknown case: " + parsed.caseId)
          if (parsed.kind === "show") return say(renderCase(described))
          if (parsed.kind === "rereview") {
            try {
              const result = await cases.rereview(parsed.caseId, provenance("rereview", { caseId: parsed.caseId }))
              return say("Rereview recorded on " + parsed.caseId + ": waived " + (result.waivedIds.length ? result.waivedIds.join(", ") : "nothing")
                + "; the review budget is reset and the chain is re-anchored. " + statusLine(parsed.caseId, result.evaluation))
            } catch (error) { return say(rejection(error)) }
          }
          if (parsed.kind === "reanchor") {
            try {
              const result = await cases.reanchor(parsed.caseId, provenance("reanchor", { caseId: parsed.caseId }))
              return say("Re-anchored " + parsed.caseId + " at the human-verified state. " + statusLine(parsed.caseId, result.evaluation))
            } catch (error) { return say(rejection(error)) }
          }
          if (parsed.kind === "waive") {
            try {
              const result = await cases.waive(parsed.caseId, parsed.ids, provenance("waive", { caseId: parsed.caseId, ids: parsed.ids }))
              return say("Waived " + parsed.ids.join(", ") + " on " + parsed.caseId + ". " + statusLine(parsed.caseId, result.evaluation))
            } catch (error) { return say(rejection(error)) }
          }
          if (parsed.kind === "budget") {
            try {
              const result = await cases.budgetReset(parsed.caseId, provenance("budget reset", { caseId: parsed.caseId }))
              return say("Review budget reset for the current content key on " + parsed.caseId + ". " + statusLine(parsed.caseId, result.evaluation))
            } catch (error) { return say(rejection(error)) }
          }
          if (parsed.kind === "overrule") {
            try {
              const result = await cases.overrule(parsed.caseId, parsed.reviewId, parsed.reason, provenance("overrule", { caseId: parsed.caseId, reviewId: parsed.reviewId, reason: parsed.reason }))
              return say("Overruled " + parsed.reviewId + " on " + parsed.caseId + " with the reason recorded; history is unchanged. " + statusLine(parsed.caseId, result.evaluation))
            } catch (error) { return say(rejection(error)) }
          }
          if (parsed.kind === "rollback") {
            try {
              const result = await cases.rollback(parsed.caseId, parsed.verdictId, provenance("rollback", { caseId: parsed.caseId, verdictId: parsed.verdictId }))
              return say("Rolled back to " + parsed.verdictId + " on " + parsed.caseId + "; the historical verdict is current again. " + statusLine(parsed.caseId, result.evaluation))
            } catch (error) { return say(rejection(error)) }
          }
          const caseFile = cases.fileOf(parsed.caseId)
          const prompt = [
            "REVERIFY CASE " + parsed.caseId,
            "CASE FILE: " + caseFile,
            "CURRENT CONTENT KEY K: " + described.evaluation.K,
            "",
            "Re-verify this case independently.",
            "1. Read the case file; do not trust a paraphrase of it.",
            "2. If the case has no verdict, record one with truth_verdict first; the reviews must bind to the resulting K.",
            "3. Start BOTH reviewers (" + deps.reviewerIds.join(" and ") + ") with the subagent tool. Give each exactly: the case id, the case file path, and the content key printed in the file as reviewedKey.",
            "4. End your turn after starting them. Reviewer results arrive asynchronously as background results; do not claim reviews you have not received.",
            "5. When a background result arrives, compare it with the verdict. A support review needs a checkable reference and, if it claims a replication, the replication block. A challenge or refuted replication means record a new verdict (CONTESTED or revised) with predictionOutcome and explain the change.",
            "Calibration is the human's; leave it unchanged.",
          ].join("\n")
          return send(prompt)
        }

        if (parsed.kind === "act") {
          let described
          try { described = await cases.describe(parsed.caseId) } catch (error) { return say(rejection(error)) }
          if (described.state === "missing") return say("Unknown case: " + parsed.caseId)
          const token = randomBytes(deps.config.approvalBytes).toString("hex")
          try {
            await cases.act(parsed.caseId, parsed.action, token, provenance("act", { caseId: parsed.caseId, action: parsed.action }))
          } catch (error) { return say(rejection(error)) }
          const prompt = [
            "ACTION REQUEST FOR CASE " + parsed.caseId,
            "ACTION: " + parsed.action,
            "CONSENT TOKEN: " + token,
            "",
            "This action may change external state. Do not perform it before the human says Yes.",
            "1. Ask the human with the question tool: 'Approve this action? Yes / Edit / Cancel'.",
            "2. Yes: perform the action, then record it with truth_consent (caseId, the exact ACTION, the CONSENT TOKEN, decision approve).",
            "3. Edit: revise the action and rerun /case act for a new token, then ask again. Cancel: record decision reject with truth_consent and stop.",
          ].join("\n")
          return send(prompt)
        }

        const question = parsed.question.trim()
        if (!question) return say(USAGE)
        try {
          const created = await cases.create(question)
          const id = created.loaded.id
          const caseFile = cases.fileOf(id)
          const prompt = [
            "CASE " + id,
            "QUESTION: " + question,
            "CASE FILE: " + caseFile,
            "RULEBOOK: " + rulebook,
            "PLAYBOOKS: " + playbooks,
            "",
            "Investigate this case in this order. Record each step with the truth_* tools; the ledger derives the status, so never state a stronger status than it returns.",
            "1. Read the rulebook and the playbooks. Classify the truthType with a rationale (truth_classify).",
            "2. Record a testable hypothesis with an IF-THEN prediction and a read-only test design (truth_hypothesis).",
            "3. Gather evidence with source, ref, claim and accessedAt where relevant (truth_evidence). For runtime facts, prefer actual tool calls and registries over documents.",
            "4. Attack the claim: record a counterexample (truth_falsify outcome survives). Resolve it only with a withstood entry that names the counterexample id.",
            "5. Record your own second-path replication (truth_replicate). It is for the report; it is not the independent peer replication.",
            "6. Record the verdict with claim, confidence, requested status, falsification test, and predictionOutcome (truth_verdict).",
            "7. Start BOTH reviewers (" + deps.reviewerIds.join(" and ") + ") with the subagent tool. Give each the case id, the case file path, and the current content key K as reviewedKey. Tell each to read the file itself, re-check the refs, replicate independently, and record exactly one truth_peer_review.",
            "8. End your turn after starting them. Their results arrive asynchronously. When a background result arrives, compare it with the verdict; if it challenges or refutes, record a new verdict with predictionOutcome and explain.",
            "9. Calibration is the human's. Do not record truth_calibrate on the human's behalf.",
            "",
            "Layering: the full procedure is for claims you will act on, publish, or use to correct an existing case. Exploratory working judgment may stop at PROBABLE; say what is missing instead of recording ceremony just to reach FOUND.",
          ].join("\n")
          return send(prompt)
        } catch (error) {
          return say(rejection(error))
        }
      },
    })
  })]
}
