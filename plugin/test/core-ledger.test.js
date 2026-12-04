// A2 (ledger half): id minting, op validation, review budget per (role, K), partial
// supersession, lift validity rules, rereview waivers, append-only purity, and the
// chain head's in-place-edit detection.
import { test } from "node:test"
import assert from "node:assert/strict"
import {
  addEvidence, addFalsify, addHypothesis, addVerdict, addReview, recordRereview,
  reviewBudgetUsed, supersededPartialIds,
} from "../src/core/ledger.js"
import { chainState } from "../src/core/chain.js"
import { currentK } from "../src/core/derive.js"

const AT = "2026-12-04T00:00:00.000Z"
const VER = { origin: "tool", sessionID: "s1", messageID: "m1", callID: "c1", toolName: "truth_evidence", inputDigest: "d", check: "verified" }
const UNV = { ...VER, check: "unverified" }
const LEG = { origin: "legacy", check: "legacy" }
const CMD = { origin: "command", sessionID: "s1", commandDigest: "cd" }
const ROLES = ["truth-skeptic", "truth-advocate"]
const add = (e, input, p, at) => addReview(e, input, p, { reviewerIds: ROLES, at })

test("ids are minted monotonically per kind and never taken from input", () => {
  let e = []
  e = addEvidence(e, { source: "s", ref: "r", claim: "c" }, VER, AT)
  e = addEvidence(e, { source: "s", ref: "r", claim: "c2" }, VER, AT)
  e = addFalsify(e, { counterexample: "x", outcome: "survives" }, VER, AT)
  assert.deepEqual(e.map((x) => x.id), ["E1", "E2", "X1"])
})

test("evidence requires non-empty source, ref and claim", () => {
  assert.throws(() => addEvidence([], { source: "", ref: "r", claim: "c" }, VER, AT), { code: "LEDGER_INVALID" })
  assert.throws(() => addEvidence([], { source: "s", ref: "r", claim: "c" }, { check: "bogus" }, AT), { code: "LEDGER_INVALID" })
})

test("falsify validates outcome and the resolves chain", () => {
  let e = addFalsify([], { counterexample: "x", outcome: "survives" }, VER, AT)
  assert.throws(() => addFalsify(e, { counterexample: "y", outcome: "withstood", resolves: "X9" }, VER, AT), { code: "LEDGER_INVALID" })
  assert.throws(() => addFalsify(e, { counterexample: "y", outcome: "survives", resolves: "X1" }, VER, AT), { code: "LEDGER_INVALID" })
  e = addFalsify(e, { counterexample: "answered", outcome: "withstood", resolves: "X1" }, VER, AT)
  assert.equal(e[1].id, "X2")
})

test("hypothesis requires hypothesis and prediction; verdict validates confidence and status", () => {
  assert.throws(() => addHypothesis([], { hypothesis: "h" }, VER, AT), { code: "LEDGER_INVALID" })
  assert.throws(() => addVerdict([], { claim: "c", confidence: 1.5, status: "FOUND" }, VER, AT), { code: "LEDGER_INVALID" })
  assert.throws(() => addVerdict([], { claim: "c", confidence: 0.8, status: "TRUE" }, VER, AT), { code: "LEDGER_INVALID" })
})

test("review rejects unknown roles, bad verdicts and missing reviewedKey", () => {
  assert.throws(() => add([], { reviewer: "truth-minion", verdict: "support", reviewedKey: "k" }, VER, AT), { code: "LEDGER_INVALID" })
  assert.throws(() => add([], { reviewer: "truth-skeptic", verdict: "maybe", reviewedKey: "k" }, VER, AT), { code: "LEDGER_INVALID" })
  assert.throws(() => add([], { reviewer: "truth-skeptic", verdict: "support", reviewedKey: "" }, VER, AT), { code: "LEDGER_INVALID" })
})

test("review budget: two per (role, K), third rejected, other role unaffected, rereview resets", () => {
  let e = add([], { reviewer: "truth-skeptic", verdict: "neutral", reviewedKey: "k" }, VER, AT)
  e = add(e, { reviewer: "truth-skeptic", verdict: "support", reviewedKey: "k" }, VER, AT)
  assert.equal(reviewBudgetUsed(e, "truth-skeptic", "k"), 2)
  assert.throws(() => add(e, { reviewer: "truth-skeptic", verdict: "challenge", reviewedKey: "k" }, VER, AT), /budget/)
  e = add(e, { reviewer: "truth-advocate", verdict: "support", reviewedKey: "k" }, VER, AT)
  e = recordRereview(e, { waivedIds: [] }, CMD, AT)
  e = add(e, { reviewer: "truth-skeptic", verdict: "challenge", reviewedKey: "k" }, VER, AT)
  assert.equal(reviewBudgetUsed(e, "truth-skeptic", "k"), 1)
})

