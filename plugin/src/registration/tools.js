// The truth_* tools. Reviewers may only record a peer review; every other tool is
// rejected for them. A peer review without a reviewer identity fails closed. The
// requested verdict is recorded, but the ledger's derivation is the gate.
import {
  addClassification, addConsent, addEvidence, addFalsify, addHypothesis,
  addReplication, addReview, addVerdict, addCalibration, LedgerError,
} from "../core/ledger.js"
import {
  TRUTH_TYPES, STATUSES, PREDICTION_OUTCOMES, REVIEW_VERDICTS,
  CONSENT_DECISIONS, CALIBRATION_DECISIONS, FALSIFY_OUTCOMES, EVIDENCE_TIERS,
} from "../core/constants.js"
import { provenanceFromCtx } from "./provenance.js"
import { verifyEvidenceArtifact, verifyReplay } from "./artifacts.js"
import { writeReport, rejection } from "./presenter.js"

const codemode = { options: { codemode: true } }
const schema = (properties, required) => ({
  type: "object",
  properties,
  required,
  additionalProperties: false,
})
const withCase = (properties, required) => schema({
  caseId: { type: "string" },
  ...properties,
}, ["caseId", ...required])

export function defineTools(deps, cases) {
  const isReviewer = (agent) => typeof agent === "string" && deps.reviewerIds.includes(agent)
  const nowIso = () => new Date(deps.now()).toISOString()

  function report(toolName, caseId, result) {
    return { content: writeReport(toolName, caseId, result.evaluation) }
  }

  async function write(toolName, input, context, build) {
    if (isReviewer(context?.agent)) {
      return { content: "Rejected: " + context.agent + " is a reviewer and may only record truth_peer_review." }
    }
    const provenance = provenanceFromCtx(context, toolName, input)
    try {
      const result = await cases.mutate(input.caseId, context?.agent ?? "unattributed:" + toolName, build, provenance)
      return report(toolName, input.caseId, result)
    } catch (error) {
      return { content: rejection(error) }
    }
  }

  async function evidence(input, context) {
    let caseRef
    let artifact
    try { artifact = await verifyEvidenceArtifact(input.artifact, deps.locationDir) } catch (error) {
      return { content: rejection(error) }
    }
    if (typeof input.source === "string" && input.source.startsWith("case:")) {
      const targetId = input.source.slice(5)
      if (targetId === input.caseId) return { content: "Rejected: a case cannot cite itself as evidence." }
      let target
      try { target = await cases.describe(targetId) } catch (error) { return { content: rejection(error) } }
      if (target.state !== "ok") return { content: "Rejected: referenced case not found: " + targetId }
      caseRef = { id: targetId, key: target.evaluation.K, status: target.evaluation.status, at: nowIso() }
    }
    return write("truth_evidence", input, context, (entries) => addEvidence(entries, {
      ...input,
      ...(caseRef ? { caseRef } : {}),
      ...(artifact ? { artifact } : {}),
    }, provenanceFromCtx(context, "truth_evidence", input), nowIso()))
  }

  return [
    {
      name: "truth_evidence",
      description: "Attach a structured evidence item to a case. tier is L1-L4 (L1/L2 required for factual/causal/predictive/operational FOUND). source may be 'case:<id>' to cite a prior case; the evidence records that case's K and status.",
      input: withCase({
        source: { type: "string" },
        ref: { type: "string" },
        claim: { type: "string" },
        tier: { type: "string", enum: [...EVIDENCE_TIERS] },
        accessedAt: { type: "string" },
        version: { type: "string" },
        artifact: {
          type: "object",
          properties: {
            kind: { type: "string", enum: ["file", "script", "url", "command"] },
            locator: { type: "string" },
            sha256: { type: "string" },
            capturedAt: { type: "string" },
            command: { type: "string" },
            exitCode: { type: "number" },
            outputSha256: { type: "string" },
            environment: { type: "string" },
          },
          required: ["kind", "locator"],
          additionalProperties: false,
        },
      }, ["source", "ref", "claim", "tier"]),
      ...codemode,
      execute: evidence,
    },
    {
      name: "truth_classify",
      description: "Classify the truthType of a case from evidence and record the rationale.",
      input: withCase({
        truthType: { type: "string", enum: [...TRUTH_TYPES] },
        rationale: { type: "string" },
      }, ["truthType", "rationale"]),
      ...codemode,
      execute: (input, context) => write("truth_classify", input, context, (entries) =>
        addClassification(entries, input, provenanceFromCtx(context, "truth_classify", input), nowIso())),
    },
    {
      name: "truth_hypothesis",
      description: "Record a testable hypothesis, its IF-THEN prediction, and a read-only test design.",
      input: withCase({
        hypothesis: { type: "string" },
        prediction: { type: "string" },
        testDesign: { type: "string" },
        controls: { type: "string" },
        uncertainty: { type: "string" },
        alternatives: { type: "string" },
      }, ["hypothesis", "prediction", "testDesign"]),
      ...codemode,
      execute: (input, context) => write("truth_hypothesis", input, context, (entries) =>
        addHypothesis(entries, input, provenanceFromCtx(context, "truth_hypothesis", input), nowIso())),
    },
    {
      name: "truth_falsify",
      description: "Record a counterexample that survives, or a withstood resolution naming the survives entry it answers. A resolution cannot be recorded without its counterexample.",
      input: withCase({
        counterexample: { type: "string" },
        outcome: { type: "string", enum: [...FALSIFY_OUTCOMES] },
        resolves: { type: "string" },
      }, ["counterexample", "outcome"]),
      ...codemode,
      execute: (input, context) => write("truth_falsify", input, context, (entries) =>
        addFalsify(entries, input, provenanceFromCtx(context, "truth_falsify", input), nowIso())),
    },
    {
      name: "truth_replicate",
      description: "Record the investigator's own second-path replication. It is recorded for the report; it does not satisfy the independent peer-replication condition.",
      input: withCase({
        method: { type: "string" },
        result: { type: "string" },
        independent: { type: "boolean" },
        note: { type: "string" },
        call: { type: "string" },
        outputRef: { type: "string" },
      }, ["method", "result"]),
      ...codemode,
      execute: (input, context) => write("truth_replicate", input, context, (entries) =>
        addReplication(entries, input, provenanceFromCtx(context, "truth_replicate", input), nowIso())),
    },
    {
      name: "truth_verdict",
      description: "Record the verdict (claim, confidence, requested status, predictionOutcome) and get the ledger's derived status plus what is missing.",
      input: withCase({
        claim: { type: "string" },
        confidence: { type: "number" },
        status: { type: "string", enum: [...STATUSES] },
        falsificationTest: { type: "string" },
        predictionOutcome: { type: "string", enum: [...PREDICTION_OUTCOMES] },
      }, ["claim", "confidence", "status", "falsificationTest", "predictionOutcome"]),
      ...codemode,
      execute: (input, context) => write("truth_verdict", input, context, (entries) =>
        addVerdict(entries, input, provenanceFromCtx(context, "truth_verdict", input), nowIso())),
    },
    {
      name: "truth_peer_review",
      description: "Record one independent peer review bound to the current content key K. Only reviewer subagents may call this.",
      input: withCase({
        verdict: { type: "string", enum: [...REVIEW_VERDICTS] },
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
            replay: {
              type: "object",
              properties: {
                command: { type: "string" },
                exitCode: { type: "number" },
                outputSha256: { type: "string" },
                matched: { type: "boolean" },
                outputRef: { type: "string" },
                environment: { type: "string" },
              },
              required: ["command", "exitCode", "matched"],
              additionalProperties: false,
            },
          },
          required: ["call", "outputRef", "predicted", "outcome"],
          additionalProperties: false,
        },
      }, ["verdict", "note", "reviewedKey"]),
      ...codemode,
      execute: async (input, context) => {
        const reviewer = context?.agent
        if (!isReviewer(reviewer)) {
          return { content: "Peer review rejected: only independent reviewer subagents may record peer review; got " + (reviewer ?? "unknown") + "." }
        }
        const provenance = provenanceFromCtx(context, "truth_peer_review", input)
        try {
          let reviewInput = input
          if (input.replication?.replay) {
            reviewInput = {
              ...input,
              replication: {
                ...input.replication,
                replay: await verifyReplay(input.replication.replay, deps.locationDir),
              },
            }
          }
          const result = await cases.mutate(input.caseId, reviewer, (entries) =>
            addReview(entries, reviewInput, provenance, { reviewer, reviewerIds: deps.reviewerIds, at: nowIso() }), provenance)
          return report("truth_peer_review", input.caseId, result)
        } catch (error) {
          return { content: rejection(error) }
        }
      },
    },
    {
      name: "truth_consent",
      description: "Record the consent decision for a pending external action (model-mediated in the default flow).",
      input: withCase({
        action: { type: "string" },
        token: { type: "string" },
        decision: { type: "string", enum: [...CONSENT_DECISIONS] },
        note: { type: "string" },
      }, ["action", "token", "decision"]),
      ...codemode,
      execute: (input, context) => write("truth_consent", input, context, (entries) =>
        addConsent(entries, input, provenanceFromCtx(context, "truth_consent", input), nowIso(), {
          nowMs: deps.now(), ttlMs: deps.config.pendingActionTtlMs,
        })),
    },
    {
      name: "truth_calibrate",
      description: "Record the human acceptance or override of a verdict, including which action it changed (or state that it changed none).",
      input: withCase({
        decision: { type: "string", enum: [...CALIBRATION_DECISIONS] },
        note: { type: "string" },
        action: { type: "string" },
      }, ["decision"]),
      ...codemode,
      execute: (input, context) => write("truth_calibrate", input, context, (entries) =>
        addCalibration(entries, input, provenanceFromCtx(context, "truth_calibrate", input), nowIso())),
    },
  ]
}
