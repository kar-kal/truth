// core/derive.js — the AD-4 derivation ladder. Total: any well-formed ledger yields
// exactly one status. The ladder is evaluated with short-circuit order; the requested
// status is an upper bound; every mismatch between request and outcome leaves a trace.
// The content key K covers everything the verdict rests on: the hypothesis entry, the
// verdict entry including its confidence, per-entry digests of all evidence, and the
// digests of unresolved counterexamples (refuted replications included). K deliberately
// does NOT cover reviews, calibrations, or anything else a reviewer may have read.
// No I/O.
import { digest, canonical, contentDigest, STATUS_RANK, STATUSES } from "./entries.js"
import { supersededPartialIds } from "./ledger.js"

export function deriveError(message) {
  const e = new Error(message)
  e.code = "DERIVE_INVALID"
  return e
}

const lastOf = (entries, kind) => [...entries].reverse().find((e) => e.kind === kind) ?? null

export function currentK(entries) {
  const hyp = lastOf(entries, "hypothesis")
  const verd = lastOf(entries, "verdict")
  const evidence = entries.filter((e) => e.kind === "evidence").map((e) => contentDigest(e)).sort()
  const resolved = new Set(entries.filter((e) => e.kind === "falsify" && e.outcome === "withstood" && e.resolves).map((e) => e.resolves))
  const unresolvedX = entries.filter((e) => e.kind === "falsify" && e.outcome === "survives" && !resolved.has(e.id)).map((e) => contentDigest(e))
  const refutedRep = entries.filter((e) => e.kind === "review" && e.replication?.outcome === "refuted").map((e) => digest(e))
  // The hypothesis and verdict enter K as content digests: a rollback that re-appends
  // identical content under new minted ids must land back on the same K.
  const hypKey = hyp ? contentDigest(hyp) : null
  const verdKey = verd ? contentDigest(verd) : null
  return digest(canonical([hypKey, verdKey, evidence, [...unresolvedX, ...refutedRep].sort()]))
}

export function derive(entries, requested) {
  if (!STATUSES.includes(requested)) throw deriveError("unknown requested status: " + requested)
  const verdict = lastOf(entries, "verdict")
  const hyp = lastOf(entries, "hypothesis")
  const byId = new Map(entries.filter((e) => e.id).map((e) => [e.id, e]))
  const orderOf = new Map(entries.filter((e) => e.id).map((e, i) => [e.id, i]))
  const waived = new Set(entries.filter((e) => e.kind === "command" && e.command === "rereview").flatMap((e) => e.waivedIds ?? []))
  const check = (e) => e?.provenance?.check
  const isWaived = (e) => waived.has(e.id)
  const verified = (e) => check(e) === "verified" || (check(e) === "legacy" && isWaived(e))
  // Unwaived legacy blocks FOUND like unverified (condition 7); it is not displayed as
  // an accusation — "legacy" says old engine, not fabrication.
  const openUnverified = (e) => !isWaived(e) && (check(e) === "unverified" || check(e) === "legacy")

  const evidence = entries.filter((e) => e.kind === "evidence")
  const validEvidence = evidence.filter((e) => verified(e) && str(e.source) && str(e.ref) && str(e.claim))
  const falsifies = entries.filter((e) => e.kind === "falsify")
  const reviews = entries.filter((e) => e.kind === "review")
  const superseded = supersededPartialIds(entries)

  // Lifts: same role, a support, naming the challenge, recorded under a different
  // content key than the challenge's. A lift is not itself K-bound — once valid it
  // survives further K changes and rollbacks (K1-K2-K1 included).
  const lifted = new Set()
  reviews.forEach((r) => {
    if (r.verdict === "support" && r.addresses) {
      const t = byId.get(r.addresses)
      if (t && t.kind === "review" && t.verdict === "challenge" && t.reviewer === r.reviewer
        && orderOf.get(t.id) < orderOf.get(r.id) && r.reviewedKey !== t.reviewedKey) lifted.add(t.id)
    }
  })
  const activeChallenges = reviews.filter((r) => r.verdict === "challenge" && !superseded.has(r.id) && !lifted.has(r.id) && !isWaived(r))

  const resolvedIds = new Set(falsifies.filter((f) => f.outcome === "withstood" && f.resolves).map((f) => f.resolves))
  const unresolved = falsifies.filter((f) => f.outcome === "survives" && !resolvedIds.has(f.id))
  const refutedReplications = reviews.filter((r) => r.replication?.outcome === "refuted")

  const K = currentK(entries)
  const conf = verdict?.confidence
  const missing = []
  let ladder
  if (validEvidence.length === 0 || typeof conf !== "number" || conf < 0.5) {
    ladder = "INSUFFICIENT"
    if (validEvidence.length === 0) missing.push("no valid evidence (write-time verified, or waived legacy)")
    if (typeof conf !== "number" || conf < 0.5) missing.push("no recorded verdict confidence, or below 0.5")
  } else if (unresolved.length > 0 || refutedReplications.length > 0 || activeChallenges.length > 0) {
    ladder = "CONTESTED"
    if (unresolved.length > 0) missing.push(unresolved.length + " unresolved counterexample(s)")
    if (refutedReplications.length > 0) missing.push("a replication came back refuted")
    if (activeChallenges.length > 0) missing.push(activeChallenges.length + " unresolved challenge(s)")
  } else {
    const conditions = {
      1: validEvidence.length > 0,
      2: !!(hyp && str(hyp.prediction)),
      3: reviews.some((r) => verified(r) && r.replication?.outcome === "confirmed"),
      4: falsifies.length > 0,
      5: reviews.some((r) => verified(r) && r.verdict === "support" && r.partial !== true && r.reviewedKey === K),
      6: activeChallenges.length === 0,
      7: !entries.some(openUnverified),
      8: conf >= 0.5 && conf <= 1,
    }
    for (const n of Object.keys(conditions)) if (!conditions[n]) missing.push("condition " + n + " unmet")
    ladder = missing.length === 0 ? "FOUND" : "PROBABLE"
  }

  const status = STATUS_RANK[requested] <= STATUS_RANK[ladder] ? requested : ladder
  const trace = []
  if (status !== requested) trace.push({ requested, derived: status, ladder, missing: [...missing] })
  return {
    status, requested, ladder, K, missing,
    unresolvedIds: unresolved.map((f) => f.id),
    refutedReplicationIds: refutedReplications.map((r) => r.id),
    activeChallengeIds: activeChallenges.map((r) => r.id),
    trace,
  }
}

function str(v) {
  return typeof v === "string" && v.trim().length > 0
}
