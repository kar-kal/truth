// The one projection. Every consumer (derivation, K, budget, display, commands) reads
// this frozen view; no second implementation may recompute "unresolved" or "current".
import { contentDigest, contentKey } from "./schema.js"
import { REVIEW_BUDGET, STRONG_EVIDENCE_TIERS } from "./constants.js"

const sum = (list) => list.map((entry) => contentDigest(entry)).filter(Boolean).sort()
const lastOf = (list) => (list.length ? list[list.length - 1] : null)

export function project(entries) {
  const views = {
    classification: null,
    hypothesis: null,
    evidence: [],
    falsify: [],
    replications: [],
    verdicts: [],
    reviews: [],
    calibrations: [],
    consents: [],
    commands: [],
  }
  const byId = new Map()
  const waivedIds = new Set()
  const overruledReviewIds = new Set()
  const indices = new Map()
  let currentVerdict = null
  let budgetResetIndex = -1
  let hypothesisIndex = -1
  let firstEvidenceIndex = -1

  entries.forEach((entry, index) => {
    if (entry?.id) {
      byId.set(entry.id, entry)
      indices.set(entry.id, index)
    }
    switch (entry.kind) {
      case "classification":
        views.classification = entry
        break
      case "hypothesis":
        views.hypothesis = entry
        hypothesisIndex = index
        break
      case "evidence":
        views.evidence.push(entry)
        if (firstEvidenceIndex === -1) firstEvidenceIndex = index
        break
      case "falsify": views.falsify.push(entry); break
      case "replication": views.replications.push(entry); break
      case "verdict":
        views.verdicts.push(entry)
        currentVerdict = entry
        break
      case "review": views.reviews.push(entry); break
      case "calibration": views.calibrations.push(entry); break
      case "consent": views.consents.push(entry); break
      case "command":
        views.commands.push(entry)
        if (entry.command === "rollback") {
          const target = byId.get(entry.verdictId)
          if (target && target.kind === "verdict") currentVerdict = target
        }
        if (entry.command === "waive" || entry.command === "rereview") {
          for (const id of entry.waivedIds ?? []) waivedIds.add(id)
        }
        if (entry.command === "overrule" && entry.reviewId) overruledReviewIds.add(entry.reviewId)
        if (entry.command === "budget" || entry.command === "rereview") budgetResetIndex = index
        break
      default:
        break
    }
  })

  // A partial review is superseded only by a later full review of the same role on the
  // same content key; a full support on a different key can lift a challenge, not a partial.
  const superseded = new Set()
  for (const review of views.reviews) {
    if (review.partial === true || !review.addresses) continue
    const target = byId.get(review.addresses)
    if (!target || target.kind !== "review" || target.partial !== true) continue
    if (target.reviewer !== review.reviewer) continue
    if (target.reviewedKey !== review.reviewedKey) continue
    if ((indices.get(target.id) ?? Infinity) < (indices.get(review.id) ?? -1)) superseded.add(target.id)
  }

  // A lift answers an earlier challenge from the same role after the content changed.
  const lifted = new Set()
  for (const review of views.reviews) {
    if (review.verdict !== "support" || !review.addresses) continue
    const target = byId.get(review.addresses)
    if (!target || target.kind !== "review" || target.verdict !== "challenge") continue
    if (target.reviewer !== review.reviewer) continue
    if (target.reviewedKey === review.reviewedKey) continue
    if ((indices.get(target.id) ?? Infinity) < (indices.get(review.id) ?? -1)) lifted.add(target.id)
  }

  const waived = (entry) => waivedIds.has(entry.id)
  const overruled = (review) => overruledReviewIds.has(review.id)
  const verified = (entry) => entry?.provenance?.check === "verified"
    || (entry?.provenance?.check === "legacy" && waived(entry))

  const resolvedIds = new Set(views.falsify.filter((entry) => entry.outcome === "withstood" && entry.resolves).map((entry) => entry.resolves))
  const unresolved = views.falsify.filter((entry) => entry.outcome === "survives" && !resolvedIds.has(entry.id) && !waived(entry))
  const activeChallenges = views.reviews.filter((review) => review.verdict === "challenge"
    && !superseded.has(review.id) && !lifted.has(review.id) && !waived(review) && !overruled(review))
  const refutedReplications = views.reviews.filter((review) => review.replication?.outcome === "refuted" && !overruled(review))

  const hypDigest = views.hypothesis ? contentDigest(views.hypothesis) : null
  const classDigest = views.classification ? contentDigest(views.classification) : null
  const verdictDigest = currentVerdict ? contentDigest(currentVerdict) : null
  const K = contentKey([classDigest, hypDigest, sum(views.evidence), sum(views.falsify), verdictDigest])

  const budgetUsed = {}
  for (const review of views.reviews) {
    if ((indices.get(review.id) ?? -1) <= budgetResetIndex) continue
    if (review.reviewedKey !== K) continue
    if (superseded.has(review.id)) continue
    budgetUsed[review.reviewer] = (budgetUsed[review.reviewer] ?? 0) + 1
  }
  const budget = {
    limit: REVIEW_BUDGET,
    used: budgetUsed,
    remaining: (reviewer) => Math.max(0, REVIEW_BUDGET - (budgetUsed[reviewer] ?? 0)),
  }

  const validEvidence = views.evidence.filter((entry) => verified(entry)
    && entry.source?.trim() && entry.ref?.trim() && entry.claim?.trim()
    && entry.tier)
  const strongEvidence = validEvidence.filter((entry) => STRONG_EVIDENCE_TIERS.includes(entry.tier))
  const openUnverified = entries.filter((entry) => !waived(entry)
    && (entry.provenance?.check === "unverified" || entry.provenance?.check === "legacy"))

  return Object.freeze({
    ...views,
    byId,
    currentVerdict,
    K,
    kParts: { classDigest, hypDigest, evidence: sum(views.evidence), falsify: sum(views.falsify), verdictDigest },
    superseded,
    lifted,
    waivedIds,
    overruledReviewIds,
    unresolved,
    resolvedIds,
    activeChallenges,
    refutedReplications,
    validEvidence,
    openUnverified,
    budget,
    order: { hypothesisIndex, firstEvidenceIndex },
    strongEvidence,
    verified,
    waived,
    overruled,
  })
}

