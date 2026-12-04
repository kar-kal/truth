import { randomBytes } from "node:crypto"
import { join } from "node:path"
import { readRules, RULES_DIR, RULE_FILES } from "./rules.js"
import { withWarning } from "./render.js"
import { STATE_VERSION } from "./state.js"
import { CASE_STATUS, UNKNOWN_TRUTH_TYPE } from "./constants.js"
import { SUMMARY, USAGE, parseCommand } from "./grammar.js"
import { REVIEWER_IDS } from "./roles.js"
const unknownCase = (caseId) => `Unknown case: ${caseId}`


export async function registerCommand(ctx, deps, config) {
  const { load, withLock, writeCase, newId, findCase, key } = deps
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
        if (parsed.kind === "usage") return say(parsed.expected ? `${parsed.expected}\n\n${USAGE}` : USAGE)
        if (parsed.kind === "rules") return say(await readRules())

        const state = await withLock(async () => await load())

        if (parsed.kind === "ledger") {
          const lines = [
            `TRUTH LEDGER · ${key}`,
            `schemaVersion: ${state.schemaVersion ?? STATE_VERSION}`,
            `streak: ${state.streak}`,
            `badges: ${state.badges.join(", ") || "none"}`,
            `cases: ${Object.keys(state.cases).length}`,
          ]
          for (const record of Object.values(state.cases).slice(-config.ledgerLimit)) {
            lines.push(
              `- ${record.id} · ${record.truthType} · ${record.status} · evidence=${record.evidence?.length ?? 0} · verdict=${record.verdict?.status ?? "none"} · calibration=${record.calibration ?? "pending"}`,
            )
          }
          return say(lines.join("\n"))
        }

        if (parsed.kind === "rereview") {
          return say("rereview arrives with the new engine cut-over; this installed build does not support it yet.")
        }

        if (parsed.kind === "case-id") {
          const known = findCase(state, parsed.caseId)
          return say(known ? `Case ${parsed.caseId} exists. Use /case verify ${parsed.caseId}` : unknownCase(parsed.caseId))
        }

        if (parsed.kind === "verify") {
          if (!findCase(state, parsed.caseId)) return say(unknownCase(parsed.caseId))
          const caseFile = deps.caseFile(parsed.caseId)
          const prompt = [
            `REVERIFY CASE ${parsed.caseId}`,
            `CASE FILE: ${caseFile}`,
            "",
            "Re-verify this case independently.",
            "1. Read the case file and its evidence.",
            `2. Have ${REVIEWER_IDS.join(" AND ")} review the case: give each the case ID and the case file path.`,
            "3. Compare their reviews with the existing verdict.",
            "4. If they overturn it, record a CONTESTED verdict with truth_verdict and explain. If they support it, say so. If the case has no verdict yet, record one with truth_verdict first; the reviews then bind to it.",
            "Calibration is the human's; leave it unchanged.",
          ].join("\n")
          return send(prompt)
        }

        if (parsed.kind === "act") {
          if (!findCase(state, parsed.caseId)) return say(unknownCase(parsed.caseId))
          const { caseId, action } = parsed
          const token = randomBytes(config.approvalBytes).toString("hex")
          await withLock(async () => {
            const s = await load()
            const record = findCase(s, caseId)
            if (!record) return
            record.pendingActions = Array.isArray(record.pendingActions) ? record.pendingActions : []
            record.pendingActions.push({ token, action, at: new Date().toISOString() })
            await deps.save(s)
            await writeCase(record.id, record)
          })
          const prompt = [
            `ACTION REQUEST FOR CASE ${caseId}`,
            `ACTION: ${action}`,
            `CONSENT TOKEN: ${token}`,
            "",
            "This action may change external state. Do not perform it before the human says Yes.",
            "1. Ask the human with the question tool: 'Approve this action? Yes / Edit / Cancel'.",
            "2. Yes: perform the action, then record it with truth_consent (caseId, the exact ACTION, the CONSENT TOKEN, decision approve).",
            "3. Edit: revise the action and rerun /case act for a new token, then ask again. Cancel: record decision reject with truth_consent and stop.",
          ].join("\n")
          return send(prompt)
        }

        const { id, record } = await withLock(async () => {
          const s = await load()
          const id = newId(s)
          const record = {
            id,
            question: parsed.question,
            truthType: UNKNOWN_TRUTH_TYPE,
            classification: null,
            scientific: null,
            replications: [],
            peerReviews: [],
            consents: [],
            pendingActions: [],
            status: CASE_STATUS.OPEN,
            createdAt: new Date().toISOString(),
            evidence: [],
            verdict: null,
            falsifications: [],
            calibration: null,
          }
          s.cases[id] = record
          await deps.save(s)
          return { id, record }
        })
        const caseFile = deps.caseFile(id)
        const writeWarning = await writeCase(id, record)

        const prompt = [
          ...(writeWarning ? [`WARNING: ${writeWarning}`] : []),
          `CASE ${id}`,
          `QUESTION: ${record.question}`,
          "",
          "Investigate this case in this order:",
          `1. Read the rulebook, ${rulebook}, and the playbooks, ${playbooks}.`,
          "2. Classify the truthType from the question and record it with truth_classify.",
          "3. If a playbook fits the truthType and the question, follow its evidence and verdict form.",
          "4. Record a testable hypothesis, an IF-THEN prediction and a read-only test design (controls, uncertainty, alternative hypotheses) with truth_hypothesis.",
          "5. Gather evidence with read-only tools and record each item with truth_evidence (source, ref, claim; accessedAt for external sources).",
          "6. Try to falsify the claim and record the attempt with truth_falsify.",
          "7. Verify by a second, independent path and record it with truth_replicate.",
          "8. Compare the evidence with the prediction and record the verdict with truth_verdict (claim, confidence, status, falsificationTest). If the evidence is inconclusive, revise the hypothesis and test again; then record the verdict the evidence supports.",
          `9. Have ${REVIEWER_IDS.join(" or ")} review the case: give it the case ID and the case file, ${caseFile}. The review binds to the verdict recorded in step 8.`,
          "10. Report the verdict with its derived status, the evidence refs and how to falsify it. If the case calls for an external action, name it in the report; it is performed only through /case act with the human's approval.",
          "Style: professional substance, detective delivery.",
        ].join("\n")

        return send(prompt)
      },
    })
  })]
}