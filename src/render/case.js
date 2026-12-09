// The one presentation of a case. Both the CLI and the OpenCode adapter render here.
export function checkFields(check) {
  const skip = new Set(["id", "type", "expect", "volatile"])
  return Object.entries(check)
    .filter(([key]) => !skip.has(key))
    .map(([key, value]) => key + "=" + JSON.stringify(value))
    .join(" ")
}

function checkMarker(projection, check) {
  if (projection.waivedIds.has(check.id)) return " [waived]"
  if (projection.replicatedIds?.has(check.id)) return " [replicated]"
  return check.volatile ? " [volatile]" : " [unreplicated]"
}

// The consent surfaces name the exact external checks a human is approving.
export function externalChecksText(claim) {
  const external = (claim?.checks ?? []).filter((check) => check.type === "command" || check.type === "http")
  return external.length
    ? external.map((check) => check.id + " " + check.type + " " + checkFields(check)).join(", ")
    : "no external checks on the current claim"
}

export function statusLines(loaded, result) {
  const lines = ["status: " + result.status]
  if (result.raw !== result.status) lines.push("  (derived ladder: " + result.raw + ")")
  for (const reason of result.reasons) lines.push("  - " + reason)
  lines.push("chain: " + loaded.chain.state + " · " + loaded.chain.count + " entries · head " + loaded.chain.head.slice(0, 12))
  return lines
}

export function renderCase(loaded, projection, result) {
  const lines = [loaded.id + " · " + loaded.header.question, ...statusLines(loaded, result)]
  const claim = projection.latestClaim
  if (claim) {
    lines.push("claim " + claim.id + " (" + claim.origin + "): " + claim.claim)
    lines.push("claimDigest: " + projection.claimDigest)
    lines.push("checks:")
    for (const check of claim.checks) {
      lines.push("  " + check.id + " " + check.type + " expect=" + check.expect + checkMarker(projection, check) + " " + checkFields(check))
      for (const observation of projection.byCheck.get(check.id) ?? []) {
        lines.push("    " + observation.id + " run " + observation.run + " " + (observation.ok ? "ok" : "VIOLATED") + " · " + observation.detail)
      }
    }
  }
  if (projection.reviews.length) {
    lines.push("reviews:")
    for (const review of projection.reviews) {
      const state = projection.activeChallenges.includes(review) ? "active" : "inactive"
      lines.push("  " + review.id + " " + review.reviewer + " " + review.verdict + " (" + state + ")" + (review.model ? " · " + review.model : "") + ": " + review.note)
    }
  }
  if (projection.commands.length) {
    lines.push("commands:")
    for (const command of projection.commands) lines.push("  " + command.id + " " + command.command + ": " + command.reason)
  }
  return lines.join("\n")
}

// What a reviewer sees: the claim, its checks and the observations. No origin, no
// status, no other reviews, no commands.
export function renderPacket(loaded, projection, recordHint = null) {
  const claim = projection.latestClaim
  if (!claim) throw new Error("the case has no claim to review")
  const lines = [
    "BLIND REVIEW PACKET · " + loaded.id,
    "question: " + loaded.header.question,
    "claim: " + claim.claim,
    "claimDigest: " + projection.claimDigest,
    "checks:",
  ]
  for (const check of claim.checks) {
    lines.push("  " + check.id + " " + check.type + " expect=" + check.expect + checkMarker(projection, check) + " " + checkFields(check))
    for (const observation of projection.byCheck.get(check.id) ?? []) {
      lines.push("    " + observation.id + " run " + observation.run + " " + (observation.ok ? "ok" : "VIOLATED")
        + " · " + observation.detail + (observation.outputSha256 ? " · output " + observation.outputSha256.slice(0, 16) : ""))
    }
  }
  lines.push(recordHint ?? ("record a review: truth review " + loaded.id + " --reviewer <you> --verdict support|challenge --note <what you checked>"))
  return lines.join("\n")
}