// The eight conditions and the ladder. This is the only place that turns a projection
// into a status; the requested status is an upper bound, never a shortcut. The eight
// conditions are one table so a theory rule cannot live in two places.
import { STATUS_RANK, STRONG_EVIDENCE_TYPES } from "./constants.js"

const independentSession = (projection, review) => {
  const reviewer = review.provenance?.sessionID
  const author = projection.currentVerdict?.provenance?.sessionID
  return typeof reviewer === "string" && typeof author === "string" && reviewer !== author
}

const replayMatchesArtifact = (projection, review) => {
  const hash = review.replication?.replay?.outputSha256
  if (!hash) return false
  return projection.evidence.some((entry) => entry.artifact
    && (entry.artifact.sha256 === hash || entry.artifact.outputSha256 === hash))
}

const confirmedReplication = (projection, review) => projection.verified(review)
  && review.partial !== true
  && review.reviewedKey === projection.K
  && review.replication?.outcome === "confirmed"
  && review.replication?.check === "replayed"
  && review.replication?.replay?.matched === true
  && replayMatchesArtifact(projection, review)
  && independentSession(projection, review)

const supportingReview = (projection, review) => projection.verified(review)
  && review.partial !== true
  && review.verdict === "support"
  && review.reviewedKey === projection.K
  && independentSession(projection, review)

export const RULES = Object.freeze([
  {
    id: 1,
    test: (projection) => Boolean(projection.classification)
      && projection.validEvidence.length > 0
      && (!STRONG_EVIDENCE_TYPES.includes(projection.classification.truthType)
        || projection.strongEvidence.length > 0),
    missing: (projection) => {
      if (!projection.classification) return "condition 1: no classification (truthType) was recorded"
      if (projection.validEvidence.length === 0) {
        return "condition 1: no valid evidence with source, ref, claim and a recorded tier (L1-L4)"
      }
      return "condition 1: a " + projection.classification.truthType + " case needs at least one L1/L2 source"
    },
  },
  {
    id: 2,
    test: (projection) => Boolean(projection.hypothesis?.prediction?.trim()
      && projection.hypothesis?.testDesign?.trim()
      && projection.order.hypothesisIndex >= 0
      && projection.order.firstEvidenceIndex >= 0
      && projection.order.hypothesisIndex < projection.order.firstEvidenceIndex
      && projection.currentVerdict?.predictionOutcome === "confirmed"),
    missing: (projection) => {
      if (!projection.hypothesis) return "condition 2: no hypothesis was recorded"
      if (!projection.hypothesis.prediction?.trim()) return "condition 2: the hypothesis has no IF-THEN prediction"
      if (!projection.hypothesis.testDesign?.trim()) return "condition 2: the hypothesis has no read-only test design"
      if (projection.order.firstEvidenceIndex >= 0
        && projection.order.hypothesisIndex > projection.order.firstEvidenceIndex) {
        return "condition 2: the hypothesis was recorded after evidence; prediction must precede evidence"
      }
      return "condition 2: predictionOutcome is " + (projection.currentVerdict?.predictionOutcome ?? "missing") + ", not confirmed"
    },
  },
  {
    id: 3,
    test: (projection) => projection.reviews.some((review) => confirmedReplication(projection, review)),
    missing: () => "condition 3: no verified, independent, replayed peer replication whose output hash matches a recorded artifact on the current content key",
  },
  {
    id: 4,
    test: (projection) => projection.falsify.length > 0,
    missing: () => "condition 4: no counterexample was considered",
  },
  {
    id: 5,
    test: (projection) => projection.reviews.some((review) => supportingReview(projection, review)),
    missing: () => "condition 5: no verified, independent, non-partial support review on the current content key",
  },
  {
    id: 6,
    test: (projection) => projection.activeChallenges.length === 0,
    missing: () => "condition 6: an unresolved challenge is active",
  },
  {
    id: 7,
    test: (projection) => projection.openUnverified.length === 0,
    missing: () => "condition 7: unverified or legacy entries remain (waive them or heal them)",
  },
  {
    id: 8,
    test: (projection) => typeof projection.currentVerdict?.confidence === "number"
      && projection.currentVerdict.confidence >= 0.5
      && projection.currentVerdict.confidence <= 1,
    missing: () => "condition 8: confidence must be between 0.5 and 1",
  },
])

const ruleOf = (id) => RULES.find((rule) => rule.id === id)

export function evaluate(projection, { chainState = "match" } = {}) {
  const verdict = projection.currentVerdict
  const requested = verdict?.status ?? "FOUND"
  const confidence = verdict?.confidence
  const missing = []
  const conditions = {}
  for (const rule of RULES) conditions[rule.id] = Boolean(rule.test(projection))

  let ladder
  if (projection.validEvidence.length === 0 || !verdict || typeof confidence !== "number" || confidence < 0.5) {
    ladder = "INSUFFICIENT"
    if (projection.validEvidence.length === 0) missing.push(ruleOf(1).missing(projection))
    if (!verdict) missing.push("no verdict recorded")
    else if (typeof confidence !== "number" || confidence < 0.5) missing.push(ruleOf(8).missing(projection))
  } else if (projection.unresolved.length > 0
    || projection.refutedReplications.length > 0
    || projection.activeChallenges.length > 0
    || verdict?.predictionOutcome === "refuted") {
    ladder = "CONTESTED"
    if (projection.unresolved.length > 0) missing.push(projection.unresolved.length + " unresolved counterexample(s): " + projection.unresolved.map((entry) => entry.id).join(", "))
    if (projection.refutedReplications.length > 0) missing.push("a replication came back refuted")
    if (projection.activeChallenges.length > 0) missing.push(projection.activeChallenges.length + " active challenge(s): " + projection.activeChallenges.map((entry) => entry.id).join(", "))
    if (verdict?.predictionOutcome === "refuted") missing.push("the recorded prediction was refuted; revise the hypothesis and record a new verdict")
  } else {
    for (const rule of RULES) {
      if (!conditions[rule.id]) missing.push(rule.missing(projection))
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
  return {
    status,
    requested,
    ladder: bounded,
    rawLadder: ladder,
    K: projection.K,
    missing,
    conditions,
    cappedByChain,
    lowered: status !== requested,
  }
}
