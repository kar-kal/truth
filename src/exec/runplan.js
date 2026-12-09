// Which checks a run may execute, decided once for every surface (CLI and the
// OpenCode adapter): command checks need allowCommand, and command/http checks
// need a recorded ledger consent. Surfaces render the skips their own way.
export function planRun(projection, { allowCommand = false } = {}) {
  const eligible = []
  const skipped = []
  for (const check of projection.latestClaim?.checks ?? []) {
    if (check.type === "command" && allowCommand !== true) {
      skipped.push({ check, reason: "allow-command" })
    } else if ((check.type === "command" || check.type === "http") && !projection.commandConsent) {
      skipped.push({ check, reason: "consent" })
    } else {
      eligible.push(check)
    }
  }
  return { eligible, skipped }
}
