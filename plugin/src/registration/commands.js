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

        if (["show", "rereview", "reanchor", "waive", "budget", "overrule", "rollback"].includes(parsed.kind)) {
          let described
          try { described = await cases.describe(parsed.caseId) } catch (error) { return say(rejection(error)) }
          if (described.state === "missing") return say("Unknown case: " + parsed.caseId)
          if (parsed.kind === "show") return say(renderCase(described))
          try {
            if (parsed.kind === "rereview") {
              const result = await cases.rereview(parsed.caseId, provenance("rereview", { caseId: parsed.caseId }))
              return say("Rereview recorded on " + parsed.caseId + ": waived " + (result.waivedIds.length ? result.waivedIds.join(", ") : "nothing")
                + "; the review budget is reset and the chain is re-anchored. " + statusLine(parsed.caseId, result.evaluation))
            }
            if (parsed.kind === "reanchor") {
              const result = await cases.reanchor(parsed.caseId, provenance("reanchor", { caseId: parsed.caseId }))
              return say("Re-anchored " + parsed.caseId + " at the human-verified state. " + statusLine(parsed.caseId, result.evaluation))
            }
            if (parsed.kind === "waive") {
              const result = await cases.waive(parsed.caseId, parsed.ids, provenance("waive", { caseId: parsed.caseId, ids: parsed.ids }))
              return say("Waived " + parsed.ids.join(", ") + " on " + parsed.caseId + ". " + statusLine(parsed.caseId, result.evaluation))
            }
            if (parsed.kind === "budget") {
              const result = await cases.budgetReset(parsed.caseId, provenance("budget reset", { caseId: parsed.caseId }))
              return say("Review budget reset for the current content key on " + parsed.caseId + ". " + statusLine(parsed.caseId, result.evaluation))
            }
            if (parsed.kind === "overrule") {
              const result = await cases.overrule(parsed.caseId, parsed.reviewId, parsed.reason, provenance("overrule", { caseId: parsed.caseId, reviewId: parsed.reviewId, reason: parsed.reason }))
              return say("Overruled " + parsed.reviewId + " on " + parsed.caseId + " with the reason recorded; history is unchanged. " + statusLine(parsed.caseId, result.evaluation))
            }
            if (parsed.kind === "rollback") {
              const result = await cases.rollback(parsed.caseId, parsed.verdictId, provenance("rollback", { caseId: parsed.caseId, verdictId: parsed.verdictId }))
              return say("Rolled back to " + parsed.verdictId + " on " + parsed.caseId + "; the historical verdict is current again. " + statusLine(parsed.caseId, result.evaluation))
            }
          } catch (error) { return say(rejection(error)) }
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
            "1. Restate the user's question in one sentence and state what they will do with the answer (understand, publish, act, correct). Do not record entries yet.",
            "2. Choose a depth and state it:",
            "   - quick: exploratory or answerable with 1-2 read-only checks. Record the quick path, then stop at the honest status and report. Do not start reviewers.",
            "   - full: the claim will be acted on or published, the user explicitly asked for FOUND or review, or the case corrects an existing one.",
            "   If the intent is ambiguous or the claim is consequential and the user has not chosen, ask ONE question with the question tool: Quick answer (no reviewers) / Full review (two reviewers, slower) / Cancel. Wait for the answer. If the intent is clearly quick and low-stakes, state that and proceed without blocking; offer full at the end.",
            "",
            "Quick path (default):",
            "3. Read the rulebook and at most one relevant playbook. Classify the truthType with a rationale (truth_classify).",
            "4. Record a testable hypothesis with an IF-THEN prediction and a read-only test design (truth_hypothesis), before evidence.",
            "5. Gather evidence with source, ref, claim, tier and accessedAt where relevant (truth_evidence). For runtime facts, prefer actual calls and registries over documents.",
            "6. Attack the claim: record a counterexample (truth_falsify outcome survives). Resolve it only with a withstood entry that names the counterexample id.",
            "7. Record the verdict with claim, confidence, requested status, falsification test and predictionOutcome (truth_verdict).",
            "8. Report answer first, then the derived status, then only the missing conditions that matter. Do not start reviewers. End with one line: 'For independent review, say full.'",
            "",
            "Full path (only after the user confirms or explicitly asked):",
            "9. Start BOTH reviewers (" + deps.reviewerIds.join(" and ") + ") with the subagent tool. Give each the case id, the case file path, and the current content key K as reviewedKey. Tell each to read the file itself, re-check the refs, replicate independently and record exactly one truth_peer_review.",
            "10. End your turn after starting them. Reviewer results arrive asynchronously; do not claim reviews you have not received. When a background result arrives, compare it with the verdict; if it challenges or refutes, record a new verdict with predictionOutcome and explain.",
            "11. Calibration is the human's. Do not record truth_calibrate on the human's behalf.",
            "",
            "The requested status is an upper bound; never present it as derived. The full procedure is for claims you will act on, publish, or use to correct a case. Exploratory judgment stops at PROBABLE with the missing conditions named.",
          ].join("\n")
          return send(prompt)
        } catch (error) {
          return say(rejection(error))
        }
      },
    })
  })]
}
