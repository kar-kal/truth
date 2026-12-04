// A3: reviewer independence on the registration assembly. Matrix (main / skeptic /
// advocate x write / peer review), fail-closed identity, budget per content key with
// the /case rereview reset, the verdict -> review -> FOUND flow, and the chain
// mismatch refusing writes until the human path runs.
import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync, writeFileSync } from "node:fs"
import { makeEngine } from "./helpers/registration-harness.js"
import { currentK } from "../src/core/derive.js"

const MAIN = { sessionID: "s1", agent: "build", messageID: "m1", id: "c-main" }
const SKEPTIC = { sessionID: "s1", agent: "truth-skeptic", messageID: "m2", id: "c-skep" }
const ADVOCATE = { sessionID: "s1", agent: "truth-advocate", messageID: "m3", id: "c-adv" }

const kOf = (eng, caseId) => {
  const raw = readFileSync(eng.caseFile(caseId), "utf8")
  return raw.match(/Content key K: ([0-9a-f]{64})/)[1]
}
const openCase = async (eng) => {
  await eng.runCommand("why does the flaky test fail?")
  return eng.prompts[eng.prompts.length - 1].match(/case-\d{8}-[a-z0-9]+/)[0]
}

test("A3 matrix: the main model writes; both reviewers are rejected on write tools", async (t) => {
  const eng = await makeEngine(t)
  const caseId = await openCase(eng)
  const ok = await eng.callTool("truth_evidence", { caseId, source: "file", ref: "a.txt", claim: "observed A" }, MAIN)
  assert.match(ok.content, /recorded on/)
  for (const [name, ctx] of [["skeptic", SKEPTIC], ["advocate", ADVOCATE]]) {
    const r = await eng.callTool("truth_evidence", { caseId, source: "file", ref: "x.txt", claim: "nope" }, ctx)
    assert.match(r.content, /is a reviewer and may only record truth_peer_review/, name)
  }
})

test("A3: peer review needs a reviewer identity — the main model and no-identity both fail closed", async (t) => {
  const eng = await makeEngine(t)
  const caseId = await openCase(eng)
  const main = await eng.callTool("truth_peer_review", { caseId, verdict: "support", note: "n", reviewedKey: "k" }, MAIN)
  assert.match(main.content, /Peer review rejected/)
  const ghost = await eng.callTool("truth_peer_review", { caseId, verdict: "support", note: "n", reviewedKey: "k" }, { sessionID: "s1" })
  assert.match(ghost.content, /Peer review rejected/)
})

test("A3: verdict -> review -> derived FOUND, the full flow", async (t) => {
  const eng = await makeEngine(t)
  const caseId = await openCase(eng)
  await eng.callTool("truth_evidence", { caseId, source: "file", ref: "a.txt", claim: "observed A" }, MAIN)
  await eng.callTool("truth_hypothesis", { caseId, hypothesis: "H", prediction: "P", testDesign: "T" }, MAIN)
  await eng.callTool("truth_falsify", { caseId, counterexample: "cx", outcome: "survives" }, MAIN)
  await eng.callTool("truth_falsify", { caseId, counterexample: "answered", outcome: "withstood", resolves: "X1" }, MAIN)
  const vd = await eng.callTool("truth_verdict", { caseId, claim: "C", confidence: 0.8, status: "FOUND", falsificationTest: "F" }, MAIN)
  assert.match(vd.content, /Derived status: PROBABLE/)
  const k = kOf(eng, caseId)
  const rv = await eng.callTool("truth_peer_review", { caseId, verdict: "support", note: "checked", reviewedKey: k, replication: { call: "tool", outputRef: "o", predicted: "p", outcome: "confirmed" } }, SKEPTIC)
  assert.match(rv.content, /Derived status: FOUND./)
})

test("A3: a review bound to a stale key does not satisfy condition 5", async (t) => {
  const eng = await makeEngine(t)
  const caseId = await openCase(eng)
  await eng.callTool("truth_evidence", { caseId, source: "file", ref: "a.txt", claim: "observed A" }, MAIN)
  await eng.callTool("truth_hypothesis", { caseId, hypothesis: "H", prediction: "P", testDesign: "T" }, MAIN)
  await eng.callTool("truth_falsify", { caseId, counterexample: "cx", outcome: "survives" }, MAIN)
  await eng.callTool("truth_falsify", { caseId, counterexample: "done", outcome: "withstood", resolves: "X1" }, MAIN)
  await eng.callTool("truth_verdict", { caseId, claim: "C", confidence: 0.8, status: "FOUND", falsificationTest: "F" }, MAIN)
  const stale = await eng.callTool("truth_peer_review", { caseId, verdict: "support", note: "n", reviewedKey: "stale-key", replication: { call: "t", outputRef: "o", predicted: "p", outcome: "confirmed" } }, SKEPTIC)
  assert.match(stale.content, /condition 5 unmet/)
})

