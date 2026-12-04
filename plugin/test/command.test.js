import test from "node:test"
import assert from "node:assert/strict"
import { join } from "node:path"
import { RULES_DIR, RULE_FILES } from "../src/rules.js"
import { escaped, makeHarness, openCase } from "./helpers/harness.js"

// Expected values are spelled out as literals on purpose: they are the contract with case files,
// scripts and people, so a renamed constant must fail here instead of silently passing.
test("a new case opens as unknown and the investigation prompt is a complete procedure", async (t) => {
  const h = await makeHarness(t)
  const caseId = await openCase(h, "why did the build break?")
  const record = (await h.deps.load()).cases[caseId]
  assert.equal(record.truthType, "unknown")
  assert.equal(record.status, "open")

  const prompt = h.prompts.at(-1)
  assert.match(prompt, new RegExp(`^CASE ${caseId}$`, "m"))
  assert.match(prompt, /^QUESTION: why did the build break\?$/m)
  const rules = RULE_FILES.map((file) => escaped(join(RULES_DIR, file)))
  assert.match(prompt, new RegExp(`^1\\. Read the rulebook, ${rules[0]}, and the playbooks, ${rules[1]}\\.$`, "m"))
  // In order, one tool per step; classification comes before a playbook is chosen.
  const order = ["truth_classify", "If a playbook fits", "truth_hypothesis", "truth_evidence", "truth_falsify", "truth_replicate", "truth_verdict", "truth-skeptic or truth-advocate"]
  const positions = order.map((needle) => {
    const at = prompt.indexOf(needle)
    assert.ok(at >= 0, `the prompt should name ${needle}`)
    return at
  })
  assert.deepEqual(positions, [...positions].sort((a, b) => a - b))
  assert.match(prompt, /^4\. Record a testable hypothesis, an IF-THEN prediction and a read-only test design \(controls, uncertainty, alternative hypotheses\) with truth_hypothesis\.$/m)
  assert.match(prompt, /^7\. Verify by a second, independent path and record it with truth_replicate\.$/m)
  assert.match(prompt, new RegExp(`^9\\. Have truth-skeptic or truth-advocate review the case: give it the case ID and the case file, ${escaped(h.deps.caseFile(caseId))}`, "m"))
  assert.match(prompt, /^8\. Compare the evidence with the prediction and record the verdict with truth_verdict/m)
  assert.match(prompt, /^10\. Report the verdict with its derived status, the evidence refs and how to falsify it\. If the case calls for an external action, name it in the report; it is performed only through \/case act with the human's approval\.$/m)
  assert.match(prompt, /^Style: professional substance, detective delivery\.$/m)
})

test("/case verify re-opens a case and hands it to both reviewers", async (t) => {
  const h = await makeHarness(t)
  const caseId = await openCase(h)
  await h.run(`verify ${caseId}`)
  const prompt = h.prompts.at(-1)
  assert.match(prompt, new RegExp(`^REVERIFY CASE ${caseId}$`, "m"))
  assert.match(prompt, new RegExp(`^CASE FILE: ${escaped(h.deps.caseFile(caseId))}$`, "m"))
  assert.match(prompt, /^2\. Have truth-skeptic AND truth-advocate review the case: give each the case ID and the case file path\.$/m)
  assert.match(prompt, /record one with truth_verdict first; the reviews then bind to it/)
  assert.doesNotMatch(prompt, /after the reviews/)
  assert.match(prompt, /^Calibration is the human's; leave it unchanged\.$/m)
})

test("a reserved word used wrongly fails closed and creates nothing", async (t) => {
  const h = await makeHarness(t)
  const before = Object.keys((await h.deps.load()).cases).length
  const wrong = ["", "   ", "ledger extra", "verify", "verify case-2026120-abcde", "verify case-20261204-zzzzz extra", "act case-20261204-zzzzz", "act not-an-id do it", "open"]
  for (const text of wrong) {
    await h.run(text)
    assert.match(h.synthetic.at(-1), /Usage:/, `"${text}" should print usage`)
  }
  assert.deepEqual(h.prompts, [], "a wrong reserved word must not start an investigation")
  assert.equal(Object.keys((await h.deps.load()).cases).length, before)
})

test("an unknown or bare case id never becomes a new case", async (t) => {
  const h = await makeHarness(t)
  const caseId = await openCase(h)
  const unknown = "case-20261204-zzzzz"
  await h.run(`verify ${unknown}`)
  assert.equal(h.synthetic.at(-1), `Unknown case: ${unknown}`)
  await h.run(`act ${unknown} do something`)
  assert.equal(h.synthetic.at(-1), `Unknown case: ${unknown}`)
  await h.run(unknown)
  assert.equal(h.synthetic.at(-1), `Unknown case: ${unknown}`)
  await h.run(caseId)
  assert.equal(h.synthetic.at(-1), `Case ${caseId} exists. Use /case verify ${caseId}`)
  assert.equal(Object.keys((await h.deps.load()).cases).length, 1)
})

test("task words that happen to be property names, or the word open, still open a case with the question intact", async (t) => {
  const h = await makeHarness(t)
  for (const text of ["constructor fails on null", "toString returns [object Object]", "open the lock file"]) {
    const caseId = await openCase(h, text)
    assert.equal((await h.deps.load()).cases[caseId].question, text, text)
    assert.ok(h.prompts.at(-1).includes(`QUESTION: ${text}`), text)
  }
  // A property name in front of a case id is never dispatched as a verb: no token is minted.
  await h.run("toString case-20261204-zzzzz push the branch")
  assert.ok(!h.prompts.at(-1).includes("CONSENT TOKEN"), "a task must not mint a consent token")
  assert.equal(Object.keys((await h.deps.load()).cases).length, 4)
})

test("/case act states the one prohibition and leaves the guard to the tool", async (t) => {
  const h = await makeHarness(t)
  const caseId = await openCase(h)
  await h.run(`act ${caseId} push the branch`)
  const prompt = h.prompts.at(-1)
  assert.match(prompt, new RegExp(`^ACTION REQUEST FOR CASE ${caseId}$`, "m"))
  assert.match(prompt, /^ACTION: push the branch$/m)
  assert.match(prompt, /^CONSENT TOKEN: [0-9a-f]{64}$/m)
  assert.match(prompt, /Do not perform it before the human says Yes\./)
  assert.match(prompt, /the exact ACTION/)
  assert.doesNotMatch(prompt, /rejected by the tool|strictly/, "a guard the tool enforces is not restated")
})

test("/case rules answers with the rulebook instead of starting an investigation", async (t) => {
  const h = await makeHarness(t)
  await h.run("rules")
  assert.match(h.synthetic.at(-1), /=== scoring\.md ===/)
  assert.deepEqual(h.prompts, [])
})

test("/case rereview on the shipped build points at the cut-over instead of opening a case", async (t) => {
  const h = await makeHarness(t)
  const before = h.prompts.length
  await h.run("rereview case-20261204-abcde")
  assert.match(h.synthetic.at(-1), /does not support it yet/)
  assert.equal(h.prompts.length, before)
  const state = await h.deps.load()
  assert.equal(Object.keys(state.cases).length, 0)
})
