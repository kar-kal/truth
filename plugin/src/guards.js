export function verdictGate(record, input) {
  const missing = []
  if (!record.evidence?.length) missing.push("evidence")
  if (!record.scientific?.prediction) missing.push("prediction check")
  if (!record.replications?.length) missing.push("replication")
  if (!record.peerReviews?.length) missing.push("independent peer review")

  let status = input.status
  let downgradedFrom = null
  if (status === "FOUND" && missing.length) {
    status = "PROBABLE"
    downgradedFrom = "FOUND"
  }
  // Even PROBABLE must stand on at least one piece of evidence.
  if (status === "PROBABLE" && !record.evidence?.length) {
    status = "INSUFFICIENT"
    downgradedFrom = downgradedFrom ?? "PROBABLE"
    if (!missing.includes("evidence")) missing.push("evidence")
  }

  let confidence = Number(input.confidence)
  let warning = null
  if (!Number.isFinite(confidence)) {
    confidence = 0.5
    warning = "invalid confidence clamped to 0.5"
  } else if (confidence < 0 || confidence > 1) {
    confidence = Math.max(0, Math.min(1, confidence))
    warning = "confidence clamped to [0,1]"
  }
  if (downgradedFrom) {
    warning = [warning, `${downgradedFrom} downgraded to ${status}: missing ${missing.join(", ")}`].filter(Boolean).join("; ")
  }
  return { status, downgradedFrom, missing, confidence, warning }
}

export function consentGuard(record, input) {
  const action = String(input.action ?? "").trim()
  if (!action) return { ok: false, message: "Consent rejected: action must be non-empty." }
  const pending = (record.pendingActions ?? []).find(
    (p) => p.token === input.token && String(p.action ?? "").trim() === action,
  )
  if (!pending) {
    return { ok: false, message: "Consent rejected: no matching pending action; run /case act <caseID> <action> first." }
  }
  return { ok: true, pending }
}

export function consumePending(record, pending) {
  record.pendingActions = (record.pendingActions ?? []).filter((p) => p.token !== pending.token)
}

export function streakAfter(current, record, decision) {
  if (decision === "override") return 0
  const external = (record.consents ?? []).some((c) => c.decision === "approve")
  return external ? current : current + 1
}