import test from "node:test"
import assert from "node:assert/strict"
import {
  addClassification, addHypothesis, addEvidence, addFalsify, addVerdict,
  addReview, addCommand, LedgerError,
} from "../src/core/ledger.js"
import { project } from "../src/core/projection.js"
import { evaluate } from "../src/core/policy.js"
import { verifyChain, rowHash, genesisHash } from "../src/core/chain.js"
import { parseJournal, serializeJournal } from "../src/core/journal.js"

const prov = (check = "verified") => ({
  origin: "tool", sessionID: "ses_test", messageID: "msg_test", callID: "call_test",
  toolName: "truth_test", inputDigest: "digest", check,
})
const at = "2026-12-04T00:00:00.000Z"
const reviewer = "truth-skeptic"
const roles = ["truth-skeptic", "truth-advocate"]

function base() {
  let entries = []
  entries = addClassification(entries, { truthType: "factual", rationale: "runtime behavior of the engine" }, prov(), at)
  entries = addHypothesis(entries, {
    hypothesis: "the tool is registered",
    prediction: "if registered, /api/tool lists it",
    testDesign: "read the registry only; do not mutate the session",
  }, prov(), at)
  entries = addEvidence(entries, {
    source: "runtime", ref: "/api/tool", claim: "the registry lists truth_verdict", accessedAt: at,
  }, prov(), at)
  entries = addFalsify(entries, { counterexample: "the registry omits it", outcome: "survives" }, prov(), at)
  entries = addFalsify(entries, { counterexample: "the registry omits it", outcome: "withstood", resolves: "X1" }, prov(), at)
  entries = addVerdict(entries, {
    claim: "the tool is registered", confidence: 0.9, status: "FOUND",
    falsificationTest: "the registry omits truth_verdict", predictionOutcome: "confirmed",
  }, prov(), at)
  return entries
}

function review(entries, overrides = {}) {
  const current = project(entries)
  const input = {
    verdict: "support", note: "checked /api/tool and /plugin/src/core/tools.js",
    reviewedKey: current.K,
    replication: { call: "truth_verdict", outputRef: "/api/tool", predicted: "listed", outcome: "confirmed" },
    ...overrides,
  }
  return addReview(entries, input, prov(), { reviewer, reviewerIds: roles, at })
}

test("the full evidentiary chain derives FOUND", () => {
  const entries = review(base())
  const p = project(entries)
  const d = evaluate(p)
  assert.equal(d.status, "FOUND")
  assert.deepEqual(d.missing, [])
  for (const number of Object.keys(d.conditions)) assert.equal(d.conditions[number], true, "condition " + number)
})

test("predictionOutcome is required and refuted means CONTESTED", () => {
  assert.throws(() => addVerdict([], {
    claim: "x", confidence: 0.9, status: "FOUND", falsificationTest: "y",
  }, prov(), at), /predictionOutcome/)
  let entries = base().slice(0, -1)
  entries = addVerdict(entries, {
    claim: "x", confidence: 0.9, status: "FOUND", falsificationTest: "y", predictionOutcome: "refuted",
  }, prov(), at)
  assert.equal(evaluate(project(entries)).status, "CONTESTED")
})

test("a stale review is rejected", () => {
  const entries = review(base())
  assert.throws(() => addReview(entries, {
    verdict: "support", note: "checked /api/tool", reviewedKey: "deadbeef",
  }, prov(), { reviewer, reviewerIds: roles, at }), /stale/)
})

test("a third review by one role on the same K is rejected", () => {
  let entries = review(base())
  entries = review(entries, { verdict: "neutral" })
  assert.throws(() => review(entries, { verdict: "neutral" }), /budget exhausted/)
})

test("new evidence changes K and invalidates the old support", () => {
  let entries = review(base())
  assert.equal(evaluate(project(entries)).status, "FOUND")
  entries = addEvidence(entries, { source: "runtime", ref: "/api/tool/2", claim: "independent listing" }, prov(), at)
  const p = project(entries)
  assert.equal(p.validEvidence.length, 2)
  assert.equal(evaluate(p).status, "PROBABLE")
  assert.equal(evaluate(p).conditions[5], false)
})

test("the review note needs one checkable reference", () => {
  assert.throws(() => review(base(), { note: "ok" }), /checkable reference/)
})

test("overrule lifts a partial challenge without deleting it", () => {
  let entries = review(base())
  const k = project(entries).K
  entries = addReview(entries, {
    verdict: "challenge", note: "could not verify /api/tool in this session", reviewedKey: k, partial: true,
  }, prov(), { reviewer: "truth-advocate", reviewerIds: roles, at })
  assert.equal(evaluate(project(entries)).status, "CONTESTED")
  entries = addCommand(entries, "overrule", { reviewId: "R2", reason: "human checked /api/tool and the challenge is factually wrong" }, prov("verified"), at)
  const p = project(entries)
  assert.equal(p.overruledReviewIds.has("R2"), true)
  // The support review plus the peer replication remain valid on the unchanged K.
  assert.equal(evaluate(p).status, "FOUND")
})

test("withstood must resolve an existing survives counterexample", () => {
  assert.throws(() => addFalsify([], {
    counterexample: "x", outcome: "withstood", resolves: "X9",
  }, prov(), at), /existing counterexample/)
})

test("chain verification pinpoints the edited row", () => {
  const header = { id: "case-20261204-abc123", question: "q", createdAt: at }
  const entries = base()
  const rows = []
  let previous = genesisHash(header)
  for (const entry of entries) {
    const hash = rowHash(entry, previous)
    rows.push({ e: entry, h: hash })
    previous = hash
  }
  assert.equal(verifyChain(header, rows).ok, true)
  const tampered = JSON.parse(JSON.stringify(rows))
  tampered[2].e.claim = "edited outside the write path"
  const result = verifyChain(header, tampered)
  assert.equal(result.ok, false)
  assert.equal(result.brokenAt, 3)
})

test("journal round-trips entries and marks v1 files as legacy", () => {
  const header = { id: "case-20261204-abc123", question: "q", createdAt: at }
  const entries = base()
  let previous = genesisHash(header)
  const rows = entries.map((entry) => {
    const hash = rowHash(entry, previous)
    previous = hash
    return { e: entry, h: hash }
  })
  const text = serializeJournal(header, rows)
  const parsed = parseJournal(text)
  assert.equal(parsed.chain.ok, true)
  assert.equal(parsed.entries.length, entries.length)
  assert.throws(() => parseJournal("<!-- truth-case:v1\n{}\n"), /legacy/)
})
