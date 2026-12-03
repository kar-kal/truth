import test from "node:test"
import assert from "node:assert/strict"
import { join } from "node:path"
import { RULES_DIR, RULE_FILES } from "../src/rules.js"
import { escaped, makeHarness, openCase } from "./helpers/harness.js"

// Expected values are spelled out as literals on purpose: they are the contract with case files,
// scripts and people, so a renamed constant must fail here instead of silently passing.
test("a new case opens as unknown and the investigation prompt carries the method", async (t) => {
  const h = await makeHarness(t)
  const caseId = await openCase(h, "why did the build break?")
  const record = (await h.deps.load()).cases[caseId]
  assert.equal(record.truthType, "unknown")
  assert.equal(record.status, "open")

  const prompt = h.prompts.at(-1)
  assert.match(prompt, new RegExp(`^CASE ${caseId}$`, "m"))
  assert.match(prompt, /^QUESTION: why did the build break\?$/m)
  const rules = RULE_FILES.map((file) => escaped(join(RULES_DIR, file))).join(" and ")
  assert.match(prompt, new RegExp(`^0\\. Read the truth rules with the read tool: ${rules}\\.$`, "m"))
  assert.match(prompt, /Human Accept\/Override is calibration, not peer review/)
  for (const tool of ["truth_classify", "truth_hypothesis", "truth_evidence", "truth_falsify", "truth_replicate", "truth_peer_review", "truth_verdict"]) {
    assert.ok(prompt.includes(tool), `the prompt should name ${tool}`)
  }
  assert.match(prompt, /^4c\. Launch truth-skeptic or truth-advocate with the subagent tool/m)
  assert.match(prompt, /record its review before it runs out of steps/)
})

test("/case verify re-opens a case and names both reviewers", async (t) => {
  const h = await makeHarness(t)
  const caseId = await openCase(h)
  await h.run(`verify ${caseId}`)
  const prompt = h.prompts.at(-1)
  assert.match(prompt, new RegExp(`^REVERIFY CASE ${caseId}$`, "m"))
  assert.match(prompt, new RegExp(`^CASE FILE: ${escaped(h.deps.caseFile(caseId))}$`, "m"))
  assert.match(prompt, /Launch truth-skeptic AND truth-advocate with the subagent tool/)
  assert.match(prompt, /Do NOT call truth_peer_review yourself/)
  assert.match(prompt, /Do not change calibration/)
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

test("/case rules answers with the rulebook instead of starting an investigation", async (t) => {
  const h = await makeHarness(t)
  await h.run("rules")
  assert.match(h.synthetic.at(-1), /=== scoring\.md ===/)
  assert.deepEqual(h.prompts, [])
})