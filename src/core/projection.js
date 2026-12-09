// The one read model. Every consumer (policy, CLI, reviews) reads this frozen view;
// no second implementation may recompute "current" or "replicated".
import { claimDigest } from "./schema.js"

export function project(entries) {
  const claims = []
  const observations = []
  const reviews = []
  const commands = []
  const byId = new Map()
  const waiveDigests = [] // { ids, digest } - a waiver binds to one claim digest, like consent
  const overriddenReviewIds = new Set()
  let latestClaim = null

  entries.forEach((entry) => {
    if (entry?.id) byId.set(entry.id, entry)
    switch (entry.kind) {
      case "claim":
        claims.push(entry)
        latestClaim = entry
        break
      case "observation":
        observations.push(entry)
        break
      case "review":
        reviews.push(entry)
        break
      case "command":
        commands.push(entry)
        if (entry.command === "waive" && entry.waivedIds) {
          // Legacy waivers carry no digest: they bind to the claim that was latest when issued.
          waiveDigests.push({ ids: entry.waivedIds, digest: entry.claimDigest ?? (latestClaim ? claimDigest(latestClaim) : null) })
        }
        if (entry.command === "override" && entry.reviewId) overriddenReviewIds.add(entry.reviewId)
        break
      default:
        break
    }
  })

  const currentDigest = latestClaim ? claimDigest(latestClaim) : null
  const current = latestClaim ? observations.filter((entry) => entry.claimId === latestClaim.id) : []
  const byCheck = new Map()
  for (const entry of current) {
    const list = byCheck.get(entry.checkId) ?? []
    list.push(entry)
    byCheck.set(entry.checkId, list)
  }
  const latestObs = (checkId) => {
    const list = byCheck.get(checkId)
    return list && list.length ? list[list.length - 1] : null
  }
  const runs = (checkId) => byCheck.get(checkId)?.length ?? 0

  // Replicated means the last two runs agree: an older matching pair does not
  // count once the output has changed since (A B A is not a replication).
  const replicatedChecks = []
  for (const check of latestClaim?.checks ?? []) {
    const list = byCheck.get(check.id) ?? []
    if (list.length < 2) continue
    const last = list[list.length - 1]
    const previous = list[list.length - 2]
    if (last.ok && previous.ok && last.outputSha256 && last.outputSha256 === previous.outputSha256) {
      replicatedChecks.push(check)
    }
  }
  const replicatedIds = new Set(replicatedChecks.map((check) => check.id))

  const waivedIds = new Set(waiveDigests.filter((record) => record.digest && record.digest === currentDigest).flatMap((record) => record.ids))
  const consentDigests = new Set(commands.filter((entry) => entry.command === "consent" && entry.claimDigest).map((entry) => entry.claimDigest))
  const commandConsent = Boolean(currentDigest) && consentDigests.has(currentDigest)
  const claimSession = latestClaim?.session ?? null
  const currentReviews = reviews.filter((review) => review.claimDigest === currentDigest)
  const independentSupports = currentReviews.filter((review) => review.verdict === "support"
    && (claimSession === null || (review.session && review.session !== claimSession)))
  const sameSessionSupports = currentReviews.filter((review) => review.verdict === "support"
    && claimSession !== null && review.session === claimSession)
  const activeChallenges = reviews.filter((review) => review.verdict === "challenge"
    && review.claimDigest === currentDigest
    && !overriddenReviewIds.has(review.id)
    && !waivedIds.has(review.id))
  const waivedChecks = (latestClaim?.checks ?? []).filter((check) => waivedIds.has(check.id))

  return Object.freeze({
    entries, claims, observations, reviews, commands, byId,
    latestClaim, claimDigest: currentDigest, byCheck, latestObs, runs,
    replicatedChecks, replicatedIds, activeChallenges, waivedIds, overriddenReviewIds, waivedChecks,
    consentDigests, commandConsent, claimSession, independentSupports, sameSessionSupports,
  })
}