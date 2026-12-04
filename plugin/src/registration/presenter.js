// One voice for tool replies, the ledger, and /case. A status is never spelled twice.

export function writeReport(toolName, caseId, evaluation) {
  const missing = evaluation.missing.length ? " Missing: " + evaluation.missing.join("; ") + "." : ""
  const capped = evaluation.cappedByChain ? " (capped by chain state)" : ""
  return toolName + " recorded on " + caseId + ". Derived status: " + evaluation.status + "." + missing + capped
}

export function ledgerLine({ id, question, evaluation, entries }) {
  return "- " + id + " · " + evaluation.status + " · entries=" + entries + " · " + question
}

export function statusLine(id, evaluation) {
  return "Case " + id + " · derived " + evaluation.status + " (requested " + evaluation.requested + ")"
    + (evaluation.missing.length ? " · missing: " + evaluation.missing.join("; ") : " · nothing missing")
}

export function rejection(error) {
  if (!error) return "Rejected: unknown error"
  if (error.code === "UNKNOWN_CASE") return "Unknown case: " + String(error.message).replace(/^Unknown case: /, "")
  if (error.code === "CASE_LEGACY") return "This is a legacy case from the previous engine; it is read-only and migrates only on the owner's request."
  if (error.code === "BUSY") return "Rejected: the case ledger is busy (LedgerBusy); nothing was written."
  if (error.code === "CHAIN_MISMATCH" || error.code === "CHAIN_BROKEN") return "Rejected: " + error.message
  if (error.code === "LEDGER_INVALID" || error.code === "CASE_MALFORMED" || error.code === "INVALID_CASE_ID") return "Rejected: " + error.message
  return "Rejected: " + (error.message ?? "write failed")
}
