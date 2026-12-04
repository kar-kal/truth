// A2 (derivation half): K invariance and change, support binding, challenge stickiness
// and lifts (incl. K1-K2-K1 rollback), partial combinations, refuted replication,
// the unverified/legacy/waived matrix, each of the eight conditions, ladder
// short-circuit order, requested status as upper bound, and traces.
import { test } from "node:test"
import assert from "node:assert/strict"
import { addEvidence, addFalsify, addHypothesis, addVerdict, addReview, recordRereview } from "../src/core/ledger.js"
import { derive, currentK } from "../src/core/derive.js"
import { canonical, digest } from "../src/core/entries.js"

const AT = "2026-12-04T00:00:00.000Z"
const VER = { origin: "tool", sessionID: "s1", messageID: "m1", callID: "c1", toolName: "truth_evidence", inputDigest: "d", check: "verified" }
const UNV = { ...VER, check: "unverified" }
const LEG = { origin: "legacy", check: "legacy" }
const CMD = { origin: "command", sessionID: "s1", commandDigest: "cd" }
const ROLES = ["truth-skeptic", "truth-advocate"]
const review = (e, input, p) => addReview(e, input, p, { reviewerIds: ROLES, at: AT })
const isLedgerError = (err) => err?.code === "LEDGER_INVALID" || /review|content|same role|support/.test(err?.message ?? "")

// A FOUND-complete ledger: verified evidence, hypothesis+prediction, a survives
// counterexample resolved by a withstood entry, verdict at 0.8, and a verified
// non-partial support bound to the current K with a confirmed replication.
function complete({ provenance = VER, claim = "C", confidence = 0.8 } = {}) {
  let e = []
  e = addEvidence(e, { source: "file", ref: "a.txt", claim: "observed A" }, provenance, AT)
  e = addHypothesis(e, { hypothesis: "H", prediction: "P", testDesign: "T" }, provenance, AT)
  e = addFalsify(e, { counterexample: "cx", outcome: "survives" }, provenance, AT)
  e = addVerdict(e, { claim, confidence, status: "FOUND", falsificationTest: "F" }, provenance, AT)
  e = addFalsify(e, { counterexample: "cx answered", outcome: "withstood", resolves: "X1" }, provenance, AT)
  // K is computed only after every content-bearing entry exists — appending the withstood
  // entry empties the unresolved set, which by itself changes K.
  const k = currentK(e)
  e = review(e, { reviewer: "truth-skeptic", verdict: "support", reviewedKey: k, replication: { call: "tool", outputRef: "o", predicted: "p", outcome: "confirmed" } }, provenance)
  return e
}

test("empty ledger derives INSUFFICIENT whatever is requested", () => {
  assert.equal(derive([], "FOUND").status, "INSUFFICIENT")
  assert.equal(derive([], "PROBABLE").status, "INSUFFICIENT")
})

test("K is deterministic and key-order independent (equivalent ledgers, same K)", () => {
  assert.equal(digest({ b: 1, a: 2 }), digest({ a: 2, b: 1 }))
  const e1 = complete()
  const e2 = complete()
  assert.equal(currentK(e1), currentK(e2))
  assert.equal(currentK(e1).length, 64)
  assert.equal(canonical(e1), canonical(e2))
})

test("K changes when the verdict's basis changes: new evidence, resolved counterexample, confidence", () => {
  const base = complete()
  const k0 = currentK(base)
  assert.notEqual(currentK(addEvidence(base, { source: "file", ref: "b.txt", claim: "observed B" }, VER, AT)), k0)
  assert.notEqual(currentK(addVerdict(base, { claim: "C", confidence: 0.9, status: "FOUND", falsificationTest: "F" }, VER, AT)), k0)
  // resolving the only unresolved counterexample changes K by itself
  let f = addFalsify([], { counterexample: "cx", outcome: "survives" }, VER, AT)
  const kf = currentK(f)
  f = addFalsify(f, { counterexample: "answered", outcome: "withstood", resolves: "X1" }, VER, AT)
  assert.notEqual(currentK(f), kf)
})

test("FOUND on the complete ledger; requested FOUND stays FOUND", () => {
  assert.equal(derive(complete(), "FOUND").status, "FOUND")
})