test("budget is per content key: reviews at another K do not consume this K's slots", () => {
  let e = add([], { reviewer: "truth-skeptic", verdict: "neutral", reviewedKey: "k1" }, VER, AT)
  e = add(e, { reviewer: "truth-skeptic", verdict: "support", reviewedKey: "k1" }, VER, AT)
  e = add(e, { reviewer: "truth-skeptic", verdict: "support", reviewedKey: "k2" }, VER, AT)
  assert.equal(reviewBudgetUsed(e, "truth-skeptic", "k2"), 1)
})

test("partial supersession: full review naming own partial consumes no slot; combinations", () => {
  let e = add([], { reviewer: "truth-skeptic", verdict: "challenge", reviewedKey: "k", partial: true }, VER, AT)
  e = add(e, { reviewer: "truth-skeptic", verdict: "neutral", reviewedKey: "k" }, VER, AT)
  assert.equal(reviewBudgetUsed(e, "truth-skeptic", "k"), 2)
  e = add(e, { reviewer: "truth-skeptic", verdict: "support", reviewedKey: "k", addresses: "R1" }, VER, AT)
  assert.ok(supersededPartialIds(e).has("R1"))
  assert.equal(reviewBudgetUsed(e, "truth-skeptic", "k"), 2)
  assert.throws(() => add(e, { reviewer: "truth-skeptic", verdict: "neutral", reviewedKey: "k" }, VER, AT), /budget/)
})

test("addresses rules: other role rejected; lift requires support and a K change; supersession requires same K", () => {
  let e = add([], { reviewer: "truth-skeptic", verdict: "challenge", reviewedKey: "k1" }, VER, AT)
  assert.throws(() => add(e, { reviewer: "truth-advocate", verdict: "support", reviewedKey: "k2", addresses: "R1" }, VER, AT), /same role/)
  assert.throws(() => add(e, { reviewer: "truth-skeptic", verdict: "support", reviewedKey: "k1", addresses: "R1" }, VER, AT), /content change/)
  assert.throws(() => add(e, { reviewer: "truth-skeptic", verdict: "neutral", reviewedKey: "k2", addresses: "R1" }, VER, AT), /requires a support/)
  let p = add([], { reviewer: "truth-skeptic", verdict: "support", reviewedKey: "k1", partial: true }, VER, AT)
  assert.throws(() => add(p, { reviewer: "truth-skeptic", verdict: "support", reviewedKey: "k2", addresses: "R1" }, VER, AT), /same content key/)
  assert.throws(() => add(p, { reviewer: "truth-skeptic", verdict: "support", reviewedKey: "k1", addresses: "R1", partial: true }, VER, AT), /non-partial/)
})

test("rereview may only waive unverified or legacy entries, and only as a command", () => {
  let e = addEvidence([], { source: "s", ref: "r", claim: "c" }, VER, AT)
  assert.throws(() => recordRereview([], { waivedIds: [] }, VER, AT), /command/)
  assert.throws(() => recordRereview(e, { waivedIds: ["E1"] }, CMD, AT), /unverified or legacy/)
  const u = addEvidence([], { source: "s", ref: "r", claim: "c" }, UNV, AT)
  e = recordRereview(u, { waivedIds: ["E1"] }, CMD, AT)
  assert.equal(e[1].command, "rereview")
})

test("ops are pure: the input array is never mutated", () => {
  const before = addEvidence([], { source: "s", ref: "r", claim: "c" }, VER, AT)
  const snapshot = JSON.stringify(before)
  addHypothesis(before, { hypothesis: "h", prediction: "p" }, VER, AT)
  addVerdict(before, { claim: "c", confidence: 0.9, status: "FOUND" }, VER, AT)
  assert.equal(JSON.stringify(before), snapshot)
})

test("chain head: match, no-record, append-type mismatch, and in-place edit as non-prefix", () => {
  let e = addEvidence([], { source: "s", ref: "r", claim: "c" }, VER, AT)
  const caseId = "case-20261204-test1"
  assert.equal(chainState(caseId, e, null).state, "no-record")
  const head0 = chainState(caseId, e, null).recomputed.head
  assert.equal(chainState(caseId, e, { head: head0, count: 1 }).state, "match")
  const stored = chainState(caseId, e, null).recomputed
  e = addEvidence(e, { source: "s", ref: "r", claim: "c2" }, VER, AT)
  const appended = chainState(caseId, e, stored)
  assert.equal(appended.state, "mismatch")
  assert.equal(appended.prefix, "append")
  assert.deepEqual(appended.diff, ["E2"])
  assert.equal(appended.reanchor, "diff-computable")
  const mutated = JSON.parse(JSON.stringify(e))
  mutated[0].claim = "tampered"
  const inplace = chainState(caseId, mutated, stored)
  assert.equal(inplace.state, "mismatch")
  assert.equal(inplace.prefix, "nonprefix")
  assert.equal(inplace.reanchor, "anchored-prefix-not-found")
  const g1 = chainState("case-20261204-test1", [], null)
  const g2 = chainState("case-20261204-test2", [], null)
  assert.notEqual(g1.recomputed.head, g2.recomputed.head)
  assert.equal(currentK([]).length, 64)
})
