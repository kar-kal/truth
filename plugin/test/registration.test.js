import test from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { REVIEWER_IDS } from "../src/roles.js"
import { makeHarness, openCase } from "./helpers/harness.js"

import { CASE_ID } from "../src/grammar.js"
test("reviewers inherit the platform step budget unless one is configured", async (t) => {
  const plain = await makeHarness(t)
  assert.deepEqual(Object.keys(plain.agents).sort(), ["truth-advocate", "truth-skeptic"])
  for (const id of REVIEWER_IDS) {
    assert.equal(plain.agents[id].steps, undefined, `${id} must not carry a hard-coded budget`)
    assert.equal(plain.agents[id].mode, "subagent")
    assert.equal(plain.agents[id].hidden, true)
  }
  const configured = await makeHarness(t, { reviewerSteps: 12 })
  assert.equal(configured.agents["truth-skeptic"].steps, 12)
  assert.equal(configured.agents["truth-advocate"].steps, 12)
})

test("the peer-review guard trusts the same definition that registers the reviewers", async (t) => {
  const h = await makeHarness(t)
  const caseId = await openCase(h)
  const review = { caseId, verdict: "support", note: "checked the case file" }
  for (const agent of ["build", "general", "explore", undefined]) {
    const result = await h.tools.truth_peer_review.execute({ ...review }, { agent })
    assert.match(result.content, /^Peer review rejected: only independent reviewer subagents may record peer review; got (build|general|explore|unknown)\.$/)
  }
  for (const agent of REVIEWER_IDS) {
    const result = await h.tools.truth_peer_review.execute({ ...review }, { agent })
    assert.match(result.content, /^Independent peer review recorded/)
  }
  const { peerReviews } = (await h.deps.load()).cases[caseId]
  assert.deepEqual(peerReviews.map((r) => r.reviewer), [...REVIEWER_IDS])
})

test("the ledger lists as many recent cases as configured", async (t) => {
  const h = await makeHarness(t, { ledgerLimit: 2 })
  for (let i = 0; i < 3; i++) await openCase(h, `question ${i}`)
  await h.run("ledger")
  const ledger = h.synthetic.at(-1)
  assert.match(ledger, /^cases: 3$/m)
  assert.equal([...ledger.matchAll(/^- case-/gm)].length, 2)
})

test("consent tokens are crypto-random and sized by configuration", async (t) => {
  const h = await makeHarness(t)
  const caseId = await openCase(h)
  const tokenOf = async () => {
    await h.run(`act ${caseId} push the branch`)
    return /^CONSENT TOKEN: ([0-9a-f]+)$/m.exec(h.prompts.at(-1))?.[1]
  }
  const first = await tokenOf()
  const second = await tokenOf()
  assert.match(first, /^[0-9a-f]{64}$/)
  assert.notEqual(first, second)
  const small = await makeHarness(t, { approvalBytes: 16 })
  const shortCase = await openCase(small)
  await small.run(`act ${shortCase} push the branch`)
  assert.match(small.prompts.at(-1), /^CONSENT TOKEN: [0-9a-f]{32}$/m)
})

test("the case file path is built in one place and follows casesDir", async (t) => {
  const custom = join(tmpdir(), `truth-cases-${process.pid}-${Date.now()}`)
  t.after(() => rm(custom, { recursive: true, force: true }))
  const h = await makeHarness(t, { casesDir: custom })
  const caseId = await openCase(h)
  assert.equal(h.deps.caseFile(caseId), join(custom, `${caseId}.md`))
  assert.match(await readFile(join(custom, `${caseId}.md`), "utf8"), new RegExp(`^# ${caseId}$`, "m"))
  await h.run(`verify ${caseId}`)
  assert.match(h.prompts.at(-1), new RegExp(`^CASE FILE: ${join(custom, `${caseId}.md`)}$`, "m"))
})
test("a generated id matches the grammar's case-id pattern", async (t) => {
  const h = await makeHarness(t)
  const id = h.deps.newId({ cases: {} })
  assert.match(id, CASE_ID)
})
