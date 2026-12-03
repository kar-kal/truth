import test from "node:test"
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { DIRECTIVE } from "../src/constants.js"
import { RULES_DIR } from "../src/rules.js"
import { REVIEWER_ROLES } from "../src/roles.js"
import { makeHarness, openCase } from "./helpers/harness.js"

// Everything a model reads: the session directive, the three /case prompts, the rulebook and the
// reviewer prompts. Each is a "source", and a rule may live in at most one of them.
async function sources(t) {
  const h = await makeHarness(t)
  const caseId = await openCase(h, "why did the build break?")
  const investigate = h.prompts.at(-1)
  await h.run(`verify ${caseId}`)
  const verify = h.prompts.at(-1)
  await h.run(`act ${caseId} push the branch`)
  const act = h.prompts.at(-1)
  const rulebook = await Promise.all(["scoring.md", "playbooks.md"].map((file) => readFile(join(RULES_DIR, file), "utf8")))
  return {
    directive: DIRECTIVE,
    investigate,
    verify,
    act,
    scoring: rulebook[0],
    playbooks: rulebook[1],
    reviewers: REVIEWER_ROLES.map((role) => role.system).join("\n"),
  }
}

const RULES = [
  ["calibration is not peer review", /calibration is not a peer review|calibration, not (peer )?review/i],
  ["only a reviewer records peer review", /Do NOT call truth_peer_review yourself|Only that reviewer subagent can write peer review|only the reviewer subagent can/i],
  ["open a case before asserting", /open a case/i],
]

test("a rule lives in at most one model-facing source", async (t) => {
  const s = await sources(t)
  for (const [name, pattern] of RULES) {
    const homes = Object.entries(s).filter(([, text]) => pattern.test(text)).map(([source]) => source)
    assert.ok(homes.length <= 1, `${name} appears in: ${homes.join(", ")}`)
  }
})

test("no prompt talks about step budgets or about when to record", async (t) => {
  const s = await sources(t)
  for (const [source, text] of Object.entries(s)) {
    assert.doesNotMatch(text, /as soon as you have checked|out of steps|last steps|lose patience|step budget/i, source)
  }
})

test("the prompts are procedures and restate nothing the tool layer enforces", async (t) => {
  const { investigate, verify, act } = await sources(t)
  const steps = [...investigate.matchAll(/^(\d+)\. /gm)].map((m) => Number(m[1]))
  assert.deepEqual(steps, steps.map((_, i) => i + 1), "the steps run 1..n with no inserted letters")
  for (const [name, text] of Object.entries({ investigate, verify, act })) {
    assert.doesNotMatch(text, /rejected by the tool|FOUND requires|Do NOT call|Do not write the verdict/, `${name}: the tool layer enforces these`)
  }
  assert.doesNotMatch(investigate, /open a case/i, "the model is already in a case")
  assert.doesNotMatch(investigate, /branch=/, "a context line that never carried information")
})

test("the other prompts and the rulebook carry no advice without a criterion", async (t) => {
  const { verify, act, scoring, playbooks, reviewers } = await sources(t)
  for (const [name, text] of Object.entries({ verify, act, scoring, playbooks, reviewers })) {
    assert.doesNotMatch(text, /strictly|non-rigid|actively search|Never let style/i, name)
  }
})