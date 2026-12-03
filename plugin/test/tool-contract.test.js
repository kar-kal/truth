import test from "node:test"
import assert from "node:assert/strict"
import { CASE_STATUS, TRUTH_TYPES } from "../src/constants.js"
import { makeHarness, openCase } from "./helpers/harness.js"

const TOOL_NAMES = [
  "truth_calibrate", "truth_classify", "truth_consent", "truth_evidence", "truth_falsify",
  "truth_hypothesis", "truth_peer_review", "truth_replicate", "truth_verdict",
]
const investigator = { agent: "build" }

test("the engine registers exactly its nine tools, all reachable from Code Mode", async (t) => {
  const h = await makeHarness(t)
  assert.deepEqual(Object.keys(h.tools).sort(), TOOL_NAMES)
  for (const tool of Object.values(h.tools)) assert.equal(tool.options.codemode, true, `${tool.name} should be callable from Code Mode`)
})

test("tool schemas require what the rulebook requires and accept nothing else", async (t) => {
  const h = await makeHarness(t)
  const schema = (name) => h.tools[name].input
  assert.deepEqual(schema("truth_evidence").required, ["caseId", "source", "ref", "claim"])
  assert.deepEqual(Object.keys(schema("truth_evidence").properties).sort(), ["accessedAt", "caseId", "claim", "ref", "source", "strength", "version"])
  assert.deepEqual(schema("truth_verdict").required, ["caseId", "claim", "confidence", "status", "falsificationTest"])
  assert.deepEqual(schema("truth_consent").required, ["caseId", "action", "token", "decision"])
  assert.deepEqual(schema("truth_classify").properties.truthType.enum, [...TRUTH_TYPES])
  for (const tool of Object.values(h.tools)) assert.equal(tool.input.additionalProperties, false, `${tool.name} must reject unknown fields`)
})

test("evidence keeps the metadata of external sources", async (t) => {
  const h = await makeHarness(t)
  const caseId = await openCase(h)
  const item = { caseId, source: "web", ref: "https://opencode.ai/docs/build/plugins", claim: "plugins can add tools", accessedAt: "2026-12-03T17:05:30Z", version: "v2" }
  const result = await h.tools.truth_evidence.execute(item, investigator)
  assert.match(result.content, /^Evidence attached to /)
  assert.equal((await h.deps.load()).cases[caseId].evidence[0].accessedAt, item.accessedAt)
  assert.match(await readFileOf(h, caseId), /accessed=2026-12-03T17:05:30Z version=v2/)
})

test("a verdict without evidence is downgraded and says why", async (t) => {
  const h = await makeHarness(t)
  const caseId = await openCase(h)
  const result = await h.tools.truth_verdict.execute({ caseId, claim: "c", confidence: 0.9, status: "FOUND", falsificationTest: "f" }, investigator)
  assert.match(result.content, /FOUND downgraded to INSUFFICIENT: missing evidence, prediction check, replication, independent peer review/)
  const { verdict, status } = (await h.deps.load()).cases[caseId]
  assert.equal(verdict.status, "INSUFFICIENT")
  assert.equal(verdict.downgradedFrom, "FOUND")
  assert.equal(status, CASE_STATUS.VERDICT)
})

test("calibration and consent are refused when there is nothing to act on", async (t) => {
  const h = await makeHarness(t)
  const caseId = await openCase(h)
  const calibrate = await h.tools.truth_calibrate.execute({ caseId, decision: "accept" }, investigator)
  assert.equal(calibrate.content, `Cannot calibrate ${caseId}: no verdict yet.`)
  const noPending = await h.tools.truth_consent.execute({ caseId, action: "push", token: "nope", decision: "approve" }, investigator)
  assert.equal(noPending.content, "Consent rejected: no matching pending action; run /case act <caseID> <action> first.")
  const noAction = await h.tools.truth_consent.execute({ caseId, action: "   ", token: "nope", decision: "approve" }, investigator)
  assert.equal(noAction.content, "Consent rejected: action must be non-empty.")
})

test("a reviewer may write nothing but its peer review", async (t) => {
  const h = await makeHarness(t)
  const caseId = await openCase(h)
  const before = JSON.stringify((await h.deps.load()).cases[caseId])
  for (const name of TOOL_NAMES.filter((tool) => tool !== "truth_peer_review")) {
    const result = await h.tools[name].execute({ caseId }, { agent: "truth-advocate" })
    assert.equal(result.content, "Rejected: truth-advocate is a reviewer and may only record truth_peer_review.", name)
  }
  assert.equal(JSON.stringify((await h.deps.load()).cases[caseId]), before, "no reviewer call may change the case")
  assert.match((await h.tools.truth_peer_review.execute({ caseId, verdict: "support", note: "read the file" }, { agent: "truth-advocate" })).content, /^Independent peer review recorded/)
})

async function readFileOf(h, caseId) {
  const { readFile } = await import("node:fs/promises")
  return readFile(h.deps.caseFile(caseId), "utf8")
}