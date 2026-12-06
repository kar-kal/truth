// The only place that turns a projection into a status. The status is never stored
// in the case file and never written by the model.
import { STATUS_RANK } from "./constants.js"

export function derive(projection, { chainState = "match" } = {}) {
  const reasons = []
  const claim = projection.latestClaim
  let status = "UNVERIFIED"

  if (!claim) {
    reasons.push("no claim was recorded")
  } else {
    const active = claim.checks.filter((check) => !projection.waivedIds.has(check.id))
    const unobserved = active.filter((check) => !projection.latestObs(check.id))
    const violated = active
      .map((check) => ({ check, observation: projection.latestObs(check.id) }))
      .filter(({ observation }) => observation && !observation.ok)

    if (active.length === 0) {
      reasons.push("every check is waived; nothing was verified")
    } else if (violated.length > 0) {
      status = "REFUTED"
      for (const { check, observation } of violated) {
        reasons.push("check " + check.id + " (" + check.type + ") did not meet its expectation: " + observation.detail)
      }
    } else if (unobserved.length > 0) {
      reasons.push("unobserved check(s): " + unobserved.map((check) => check.id).join(", "))
    } else if (projection.activeChallenges.length > 0) {
      status = "CONTESTED"
      reasons.push("active challenge(s): " + projection.activeChallenges.map((review) => review.id).join(", "))
    } else if (projection.replicatedChecks.length > 0 && (!claim.session || projection.independentSupports.length > 0)) {
      status = "VERIFIED"
    } else if (projection.replicatedChecks.length > 0) {
      status = "PROBABLE"
      reasons.push("an independent support review is required: the reviewer session must differ from the claim session")
    } else {
      status = "PROBABLE"
      reasons.push("no check was replicated: run the same checks again and compare the output hashes")
    }

    if (projection.waivedChecks.length > 0) {
      reasons.push("waived check(s) ignored: " + projection.waivedChecks.map((check) => check.id).join(", "))
    }
  }

  let bounded = status
  let cappedByChain = false
  if (chainState !== "match" && bounded === "VERIFIED") {
    bounded = "PROBABLE"
    cappedByChain = true
    reasons.push("ledger: the chain does not match its anchor (" + chainState + "); a human reanchor is required")
  }

  return { status: bounded, raw: status, reasons, cappedByChain, rank: STATUS_RANK[bounded] }
}