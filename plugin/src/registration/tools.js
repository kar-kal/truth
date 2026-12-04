// registration/tools.js — the truth_* tools on the new ledger (AD-4 semantics).
// Provenance comes from the tool context, never from input (P0 probe S2). A reviewer
// records a peer review and nothing else; peer review requires a reviewer identity and
// fails closed when the identity is unavailable (S6). truth_verdict records the
// requested status and reports the derived one — the derivation is the gate.
import {
  addEvidence, addFalsify, addHypothesis, addVerdict, addReview,
  addClassification, addConsent, addCalibrate, addReplication, ledgerError,
} from "../core/ledger.js"
import { provenanceFromCtx } from "./provenance.js"
import { TRUTH_TYPES, VERDICT_STATUS, REVIEW_VERDICT, CONSENT_DECISION, CALIBRATION_DECISION } from "../core/constants.js"

const rejectReviewer = (agent) => ({ content: "Rejected: " + agent + " is a reviewer and may only record truth_peer_review." })
const unknown = (caseId) => ({ content: "Unknown case: " + caseId })

export function defineTools(deps, cases) {
  const isReviewer = (agent) => typeof agent === "string" && deps.reviewerIds.includes(agent)
  const nowIso = () => new Date(deps.now()).toISOString()

  async function executeWrite(toolName, input, context, build) {
    if (isReviewer(context?.agent)) return rejectReviewer(context.agent)
    const provenance = provenanceFromCtx(context, toolName, input)
    const r = await cases.mutate(input.caseId, context?.agent ?? "unattributed:" + toolName, build, provenance)
    return report(toolName, input.caseId, r)
  }

  function report(toolName, caseId, r) {
    if (!r.ok) {
      if (r.kind === "unknown") return unknown(caseId)
      if (r.kind === "chain") return { content: "Rejected: " + r.message }
      if (r.kind === "invalid") return { content: "Rejected: " + r.message }
      if (r.kind === "busy") return { content: "Rejected: the case ledger is busy (LedgerBusy); nothing was written." }
      return { content: "Rejected: " + (r.message ?? "write failed") }
    }
    const d = r.derived
    const missing = d.missing.length ? " Missing: " + d.missing.join("; ") + "." : ""
    const capped = d.cappedByChain ? " (capped by chain state)" : ""
    return { content: toolName + " recorded on " + caseId + ". Derived status: " + d.status + "." + missing + capped }
  }

  const schema = (properties, required) => ({ type: "object", properties, required, additionalProperties: false })
  const withCase = (props, required) => schema({ caseId: { type: "string" }, ...props }, ["caseId", ...required])

  const codemode = { options: { codemode: true } }

  return [
    {
      name: "truth_evidence",
      description: "Attach a structured evidence item to a case.",
      input: withCase({
        source: { type: "string" },
        ref: { type: "string" },
        claim: { type: "string" },
        accessedAt: { type: "string" },
        version: { type: "string" },
      }, ["source", "ref", "claim"]),
      ...codemode,
      execute: (input, context) => executeWrite("truth_evidence", input, context, (record, entries, provenance) =>
        addEvidence(entries, input, provenance, nowIso())),
    },
    {
      name: "truth_classify",
      description: "Classify the truthType of a case from evidence and record the rationale.",
      input: withCase({
        truthType: { type: "string", enum: [...TRUTH_TYPES] },
        rationale: { type: "string" },
      }, ["truthType", "rationale"]),
      ...codemode,
      execute: (input, context) => executeWrite("truth_classify", input, context, (record, entries, provenance) =>
        addClassification(entries, input, provenance, nowIso())),
    },
    {
      name: "truth_hypothesis",
      description: "Record a testable/refutable hypothesis, its prediction, and the test design.",
      input: withCase({
        hypothesis: { type: "string" },
        prediction: { type: "string" },
        testDesign: { type: "string" },
        controls: { type: "string" },
        uncertainty: { type: "string" },
        alternatives: { type: "string" },
      }, ["hypothesis", "prediction", "testDesign"]),
      ...codemode,
      execute: (input, context) => executeWrite("truth_hypothesis", input, context, (record, entries, provenance) =>
        addHypothesis(entries, input, provenance, nowIso())),
    },
    {
      name: "truth_replicate",
      description: "Record an independent replication or second-path verification.",
      input: withCase({
        method: { type: "string" },
        result: { type: "string" },
        independent: { type: "boolean" },
        note: { type: "string" },
      }, ["method", "result"]),
      ...codemode,
      execute: (input, context) => executeWrite("truth_replicate", input, context, (record, entries, provenance) =>
        addReplication(entries, input, provenance, nowIso())),
    },
    {
      name: "truth_peer_review",
      description: "Record an independent peer review bound to the case's current content key K. Only the reviewer subagents may call this.",
      input: withCase({
        verdict: { type: "string", enum: Object.values(REVIEW_VERDICT) },
        note: { type: "string" },
        reviewedKey: { type: "string" },
        partial: { type: "boolean" },
        addresses: { type: "string" },
        replication: {
          type: "object",
          properties: {
            call: { type: "string" },
            outputRef: { type: "string" },
            predicted: { type: "string" },
            outcome: { type: "string", enum: ["confirmed", "refuted"] },
          },
          required: ["call", "outputRef", "predicted", "outcome"],
          additionalProperties: false,
        },
      }, ["verdict", "note", "reviewedKey"]),
      ...codemode,
      execute: (input, context) => {
        const reviewer = context?.agent
        if (!isReviewer(reviewer)) {
          return { content: "Peer review rejected: only independent reviewer subagents may record peer review; got " + (reviewer ?? "unknown") + "." }
        }
        const provenance = provenanceFromCtx(context, "truth_peer_review", input)
        return cases.mutate(input.caseId, reviewer, (record, entries) =>
          addReview(entries, { ...input, reviewer }, provenance, { reviewerIds: [...deps.reviewerIds], at: nowIso() })
        ).then((r) => report("truth_peer_review", input.caseId, r))
      },
    },
    {
      name: "truth_consent",
      description: "Record the consent decision for a pending external action (model-mediated in the default flow).",
      input: withCase({
        action: { type: "string" },
        token: { type: "string" },
        decision: { type: "string", enum: Object.values(CONSENT_DECISION) },
        note: { type: "string" },
      }, ["action", "token", "decision"]),
      ...codemode,
      execute: (input, context) => executeWrite("truth_consent", input, context, (record, entries) => {
        const pending = (record.pendingActions ?? []).find((p) => p.token === input.token && p.action === input.action)
        if (!pending) throw ledgerError("no matching pending action for this token and action; run /case act first")
        if (deps.now() - pending.at > deps.config.pendingActionTtlMs) throw ledgerError("the pending action has expired; run /case act again")
        record.pendingActions = (record.pendingActions ?? []).filter((p) => p !== pending)
        return addConsent(entries, input, nowIso())
      }),
    },
    {
      name: "truth_verdict",
      description: "Record the verdict (claim, confidence, requested status) and get the ledger's derived status back with what is missing.",
      input: withCase({
        claim: { type: "string" },
        confidence: { type: "number" },
        status: { type: "string", enum: Object.values(VERDICT_STATUS) },
        falsificationTest: { type: "string" },
      }, ["claim", "confidence", "status", "falsificationTest"]),
      ...codemode,
      execute: (input, context) => executeWrite("truth_verdict", input, context, (record, entries, provenance) =>
        addVerdict(entries, input, provenance, nowIso())),
    },
    {
      name: "truth_falsify",
      description: "Record a counterexample (outcome survives) or its resolution (outcome withstood, naming the counterexample it answers).",
      input: withCase({
        counterexample: { type: "string" },
        outcome: { type: "string", enum: ["survives", "withstood"] },
        resolves: { type: "string" },
      }, ["counterexample", "outcome"]),
      ...codemode,
      execute: (input, context) => executeWrite("truth_falsify", input, context, (record, entries, provenance) =>
        addFalsify(entries, input, provenance, nowIso())),
    },
    {
      name: "truth_calibrate",
      description: "Record the human acceptance or override of a verdict (model-mediated in the default flow).",
      input: withCase({
        decision: { type: "string", enum: Object.values(CALIBRATION_DECISION) },
        note: { type: "string" },
      }, ["decision"]),
      ...codemode,
      execute: (input, context) => executeWrite("truth_calibrate", input, context, (record, entries) =>
        addCalibrate(entries, input, nowIso())),
    },
  ]
}
