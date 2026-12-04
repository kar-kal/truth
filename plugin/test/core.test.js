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
import { parseCommand, USAGE } from "../src/core/grammar.js"
import { COMMANDS, LEDGER_COMMANDS } from "../src/core/commands.js"
import { COMMAND_NAMES } from "../src/core/constants.js"

const prov = (check = "verified", sessionID = "ses_test") => ({
  origin: "tool", sessionID, messageID: "msg_test", callID: "call_test",
  toolName: "truth_test", inputDigest: "digest", check,
})
const reviewProv = (sessionID = "ses_reviewer") => prov("verified", sessionID)
const at = "2026-12-04T00:00:00.000Z"
const reviewer = "truth-skeptic"
const roles = ["truth-skeptic", "truth-advocate"]

function base(tier = "L1", truthType = "factual") {
  let entries = []
  entries = addClassification(entries, { truthType, rationale: "runtime behavior of the engine" }, prov(), at)
  entries = addHypothesis(entries, {
    hypothesis: "the tool is registered",
    prediction: "if registered, /api/tool lists it",
    testDesign: "read the registry only; do not mutate the session",
  }, prov(), at)
  entries = addEvidence(entries, {
    source: "runtime", ref: "/api/tool", claim: "the registry lists truth_verdict", tier, accessedAt: at,
    artifact: { kind: "command", locator: "/api/tool", sha256: "a".repeat(64) },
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
    replication: {
      call: "truth_verdict", outputRef: "/api/tool", predicted: "listed", outcome: "confirmed",
      replay: { command: "read /api/tool", exitCode: 0, outputSha256: "a".repeat(64), matched: true },
    },
    ...overrides,
  }
  return addReview(entries, input, reviewProv(), { reviewer, reviewerIds: roles, at })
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
  entries = addEvidence(entries, { source: "runtime", ref: "/api/tool/2", claim: "independent listing", tier: "L1" }, prov(), at)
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
  }, reviewProv("ses_advocate"), { reviewer: "truth-advocate", reviewerIds: roles, at })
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

test("the hypothesis must be recorded before the evidence", () => {
  let entries = base()
  entries = addHypothesis(entries, {
    hypothesis: "a later hypothesis",
    prediction: "it should still fail the order rule",
    testDesign: "record it after the evidence",
  }, prov(), at)
  const d = evaluate(project(entries))
  assert.equal(d.conditions[2], false)
  assert.equal(d.status, "PROBABLE")
  assert.match(d.missing.join(" "), /after evidence/)
})

test("evidence tier is required and factual cases need L1/L2", () => {
  assert.throws(() => addEvidence([], {
    source: "runtime", ref: "/api", claim: "no tier",
  }, prov(), at), /tier/)
  let entries = review(base("L4"))
  const factual = evaluate(project(entries))
  assert.equal(factual.conditions[1], false)
  assert.match(factual.missing.join(" "), /L1\/L2/)
  entries = review(base("L4", "normative"))
  assert.equal(evaluate(project(entries)).conditions[1], true)
})

test("a review from the verdict session is not independent", () => {
  let entries = base()
  const current = project(entries)
  entries = addReview(entries, {
    verdict: "support", note: "checked /api/tool from the same session", reviewedKey: current.K,
    replication: {
      call: "read", outputRef: "/api/tool", predicted: "listed", outcome: "confirmed",
      replay: { command: "read /api/tool", exitCode: 0, outputSha256: "a".repeat(64), matched: true },
    },
  }, prov("verified", "ses_test"), { reviewer, reviewerIds: roles, at })
  const d = evaluate(project(entries))
  assert.equal(d.conditions[5], false)
  assert.equal(d.conditions[3], false)
  assert.match(d.missing.join(" "), /independent/)
})

test("the command table is the only command vocabulary", () => {
  assert.deepEqual([...COMMAND_NAMES], [...LEDGER_COMMANDS])
  for (const name of Object.keys(COMMANDS)) assert.match(USAGE, new RegExp("/case " + name))
  assert.deepEqual(parseCommand("show case-20261204-abc123"), { kind: "show", caseId: "case-20261204-abc123" })
  assert.deepEqual(parseCommand("/case budget reset case-20261204-abc123"), { kind: "budget", caseId: "case-20261204-abc123" })
  assert.deepEqual(parseCommand("overrule case-20261204-abc123 R2 the human checked /path"), {
    kind: "overrule", caseId: "case-20261204-abc123", reviewId: "R2", reason: "the human checked /path",
  })
  assert.deepEqual(parseCommand("open ledger"), { kind: "open", question: "ledger" })
  assert.equal(parseCommand("show").kind, "usage")
  assert.equal(parseCommand("act case-20261204-abc123 publish").kind, "act")
  assert.equal(COMMANDS.verify, undefined)
  assert.equal(parseCommand("verify case-20261204-abc123").kind, "usage")
})

test("a declared replication is not enough for FOUND without a replay", () => {
  const entries = review(base(), {
    replication: { call: "truth_verdict", outputRef: "/api/tool", predicted: "listed", outcome: "confirmed" },
  })
  const d = evaluate(project(entries))
  assert.equal(d.conditions[3], false)
  assert.equal(d.status, "PROBABLE")
  assert.match(d.missing.join(" "), /replayed/)
})

test("a replay output hash must match a recorded artifact", () => {
  const entries = review(base(), {
    replication: {
      call: "truth_verdict", outputRef: "/api/tool", predicted: "listed", outcome: "confirmed",
      replay: { command: "read /api/tool", exitCode: 0, outputSha256: "b".repeat(64), matched: true },
    },
  })
  const d = evaluate(project(entries))
  assert.equal(d.conditions[3], false)
  assert.equal(d.status, "PROBABLE")
})