test("each of the eight conditions being unmet blocks FOUND (1 lands INSUFFICIENT, others PROBABLE)", () => {
  const noEv = complete()
  assert.equal(derive(noEv.filter((x) => x.kind !== "evidence"), "FOUND").status, "INSUFFICIENT")
  const noPred = complete()
  noPred[noPred.findIndex((x) => x.kind === "hypothesis")].prediction = ""
  assert.equal(derive(noPred, "FOUND").status, "PROBABLE")
  // 3 + 7: a verified base plus one unverified evidence entry — conditions 3 and 7
  // unmet, still PROBABLE (all-unverified lands INSUFFICIENT and has its own test)
  const withUnvEntry = addEvidence(complete(), { source: "file", ref: "u.txt", claim: "unverified observation" }, UNV, AT)
  const d3 = derive(withUnvEntry, "FOUND")
  assert.equal(d3.status, "PROBABLE")
  assert.ok(d3.missing.some((m) => m.includes("condition 7")))
  const noCx = complete().filter((x) => x.kind !== "falsify")
  assert.equal(derive(noCx, "FOUND").status, "PROBABLE")
  const stale = complete()
  stale[stale.findIndex((x) => x.kind === "review")].reviewedKey = "stale-key"
  assert.equal(derive(stale, "FOUND").status, "PROBABLE")
  const partial = complete()
  partial[partial.findIndex((x) => x.kind === "review")].partial = true
  assert.equal(derive(partial, "FOUND").status, "PROBABLE")
  assert.equal(derive(complete({ confidence: 0.4 }), "FOUND").status, "INSUFFICIENT")
})

test("support is K-bound: valid at its own K, void after the content changes (K1-K2), restored by rollback (K2-K1)", () => {
  let e = []
  e = addEvidence(e, { source: "file", ref: "a.txt", claim: "A" }, VER, AT)
  e = addHypothesis(e, { hypothesis: "H", prediction: "P" }, VER, AT)
  e = addFalsify(e, { counterexample: "cx", outcome: "survives" }, VER, AT)
  e = addFalsify(e, { counterexample: "done", outcome: "withstood", resolves: "X1" }, VER, AT)
  e = addVerdict(e, { claim: "C", confidence: 0.8, status: "FOUND", falsificationTest: "F" }, VER, AT)
  const k1 = currentK(e)
  e = review(e, { reviewer: "truth-skeptic", verdict: "support", reviewedKey: k1, replication: { call: "t", outputRef: "o", predicted: "p", outcome: "confirmed" } }, VER)
  assert.equal(derive(e, "FOUND").status, "FOUND")
  e = addVerdict(e, { claim: "C2", confidence: 0.8, status: "FOUND", falsificationTest: "F" }, VER, AT)
  const k2 = currentK(e)
  assert.notEqual(k2, k1)
  assert.equal(derive(e, "FOUND").status, "PROBABLE")
  e = addHypothesis(e, { hypothesis: "H", prediction: "P" }, VER, AT)
  e = addVerdict(e, { claim: "C", confidence: 0.8, status: "FOUND", falsificationTest: "F" }, VER, AT)
  assert.equal(currentK(e), k1)
  assert.equal(derive(e, "FOUND").status, "FOUND")
})

test("challenges stick: they cap every later K until lifted by the same role across a K change", () => {
  let e = complete()
  const k1 = currentK(e)
  e = review(e, { reviewer: "truth-advocate", verdict: "challenge", reviewedKey: k1, note: "weak" }, VER)
  assert.equal(derive(e, "FOUND").status, "CONTESTED")
  const challengeId = e[e.length - 1].id
  e = addVerdict(e, { claim: "C-revised", confidence: 0.85, status: "FOUND", falsificationTest: "F" }, VER, AT)
  assert.equal(derive(e, "FOUND").status, "CONTESTED")
  const k2 = currentK(e)
  assert.throws(() => review(e, { reviewer: "truth-skeptic", verdict: "support", reviewedKey: k2, addresses: challengeId }, VER), isLedgerError)
  assert.throws(() => review(e, { reviewer: "truth-advocate", verdict: "neutral", reviewedKey: k2, addresses: challengeId }, VER), isLedgerError)
  assert.throws(() => review(e, { reviewer: "truth-advocate", verdict: "support", reviewedKey: k1, addresses: challengeId }, VER), /content change/)
  e = addEvidence(e, { source: "file", ref: "c.txt", claim: "more" }, VER, AT)
  const k3 = currentK(e)
  e = review(e, { reviewer: "truth-advocate", verdict: "support", reviewedKey: k3, addresses: challengeId }, VER)
  assert.notEqual(derive(e, "FOUND").status, "CONTESTED")
})

test("a lift survives a rollback (lift not K-bound), and the K1 support revives with K1", () => {
  let e = complete()
  const k1 = currentK(e)
  e = review(e, { reviewer: "truth-skeptic", verdict: "challenge", reviewedKey: k1 }, VER)
  const challengeId = e[e.length - 1].id
  e = addVerdict(e, { claim: "C2", confidence: 0.8, status: "FOUND", falsificationTest: "F" }, VER, AT)
  const k2 = currentK(e)
  e = review(e, { reviewer: "truth-skeptic", verdict: "support", reviewedKey: k2, addresses: challengeId }, VER)
  // v7 semantics: the challenge is lifted, condition 5 is satisfied by the lift support
  // (recorded at K2) and condition 3 by the original replication (not K-bound) — FOUND.
  assert.notEqual(derive(e, "FOUND").status, "CONTESTED")
  e = addHypothesis(e, { hypothesis: "H", prediction: "P", testDesign: "T" }, VER, AT)
  e = addVerdict(e, { claim: "C", confidence: 0.8, status: "FOUND", falsificationTest: "F" }, VER, AT)
  assert.equal(currentK(e), k1)
  const d = derive(e, "FOUND")
  assert.equal(d.status, "FOUND")
  assert.equal(d.activeChallengeIds.length, 0)
})

