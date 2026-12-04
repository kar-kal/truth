// registration/commands.js — the /case command on the new ledger. The procedure
// prompt carries the D10-approved order: the verdict is recorded (step 8) before the
// reviews (step 9) bind to it, and reviewers get the case file path plus the content
// key K. /case rereview is the human healing path.
import { randomBytes } from "node:crypto"
import { join } from "node:path"
import { readRules, RULES_DIR, RULE_FILES } from "../adapters/rules.js"
import { SUMMARY, USAGE, parseCommand } from "../core/grammar.js"
import { REVIEWER_IDS } from "../core/roles.js"
import { loadCase } from "../adapters/caseFile.js"

export async function defineCommand(ctx, deps, cases) {
  const [rulebook, playbooks] = RULE_FILES.map((file) => join(RULES_DIR, file))

  return [await ctx.command.transform((editor) => {
    editor.add({
      name: "case",
      description: SUMMARY,
      execute: async (input) => {
        const parsed = parseCommand(input.prompt?.text)
        const say = (text) => ctx.session.synthetic({ sessionID: input.sessionID, text })
        const send = (text) => ctx.session.prompt({ ...input.prompt, sessionID: input.sessionID, text, delivery: input.delivery })

        // A reserved word used wrongly fails closed: it never opens a case.
        if (parsed.kind === "usage") return say(parsed.expected ? parsed.expected + "\n\n" + USAGE : USAGE)
        if (parsed.kind === "rules") return say(await readRules())

        if (parsed.kind === "ledger") {
          const ids = await cases.listCaseIds()
          const lines = ["TRUTH LEDGER · " + cases.casesDir, "cases: " + ids.length]
          let legacy = 0
          for (const id of ids.slice(-deps.config.ledgerLimit).reverse()) {
            let loaded
            try {
              loaded = await loadCase(cases.casesDir, id, { headStore: deps.headStore })
            } catch {
              legacy += 1
              continue
            }
            lines.push("- " + id + " · derived=" + (loaded ? loaded.derived.status : "?") + " · entries=" + (loaded ? loaded.record.entries.length : 0))
          }
          if (legacy) lines.push("(skipped " + legacy + " legacy case file(s) from the previous engine; they migrate only on the owner's request)")
          return say(lines.join("\n"))
        }

        if (parsed.kind === "case-id") {
          const k = await cases.kOf(parsed.caseId)
          if (k.state === "legacy") return say("Case " + parsed.caseId + " is a legacy case from the previous engine; it migrates only on the owner's request.")
          if (k.state === "missing") return say("Unknown case: " + parsed.caseId)
          return say("Case " + parsed.caseId + " exists (K " + k.k.slice(0, 12) + "…). Use /case verify " + parsed.caseId)
        }

        if (parsed.kind === "rereview") {
          const r = await cases.rereview(parsed.caseId, input.sessionID)
          if (!r.ok) {
            if (r.kind === "unknown") return say("Unknown case: " + parsed.caseId)
            if (r.kind === "legacy") return say("Case " + parsed.caseId + " is a legacy case from the previous engine; it migrates only on the owner's request.")
            if (r.kind === "busy") return say("The case ledger is busy (LedgerBusy); try again.")
            return say("Rereview failed: " + (r.message ?? "unknown"))
          }
          return say("Rereview recorded on " + parsed.caseId + ": waived " + (r.waivedIds.length ? r.waivedIds.join(", ") : "nothing") + "; the review budget is reset and the chain is re-anchored.")
        }

        if (parsed.kind === "verify") {
          const k = await cases.kOf(parsed.caseId)
          if (k.state === "legacy") return say("Case " + parsed.caseId + " is a legacy case from the previous engine; it migrates only on the owner's request.")
          if (k.state === "missing") return say("Unknown case: " + parsed.caseId)
          const caseFile = join(deps.casesDir, parsed.caseId + ".md")
          const prompt = [
            "REVERIFY CASE " + parsed.caseId,
            "CASE FILE: " + caseFile,
            "",
            "Re-verify this case independently.",
            "1. Read the case file and its evidence.",
            "2. Have " + REVIEWER_IDS.join(" AND ") + " review the case: give each the case ID, the case file path, and the content key K printed in the file as reviewedKey.",
            "3. Compare their reviews with the existing verdict.",
            "4. If they overturn it, record a CONTESTED verdict with truth_verdict and explain. If they support it, say so. If the case has no verdict yet, record one with truth_verdict first; the reviews then bind to it.",
            "Calibration is the human's; leave it unchanged.",
          ].join("\n")
          return send(prompt)
        }

        if (parsed.kind === "act") {
          const k = await cases.kOf(parsed.caseId)
          if (k.state === "legacy") return say("Case " + parsed.caseId + " is a legacy case from the previous engine; it migrates only on the owner's request.")
          if (k.state === "missing") return say("Unknown case: " + parsed.caseId)
          const token = randomBytes(deps.config.approvalBytes).toString("hex")
          const r = await cases.mutate(parsed.caseId, "act:" + input.sessionID, (record, entries) => {
            const nowMs = deps.now()
            record.pendingActions = [
              ...(record.pendingActions ?? []).filter((p) => nowMs - p.at <= deps.config.pendingActionTtlMs),
              { token, action: parsed.action, at: nowMs },
            ]
            return entries
          })
          if (!r.ok) return say(r.kind === "unknown" ? "Unknown case: " + parsed.caseId : "Act failed: " + (r.message ?? r.kind))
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

        // open: a fresh case, an anchored chain, and the procedure prompt.
        const r = await cases.create(parsed.question)
        if (!r.ok) return say("Could not open a case: the ledger is busy.")
        const id = r.id
        const caseFile = join(deps.casesDir, id + ".md")
        const prompt = [
          "CASE " + id,
          "QUESTION: " + parsed.question,
          "",
          "Investigate this case in this order:",
          "1. Read the rulebook, " + rulebook + ", and the playbooks, " + playbooks + ".",
          "2. Classify the truthType from the question and record it with truth_classify.",
          "3. If a playbook fits the truthType and the question, follow its evidence and verdict form.",
          "4. Record a testable hypothesis, an IF-THEN prediction and a read-only test design (controls, uncertainty, alternative hypotheses) with truth_hypothesis.",
          "5. Gather evidence with read-only tools and record each item with truth_evidence (source, ref, claim; accessedAt for external sources).",
          "6. Try to falsify the claim and record the attempt with truth_falsify.",
          "7. Verify by a second, independent path and record it with truth_replicate.",
          "8. Compare the evidence with the prediction and record the verdict with truth_verdict (claim, confidence, status, falsificationTest). If the evidence is inconclusive, revise the hypothesis and test again; then record the verdict the evidence supports.",
          "9. Have " + REVIEWER_IDS.join(" or ") + " review the case: give it the case ID, the case file, " + caseFile + ", and the content key K printed in the file as reviewedKey. The review binds to the verdict recorded in step 8.",
          "10. Report the verdict with its derived status, the evidence refs and how to falsify it. If the case calls for an external action, name it in the report; it is performed only through /case act with the human's approval.",
          "Style: professional substance, detective delivery.",
        ].join("\n")
        return send(prompt)
      },
    })
  })]
}
