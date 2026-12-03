import { withWarning } from "./render.js"
import { consentGuard, consumePending, streakAfter, verdictGate } from "./guards.js"

export async function registerTools(ctx, deps) {
  const { load, withLock, writeCase, findCase } = deps

  return [await ctx.tool.transform((editor) => {
    editor.add({
      name: "truth_evidence",
      description: "Attach a structured evidence item to a case.",
      input: {
        type: "object",
        properties: {
          caseId: { type: "string" },
          source: { type: "string" },
          ref: { type: "string" },
          claim: { type: "string" },
          strength: { type: "string", enum: ["strong", "weak"] },
          accessedAt: { type: "string" },
          version: { type: "string" },
        },
        required: ["caseId", "source", "ref", "claim"],
        additionalProperties: false,
      },
      options: { codemode: true },
      execute: (input) => withLock(async () => {
        const state = await load()
        const record = findCase(state, input.caseId)
        if (!record) return { content: `Unknown case: ${input.caseId}` }
        record.evidence.push({ ...input, at: new Date().toISOString() })
        await deps.save(state)
        const warning = await writeCase(record.id, record)
        return { content: withWarning(`Evidence attached to ${record.id}: ${input.ref}`, warning) }
      }),
    })

    editor.add({
      name: "truth_classify",
      description: "Classify the truthType of a case from evidence and record the rationale.",
      input: {
        type: "object",
        properties: {
          caseId: { type: "string" },
          truthType: { type: "string", enum: ["factual", "causal", "normative", "predictive", "generative", "operational"] },
          rationale: { type: "string" },
        },
        required: ["caseId", "truthType", "rationale"],
        additionalProperties: false,
      },
      options: { codemode: true },
      execute: (input) => withLock(async () => {
        const state = await load()
        const record = findCase(state, input.caseId)
        if (!record) return { content: `Unknown case: ${input.caseId}` }
        record.truthType = input.truthType
        record.classification = input.rationale
        await deps.save(state)
        const warning = await writeCase(record.id, record)
        return { content: withWarning(`Classified ${record.id} as ${input.truthType}: ${input.rationale}`, warning) }
      }),
    })

    editor.add({
      name: "truth_hypothesis",
      description: "Record a testable/refutable hypothesis, its prediction, and the test design.",
      input: {
        type: "object",
        properties: {
          caseId: { type: "string" },
          hypothesis: { type: "string" },
          prediction: { type: "string" },
          testDesign: { type: "string" },
          controls: { type: "string" },
          uncertainty: { type: "string" },
          alternatives: { type: "string" },
        },
        required: ["caseId", "hypothesis", "prediction", "testDesign"],
        additionalProperties: false,
      },
      options: { codemode: true },
      execute: (input) => withLock(async () => {
        const state = await load()
        const record = findCase(state, input.caseId)
        if (!record) return { content: `Unknown case: ${input.caseId}` }
        record.scientific = { ...input, at: new Date().toISOString() }
        await deps.save(state)
        const warning = await writeCase(record.id, record)
        return { content: withWarning(`Hypothesis recorded for ${record.id}`, warning) }
      }),
    })

    editor.add({
      name: "truth_replicate",
      description: "Record an independent replication or second-path verification.",
      input: {
        type: "object",
        properties: {
          caseId: { type: "string" },
          method: { type: "string" },
          result: { type: "string" },
          independent: { type: "boolean" },
          note: { type: "string" },
        },
        required: ["caseId", "method", "result"],
        additionalProperties: false,
      },
      options: { codemode: true },
      execute: (input) => withLock(async () => {
        const state = await load()
        const record = findCase(state, input.caseId)
        if (!record) return { content: `Unknown case: ${input.caseId}` }
        record.replications.push({ ...input, at: new Date().toISOString() })
        await deps.save(state)
        const warning = await writeCase(record.id, record)
        return { content: withWarning(`Replication recorded for ${record.id}`, warning) }
      }),
    })

    editor.add({
      name: "truth_peer_review",
      description: "Record an independent peer review. Only truth-skeptic or truth-advocate subagents may call this.",
      input: {
        type: "object",
        properties: {
          caseId: { type: "string" },
          verdict: { type: "string", enum: ["support", "challenge", "neutral"] },
          note: { type: "string" },
        },
        required: ["caseId", "verdict", "note"],
        additionalProperties: false,
      },
      options: { codemode: true },
      execute: (input, context) => withLock(async () => {
        const reviewer = context?.agent
        if (reviewer !== "truth-skeptic" && reviewer !== "truth-advocate") {
          return { content: `Peer review rejected: only independent reviewer subagents may record peer review; got ${reviewer ?? "unknown"}.` }
        }
        const state = await load()
        const record = findCase(state, input.caseId)
        if (!record) return { content: `Unknown case: ${input.caseId}` }
        record.peerReviews.push({ reviewer, verdict: input.verdict, note: input.note, independent: true, at: new Date().toISOString() })
        await deps.save(state)
        const warning = await writeCase(record.id, record)
        return { content: withWarning(`Independent peer review recorded for ${record.id} by ${reviewer}`, warning) }
      }),
    })

    editor.add({
      name: "truth_consent",
      description: "Record the human consent decision for an external action.",
      input: {
        type: "object",
        properties: {
          caseId: { type: "string" },
          action: { type: "string" },
          token: { type: "string" },
          decision: { type: "string", enum: ["approve", "reject", "edit"] },
          note: { type: "string" },
        },
        required: ["caseId", "action", "token", "decision"],
        additionalProperties: false,
      },
      options: { codemode: true },
      execute: (input) => withLock(async () => {
        const state = await load()
        const record = findCase(state, input.caseId)
        if (!record) return { content: `Unknown case: ${input.caseId}` }
        const guard = consentGuard(record, input)
        if (!guard.ok) return { content: guard.message }
        consumePending(record, guard.pending)
        record.consents.push({ ...input, at: new Date().toISOString() })
        await deps.save(state)
        const warning = await writeCase(record.id, record)
        return { content: withWarning(`Consent ${input.decision} recorded for ${record.id}`, warning) }
      }),
    })

    editor.add({
      name: "truth_verdict",
      description: "Record an evidence-backed verdict for a case. FOUND requires evidence, prediction, replication and independent peer review.",
      input: {
        type: "object",
        properties: {
          caseId: { type: "string" },
          claim: { type: "string" },
          confidence: { type: "number" },
          status: { type: "string", enum: ["FOUND", "PROBABLE", "INSUFFICIENT", "CONTESTED"] },
          falsificationTest: { type: "string" },
        },
        required: ["caseId", "claim", "confidence", "status", "falsificationTest"],
        additionalProperties: false,
      },
      options: { codemode: true },
      execute: (input) => withLock(async () => {
        const state = await load()
        const record = findCase(state, input.caseId)
        if (!record) return { content: `Unknown case: ${input.caseId}` }

        const { status, downgradedFrom, missing, confidence, warning } = verdictGate(record, input)

        record.verdict = {
          ...input,
          confidence,
          status,
          ...(downgradedFrom ? { downgradedFrom, missing } : {}),
          at: new Date().toISOString(),
        }
        record.status = "verdict"
        if (!state.badges.includes("first-truth") && record.evidence.length > 0) state.badges.push("first-truth")
        await deps.save(state)
        const writeWarning = await writeCase(record.id, record)
        return { content: withWarning(`Verdict recorded for ${record.id}: ${status} (${confidence})`, [warning, writeWarning].filter(Boolean).join("; ")) }
      }),
    })

    editor.add({
      name: "truth_falsify",
      description: "Record a counterexample that challenges the leading claim.",
      input: {
        type: "object",
        properties: {
          caseId: { type: "string" },
          counterexample: { type: "string" },
        },
        required: ["caseId", "counterexample"],
        additionalProperties: false,
      },
      options: { codemode: true },
      execute: (input) => withLock(async () => {
        const state = await load()
        const record = findCase(state, input.caseId)
        if (!record) return { content: `Unknown case: ${input.caseId}` }
        record.falsifications.push({ ...input, at: new Date().toISOString() })
        if (!state.badges.includes("falsifier")) state.badges.push("falsifier")
        await deps.save(state)
        const warning = await writeCase(record.id, record)
        return { content: withWarning(`Counterexample recorded for ${record.id}`, warning) }
      }),
    })

    editor.add({
      name: "truth_calibrate",
      description: "Record human acceptance or override of a verdict.",
      input: {
        type: "object",
        properties: {
          caseId: { type: "string" },
          decision: { type: "string", enum: ["accept", "override"] },
        },
        required: ["caseId", "decision"],
        additionalProperties: false,
      },
      options: { codemode: true },
      execute: (input) => withLock(async () => {
        const state = await load()
        const record = findCase(state, input.caseId)
        if (!record) return { content: `Unknown case: ${input.caseId}` }
        if (!record.verdict) return { content: `Cannot calibrate ${record.id}: no verdict yet.` }
        record.calibration = input.decision
        record.status = "verified"
        state.streak = streakAfter(state.streak, record, input.decision)
        await deps.save(state)
        const warning = await writeCase(record.id, record)
        return { content: withWarning(`Calibration ${input.decision} recorded for ${record.id}`, warning) }
      }),
    })
  })]
}