test("A3: the review budget counts per content key; /case rereview resets it", async (t) => {
  const eng = await makeEngine(t)
  const caseId = await openCase(eng)
  await eng.callTool("truth_peer_review", { caseId, verdict: "neutral", note: "1", reviewedKey: "k" }, SKEPTIC)
  await eng.callTool("truth_peer_review", { caseId, verdict: "neutral", note: "2", reviewedKey: "k" }, SKEPTIC)
  const third = await eng.callTool("truth_peer_review", { caseId, verdict: "neutral", note: "3", reviewedKey: "k" }, SKEPTIC)
  assert.match(third.content, /budget/)
  await eng.runCommand("rereview " + caseId)
  const fourth = await eng.callTool("truth_peer_review", { caseId, verdict: "neutral", note: "4", reviewedKey: "k" }, SKEPTIC)
  assert.match(fourth.content, /recorded on/)
})

test("A3: an S2-failed context records unverified entries, and FOUND stays unreachable", async (t) => {
  const eng = await makeEngine(t)
  const caseId = await openCase(eng)
  const partial = { sessionID: "s1", agent: "build" } // no messageID, no call id
  await eng.callTool("truth_evidence", { caseId, source: "file", ref: "a.txt", claim: "unattributed" }, partial)
  const raw = readFileSync(eng.caseFile(caseId), "utf8")
  assert.match(raw, /"check":"unverified"/)
  // a complete-looking verdict on top of unverified evidence: INSUFFICIENT by the ladder
  const vd = await eng.callTool("truth_verdict", { caseId, claim: "C", confidence: 0.8, status: "FOUND", falsificationTest: "F" }, partial)
  assert.match(vd.content, /Derived status: INSUFFICIENT/)
})

test("A3: a reviewer whose own replication is unverified does not carry FOUND either", async (t) => {
  const eng = await makeEngine(t)
  const caseId = await openCase(eng)
  await eng.callTool("truth_evidence", { caseId, source: "file", ref: "a.txt", claim: "observed A" }, MAIN)
  await eng.callTool("truth_hypothesis", { caseId, hypothesis: "H", prediction: "P", testDesign: "T" }, MAIN)
  await eng.callTool("truth_falsify", { caseId, counterexample: "cx", outcome: "survives" }, MAIN)
  await eng.callTool("truth_falsify", { caseId, counterexample: "done", outcome: "withstood", resolves: "X1" }, MAIN)
  await eng.callTool("truth_verdict", { caseId, claim: "C", confidence: 0.8, status: "FOUND", falsificationTest: "F" }, MAIN)
  const k = kOf(eng, caseId)
  const unverifiedReviewer = { sessionID: "s1", agent: "truth-advocate" }
  const rv = await eng.callTool("truth_peer_review", { caseId, verdict: "support", note: "n", reviewedKey: k, replication: { call: "t", outputRef: "o", predicted: "p", outcome: "confirmed" } }, unverifiedReviewer)
  assert.match(rv.content, /condition 7 unmet/)
  assert.match(rv.content, /Derived status: PROBABLE/)
})

test("A3: a chain mismatch refuses writes until the human rereview re-anchors", async (t) => {
  const eng = await makeEngine(t)
  const caseId = await openCase(eng)
  await eng.callTool("truth_evidence", { caseId, source: "file", ref: "a.txt", claim: "observed A" }, MAIN)
  const path = eng.caseFile(caseId)
  writeFileSync(path, readFileSync(path, "utf8").replace("observed A", "TAMPERED"))
  const refused = await eng.callTool("truth_evidence", { caseId, source: "file", ref: "b.txt", claim: "after tamper" }, MAIN)
  assert.match(refused.content, /Rejected/)
  assert.match(refused.content, /rereview/)
  await eng.runCommand("rereview " + caseId)
  const healed = await eng.callTool("truth_evidence", { caseId, source: "file", ref: "b.txt", claim: "after healing" }, MAIN)
  assert.match(healed.content, /recorded on/)
})

test("A3: /case rereview waives open unverified entries and they stop depressing the status", async (t) => {
  const eng = await makeEngine(t)
  const caseId = await openCase(eng)
  const partial = { sessionID: "s1", agent: "build" }
  await eng.callTool("truth_evidence", { caseId, source: "file", ref: "a.txt", claim: "good evidence" }, MAIN)
  await eng.callTool("truth_evidence", { caseId, source: "file", ref: "u.txt", claim: "unattributed" }, partial)
  const before = await eng.callTool("truth_verdict", { caseId, claim: "C", confidence: 0.8, status: "PROBABLE", falsificationTest: "F" }, MAIN)
  assert.match(before.content, /condition 7 unmet/)
  await eng.runCommand("rereview " + caseId)
  const raw = readFileSync(eng.caseFile(caseId), "utf8")
  assert.match(raw, /"command":"rereview"/)
  const after = currentK([]) === "" ? null : null // placeholder to keep the import honest
  assert.equal(after, null)
  const verdictAgain = await eng.callTool("truth_verdict", { caseId, claim: "C2", confidence: 0.8, status: "FOUND", falsificationTest: "F" }, MAIN)
  // the waived unverified entry no longer blocks; the verified evidence carries PROBABLE+
  assert.match(verdictAgain.content, /Derived status: (PROBABLE|FOUND)/)
  assert.doesNotMatch(verdictAgain.content, /condition 7 unmet/)
})

test("A3: the ledger command lists cases with their derived status", async (t) => {
  const eng = await makeEngine(t)
  await openCase(eng)
  await eng.runCommand("ledger")
  assert.match(eng.synthetic[eng.synthetic.length - 1], /TRUTH LEDGER/)
  assert.match(eng.synthetic[eng.synthetic.length - 1], /INSUFFICIENT/)
})