test("partial challenge caps CONTESTED; superseded by full challenge (still contested) or full support (uncapped)", () => {
  let e = complete()
  const k = currentK(e)
  e = review(e, { reviewer: "truth-advocate", verdict: "challenge", reviewedKey: k, partial: true }, VER)
  assert.equal(derive(e, "FOUND").status, "CONTESTED")
  const partialId = e[e.length - 1].id
  const withFullChallenge = review(e, { reviewer: "truth-advocate", verdict: "challenge", reviewedKey: k, addresses: partialId }, VER)
  assert.equal(derive(withFullChallenge, "FOUND").status, "CONTESTED")
  const withFullSupport = review(e, { reviewer: "truth-advocate", verdict: "support", reviewedKey: k, addresses: partialId }, VER)
  assert.notEqual(derive(withFullSupport, "FOUND").status, "CONTESTED")
})

test("a refuted replication is an unresolved counterexample: CONTESTED, and it changes K", () => {
  let e = complete()
  const k0 = currentK(e)
  e = review(e, { reviewer: "truth-advocate", verdict: "neutral", reviewedKey: k0, replication: { call: "t", outputRef: "o", predicted: "p", outcome: "refuted" } }, VER)
  const d = derive(e, "FOUND")
  assert.equal(d.status, "CONTESTED")
  assert.equal(d.refutedReplicationIds.length, 1)
  assert.notEqual(currentK(e), k0)
})

test("valid evidence requires verified provenance: all-unverified lands INSUFFICIENT, not PROBABLE", () => {
  assert.equal(derive(complete({ provenance: UNV }), "FOUND").status, "INSUFFICIENT")
})

test("the unverified/legacy/waived matrix", () => {
  let e = complete()
  const k = currentK(e)
  e = review(e, { reviewer: "truth-advocate", verdict: "challenge", reviewedKey: k }, UNV)
  assert.equal(derive(e, "FOUND").status, "CONTESTED")
  const e2 = complete({ provenance: UNV })
  const withWaive = recordRereview(e2, { waivedIds: e2.filter((x) => x.kind === "evidence").map((x) => x.id) }, CMD, AT)
  // E1 waived: it never counts afterwards, so the ledger has no valid evidence left —
  // INSUFFICIENT, but no unverified block either (condition 7 clean).
  assert.equal(derive(withWaive, "FOUND").status, "INSUFFICIENT")
  const legacy = complete({ provenance: LEG })
  assert.equal(derive(legacy, "FOUND").status, "INSUFFICIENT")
  const legacyWaived = recordRereview(legacy, { waivedIds: legacy.filter((x) => x.provenance?.check === "legacy").map((x) => x.id) }, CMD, AT)
  assert.equal(derive(legacyWaived, "FOUND").status, "FOUND")
})

test("the ladder short-circuits: step 1 precedes step 2", () => {
  let e = complete({ provenance: UNV })
  const k = currentK(e)
  e = review(e, { reviewer: "truth-advocate", verdict: "challenge", reviewedKey: k }, UNV)
  assert.equal(derive(e, "FOUND").status, "INSUFFICIENT")
  const low = complete({ confidence: 0.4 })
  assert.equal(derive(low, "FOUND").status, "INSUFFICIENT")
})

test("the requested status is an upper bound; mismatches leave a trace", () => {
  const e = complete()
  assert.equal(derive(e, "PROBABLE").status, "PROBABLE")
  assert.equal(derive(e, "CONTESTED").status, "CONTESTED")
  assert.equal(derive(e, "INSUFFICIENT").status, "INSUFFICIENT")
  const modest = addEvidence(complete(), { source: "file", ref: "z.txt", claim: "z" }, UNV, AT)
  const d = derive(modest, "FOUND")
  assert.equal(d.status, "PROBABLE")
  assert.equal(d.trace.length, 1)
  assert.equal(d.trace[0].requested, "FOUND")
  assert.equal(d.trace[0].derived, "PROBABLE")
  assert.ok(d.trace[0].missing.some((m) => m.includes("condition 7")))
})

test("condition 3 needs a confirmed replication from a verified review; refuted goes CONTESTED", () => {
  const e = complete()
  const rid = e.findIndex((x) => x.kind === "review")
  const noRep = JSON.parse(JSON.stringify(e))
  delete noRep[rid].replication
  assert.equal(derive(noRep, "FOUND").status, "PROBABLE")
  const refOnly = JSON.parse(JSON.stringify(e))
  refOnly[rid].replication.outcome = "refuted"
  assert.equal(derive(refOnly, "FOUND").status, "CONTESTED")
})
