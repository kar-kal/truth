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
    } else {
      // Every non-volatile active check must be replicated; volatile checks are
      // declared output-varying and visible in the claim, so they do not block.
      const replicatedIds = projection.replicatedIds ?? new Set(projection.replicatedChecks.map((check) => check.id))
      const unreplicated = active.filter((check) => !check.volatile && !replicatedIds.has(check.id))
      const anyReplicated = projection.replicatedChecks.length > 0
      if (unreplicated.length === 0 && anyReplicated && (!claim.session || projection.independentSupports.length > 0)) {
        status = "VERIFIED"
        const volatileUnreplicated = active.filter((check) => check.volatile && !replicatedIds.has(check.id))
        if (volatileUnreplicated.length > 0) {
          reasons.push("volatile check(s) not replicated: " + volatileUnreplicated.map((check) => check.id).join(", "))
        }
      } else if (unreplicated.length === 0 && anyReplicated) {
        status = "PROBABLE"
        reasons.push("an independent support review is required: the reviewer session must differ from the claim session")
      } else {
        status = "PROBABLE"
        reasons.push(unreplicated.length > 0
          ? "unreplicated check(s): " + unreplicated.map((check) => check.id).join(", ") + " (run the checks again and compare the output hashes)"
          : "no check was replicated: run the same checks again and compare the output hashes")
      }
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