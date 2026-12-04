// A4, default flow (branch c): consent and calibration are model-mediated — the engine
// marks the flow itself, no tool accepts a human-origin marker, and the /case prompt
// carries the approved verdict-before-review order.
import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { makeEngine } from "./helpers/registration-harness.js"

const MAIN = { sessionID: "s1", agent: "build", messageID: "m1", id: "c-main" }

const openCase = async (eng) => {
  await eng.runCommand("should we push the branch?")
  return eng.prompts[eng.prompts.length - 1].match(/case-\d{8}-[a-z0-9]+/)[0]
}

test("A4(c): consent flows through /case act + truth_consent and is marked model-mediated", async (t) => {
  const eng = await makeEngine(t)
  const caseId = await openCase(eng)
  await eng.runCommand("act " + caseId + " push the branch")
  const token = eng.prompts[eng.prompts.length - 1].match(/CONSENT TOKEN: ([0-9a-f]+)/)[1]
  const r = await eng.callTool("truth_consent", { caseId, action: "push the branch", token, decision: "approve" }, MAIN)
  assert.match(r.content, /recorded on/)
  const raw = readFileSync(eng.caseFile(caseId), "utf8")
  assert.match(raw, /"kind":"consent"/)
  assert.match(raw, /"flow":"model-mediated"/)
  // the token is consumed: a second consent with the same token is rejected
  const again = await eng.callTool("truth_consent", { caseId, action: "push the branch", token, decision: "approve" }, MAIN)
  assert.match(again.content, /Rejected/)
})

test("A4(c): consent without a pending action is rejected", async (t) => {
  const eng = await makeEngine(t)
  const caseId = await openCase(eng)
  const r = await eng.callTool("truth_consent", { caseId, action: "push the branch", token: "deadbeef", decision: "approve" }, MAIN)
  assert.match(r.content, /Rejected/)
  assert.match(r.content, /pending action/)
})

test("A4(c): calibration is model-mediated and needs a verdict first", async (t) => {
  const eng = await makeEngine(t)
  const caseId = await openCase(eng)
  const early = await eng.callTool("truth_calibrate", { caseId, decision: "accept" }, MAIN)
  assert.match(early.content, /Rejected/)
  await eng.callTool("truth_verdict", { caseId, claim: "C", confidence: 0.8, status: "PROBABLE", falsificationTest: "F" }, MAIN)
  const r = await eng.callTool("truth_calibrate", { caseId, decision: "accept" }, MAIN)
  assert.match(r.content, /recorded on/)
  const raw = readFileSync(eng.caseFile(caseId), "utf8")
  assert.match(raw, /"kind":"calibration"/)
  assert.match(raw, /"flow":"model-mediated"/)
})

test("A4 structural: no tool accepts a human-origin marker as input; rereview is a command, not a tool", async (t) => {
  const eng = await makeEngine(t)
  assert.equal(eng.toolByName("truth_rereview"), undefined)
  for (const tool of eng.tools) {
    const input = JSON.stringify(tool.input ?? {})
    assert.ok(!input.includes('"origin"'), tool.name + " must not take origin as input")
    assert.ok(!input.includes('"flow"'), tool.name + " must not take flow as input")
  }
})

test("A4(c): the open prompt records the verdict (step 8) before the reviews (step 9); verify says 'first'", async (t) => {
  const eng = await makeEngine(t)
  await eng.runCommand("does the fix hold?")
  const prompt = eng.prompts[eng.prompts.length - 1]
  const step8 = prompt.indexOf("8. Compare the evidence with the prediction")
  const step9 = prompt.indexOf("9. Have truth-skeptic or truth-advocate review the case")
  assert.ok(step8 > 0 && step9 > step8, "verdict step must precede the review step")
  assert.match(prompt, /8\.[^\n]*truth_verdict/)
  assert.match(prompt, /9\.[^\n]*reviewedKey/)
  await eng.runCommand("verify " + prompt.match(/case-\d{8}-[a-z0-9]+/)[0])
  const verify = eng.prompts[eng.prompts.length - 1]
  assert.match(verify, /record one with truth_verdict first; the reviews then bind to it/)
  assert.doesNotMatch(verify, /after the reviews/)
})
