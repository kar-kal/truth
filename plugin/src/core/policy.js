// The eight conditions and the ladder. This is the only place that turns a projection
// into a status; the requested status is an upper bound, never a shortcut.
import { STATUS_RANK } from "./constants.js"

const C = {
  1: "condition 1: no valid evidence (a verified item with source, ref and claim)",
  2: "condition 2: a hypothesis prediction, a read-only test design, and predictionOutcome=confirmed are required",
  3: "condition 3: no verified peer replication confirmed on the current content key",
  4: "condition 4: no counterexample was considered",
  5: "condition 5: no verified, non-partial support review on the current content key",
  6: "condition 6: an unresolved challenge is active",
  7: "condition 7: unverified or legacy entries remain (waive them or heal them)",
  8: "condition 8: confidence must be between 0.5 and 1",
}

export function evaluate(projection, { chainState = "match" } = {}) {
  const verdict = projection.currentVerdict
  const requested = verdict?.status ?? "FOUND"
  const confidence = verdict?.confidence
  const missing = []

  const predictionOk = Boolean(projection.hypothesis?.prediction?.trim() && projection.hypothesis?.testDesign?.trim())
  const predictionOutcome = verdict?.predictionOutcome ?? null

  const conditions = {
    1: projection.validEvidence.length > 0,
    2: predictionOk && predictionOutcome === "confirmed",
    3: projection.reviews.some((review) => projection.verified(review)
      && review.partial !== true
      && review.reviewedKey === projection.K
      && review.replication?.outcome === "confirmed"
      && review.replication?.check !== "unverified"),
    4: projection.falsify.length > 0,
    5: projection.reviews.some((review) => projection.verified(review)
      && review.partial !== true
      && review.verdict === "support"
      && review.reviewedKey === projection.K),
    6: projection.activeChallenges.length === 0,
    7: projection.openUnverified.length === 0,
    8: typeof confidence === "number" && confidence >= 0.5 && confidence <= 1,
  }

  let ladder
  if (projection.validEvidence.length === 0 || !verdict || typeof confidence !== "number" || confidence < 0.5) {
    ladder = "INSUFFICIENT"
    if (projection.validEvidence.length === 0) missing.push(C[1])
    if (!verdict) missing.push("no verdict recorded")
    else if (typeof confidence !== "number" || confidence < 0.5) missing.push(C[8])
  } else if (projection.unresolved.length > 0
    || projection.refutedReplications.length > 0
    || projection.activeChallenges.length > 0
    || predictionOutcome === "refuted") {
    ladder = "CONTESTED"
    if (projection.unresolved.length > 0) missing.push(projection.unresolved.length + " unresolved counterexample(s): " + projection.unresolved.map((entry) => entry.id).join(", "))
    if (projection.refutedReplications.length > 0) missing.push("a replication came back refuted")
    if (projection.activeChallenges.length > 0) missing.push(projection.activeChallenges.length + " active challenge(s): " + projection.activeChallenges.map((entry) => entry.id).join(", "))
    if (predictionOutcome === "refuted") missing.push("the recorded prediction was refuted; revise the hypothesis and record a new verdict")
  } else {
    for (const number of Object.keys(conditions)) {
      if (!conditions[number]) missing.push(C[number])
    }
    ladder = missing.length === 0 ? "FOUND" : "PROBABLE"
  }

  // A chain that no longer matches its anchor means someone wrote outside the engine.
  // The claim may still be useful, but it cannot be FOUND until a human heals it.
  let cappedByChain = false
  let bounded = ladder
  if (chainState !== "match") {
    cappedByChain = true
    if (STATUS_RANK[bounded] > STATUS_RANK.PROBABLE) bounded = "PROBABLE"
    missing.push("chain: the case ledger changed outside the write path (" + chainState + "); human /case reanchor or /case rereview required")
  }

  const status = STATUS_RANK[requested] <= STATUS_RANK[bounded] ? requested : bounded
  const lowered = status !== requested
  return {
    status,
    requested,
    ladder: bounded,
    rawLadder: ladder,
    K: projection.K,
    missing,
    conditions,
    cappedByChain,
    lowered,
  }
}
