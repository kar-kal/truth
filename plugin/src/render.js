import { CASE_STATUS, UNKNOWN_TRUTH_TYPE } from "./constants.js"

export function evidenceLine(e) {
  const tail = [e.accessedAt ? `accessed=${e.accessedAt}` : "", e.version ? `version=${e.version}` : ""].filter(Boolean).join(" ")
  return `- ${e.source} · ${e.ref} · ${e.claim}${tail ? ` · ${tail}` : ""}`
}

export function renderCase(record) {
  const ev = (record.evidence ?? []).map(evidenceLine).join("\n") || "- (none)"
  const v = record.verdict
    ? [
        `claim: ${record.verdict.claim}`,
        `confidence: ${record.verdict.confidence}`,
        `status: ${record.verdict.status}`,
        ...(record.verdict.downgradedFrom ? [`downgradedFrom: ${record.verdict.downgradedFrom}`] : []),
        ...(record.verdict.missing?.length ? [`missing: ${record.verdict.missing.join(", ")}`] : []),
        `falsification: ${record.verdict.falsificationTest ?? "none"}`,
      ].join("\n")
    : "not reached"
  const falsify = (record.falsifications ?? []).map((f) => `- ${f.counterexample}`).join("\n") || "- (none)"
  const classification = record.classification ? `\n\n## Classification\n${record.classification}` : ""
  const sci = record.scientific
    ? `\n\n## Scientific Method
hypothesis: ${record.scientific.hypothesis}
prediction: ${record.scientific.prediction}
test: ${record.scientific.testDesign}
controls: ${record.scientific.controls ?? "none"}
uncertainty: ${record.scientific.uncertainty ?? "not stated"}
alternatives: ${record.scientific.alternatives ?? "none"}`
    : ""
  const reps = record.replications?.length
    ? ["\n\n## Replication", ...record.replications.map((r) => `- ${r.method}: ${r.result}${r.independent ? " (independent)" : ""}${r.note ? ` — ${r.note}` : ""}`)].join("\n")
    : ""
  const reviews = record.peerReviews?.length
    ? ["\n\n## Peer Review", ...record.peerReviews.map((p) => `- ${p.reviewer}: ${p.verdict} — ${p.note}`)].join("\n")
    : ""
  const pending = record.pendingActions?.length
    ? ["\n\n## Pending Actions", ...record.pendingActions.map((p) => `- ${p.token}: ${p.action}`)].join("\n")
    : ""
  const consents = record.consents?.length
    ? ["\n\n## Consents", ...record.consents.map((c) => `- ${c.decision}: ${c.action}${c.note ? ` — ${c.note}` : ""}`)].join("\n")
    : ""
  return [
    `# ${record.id}`,
    "",
    `question: ${record.question}`,
    `truthType: ${record.truthType ?? UNKNOWN_TRUTH_TYPE}`,
    `status: ${record.status ?? CASE_STATUS.OPEN}`,
    `createdAt: ${record.createdAt ?? ""}`,
    "",
    "## Evidence",
    ev,
    "",
    "## Verdict",
    v,
    "",
    "## Counterexamples",
    falsify,
    "",
    `calibration: ${record.calibration ?? "pending"}`, classification, sci, reps, reviews, pending, consents,
  ].join("\n")
}

export function withWarning(content, warning) {
  return warning ? `${content} · WARNING: ${warning}` : content
}