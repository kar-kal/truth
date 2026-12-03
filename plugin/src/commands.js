import { randomBytes } from "node:crypto"
import { join } from "node:path"
import { readRules, RULES_DIR, RULE_FILES } from "./rules.js"
import { withWarning } from "./render.js"
import { STATE_VERSION } from "./state.js"
import { CASE_STATUS, UNKNOWN_TRUTH_TYPE } from "./constants.js"
import { USAGE, parseCommand } from "./grammar.js"
import { REVIEWER_IDS } from "./roles.js"

export async function registerCommand(ctx, deps, config) {
  const { load, withLock, writeCase, newId, findCase, key } = deps

  return [await ctx.command.transform((editor) => {
    editor.add({
      name: "case",
      description: "Open a truth case or inspect the ledger: /case <task>, /case ledger, /case rules, /case verify <id>, /case act <id> <action>",
      execute: async (input) => {
        const parsed = parseCommand(input.prompt?.text)
        const say = (text) => ctx.session.synthetic({ sessionID: input.sessionID, text })
        const send = (text) => ctx.session.prompt({ ...input.prompt, sessionID: input.sessionID, text, delivery: input.delivery })

        // Reserved words fail closed: a typo never opens a case.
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

        if (parsed.kind === "case-id") {
          const known = findCase(state, parsed.caseId)
          return say(known ? `Case ${parsed.caseId} exists. Use /case verify ${parsed.caseId}` : `Unknown case: ${parsed.caseId}`)
        }

        if (parsed.kind === "verify") {
          if (!findCase(state, parsed.caseId)) return say(`Unknown case: ${parsed.caseId}`)
          const caseFile = deps.caseFile(parsed.caseId)
          const prompt = [
            `REVERIFY CASE ${parsed.caseId}`,
            `CASE FILE: ${caseFile}`,
            "",
            "Re-verify this case independently.",
            "1. Read the case file and its evidence.",
            `2. Launch ${REVIEWER_IDS.join(" AND ")} with the subagent tool. Each must read the case file and record truth_peer_review. Do NOT call truth_peer_review yourself.`,
            "3. Compare the two reviews with the existing verdict.",
            "4. If the reviews overturn the verdict, use truth_verdict with status CONTESTED and explain. If they support it, report that. If the case has no verdict, write one after the reviews.",
            "5. Do not change calibration; that is human-only.",
          ].join("\n")
          return send(prompt)
        }

        if (parsed.kind === "act") {
          if (!findCase(state, parsed.caseId)) return say(`Unknown case: ${parsed.caseId}`)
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
            "This action may change external state. Follow consent strictly:",
            "1. Use the question tool to ask the human: 'Approve this action? Yes / Edit / Cancel'.",
            "2. Only if the human answers Yes, perform the action and record truth_consent with caseId, the exact ACTION above, the CONSENT TOKEN above, and decision approve.",
            "3. If Edit, revise the action and re-run /case act to obtain a new token, then ask again. If Cancel, record truth_consent with decision reject and stop.",
            "4. Never perform a write operation before explicit human approval.",
            "5. truth_consent without a matching pending token/action is rejected by the tool.",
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
        const writeWarning = await writeCase(id, record)

        let contextLine = ""
        try {
          const vcs = await ctx.vcs.get()
          contextLine = `\nRepository context: branch=${vcs?.branch?.current ?? "unknown"}`
        } catch {
          contextLine = "\nRepository context: unavailable"
        }

        const rulesToRead = RULE_FILES.map((file) => join(RULES_DIR, file)).join(" and ")
        const prompt = [
          ...(writeWarning ? [`WARNING: ${writeWarning}`] : []),
          `CASE ${id}`,
          `QUESTION: ${record.question}`,
          contextLine,
          "",
          "Investigate this case as a detective.",
          `0. Read the truth rules with the read tool: ${rulesToRead}.`,
          "1. Classify truthType from question and evidence; use truth_classify with rationale; never assume factual.",
          "1b. Formulate a testable, refutable hypothesis and an IF-THEN prediction. Design a read-only test with variables/controls. Use truth_hypothesis with hypothesis/prediction/testDesign/controls/uncertainty/alternatives.",
          "2. Gather evidence with available read-only tools. Each item needs source/ref/claim. If the claim reaches outside the repository, actively search authoritative external sources and record URL with accessedAt; if the question is about this engine itself, use API registries, logs and actual session tool calls as runtime evidence.",
          "3. Use truth_evidence for every evidence item (include accessedAt/version for external sources).",
          "4. Try at least one counterexample, including external contradicting evidence when relevant, and use truth_falsify.",
          "4b. Verify by a second independent path and record it with truth_replicate.",
          `4c. Launch ${REVIEWER_IDS.join(" or ")} with the subagent tool. Give it only the case ID, ask it to read the case file itself and record truth_peer_review, and tell it to record its review before it runs out of steps. Do NOT call truth_peer_review yourself; only the reviewer subagent can.`,
          "5. Compare observed evidence with the prediction and use truth_verdict with claim/confidence/status/falsificationTest. If inconclusive, revise the hypothesis and retest, but still record a verdict reflecting the current evidence.",
          "5b. FOUND requires a prediction check, one replication, and one independent subagent peer review. Human Accept/Override is calibration, not peer review.",
          "6. Report the verdict in chat with evidence refs and how to falsify it.",
          "If evidence is insufficient, use status INSUFFICIENT and state exactly what is missing.",
          "Never answer a fact about this project from memory first; open a case and collect evidence.",
          "Style: professional substance, detective but non-rigid delivery.",
        ].join("\n")

        return send(prompt)
      },
    })
  })]
}