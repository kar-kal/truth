import test from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DIRECTIVE } from "../src/core/constants.js"
import { SUMMARY, USAGE } from "../src/core/grammar.js"
import { RULES_DIR, RULE_FILES, readRules } from "../src/adapters/rules.js"
import { REVIEWER_ROLES } from "../src/core/roles.js"
import { makeEngine } from "./helpers/registration-harness.js"

// Everything a model reads. Each entry is one "source"; a rule may live in at most one of them.
async function sources(t) {
  const eng = await makeEngine(t)
  await eng.runCommand("why did the build break?")
  const investigate = eng.prompts.at(-1)
  const caseId = investigate.match(/case-\d{8}-[a-z0-9]+/)[0]
  await eng.runCommand(`verify ${caseId}`)
  const verify = eng.prompts.at(-1)
  await eng.runCommand(`act ${caseId} push the branch`)
  const act = eng.prompts.at(-1)
  const [scoring, playbooks] = await Promise.all(RULE_FILES.map((file) => readFile(join(RULES_DIR, file), "utf8")))
  const missing = await mkdtemp(join(tmpdir(), "truth-norules-"))
  t.after(() => rm(missing, { recursive: true, force: true }))
  return {
    directive: DIRECTIVE,
    casePrompts: [investigate, verify, act].join("\n"),
    reviewers: REVIEWER_ROLES.map((role) => role.system).join("\n"),
    toolDescriptions: eng.tools.map((tool) => `${tool.name}: ${tool.description}`).join("\n"),
    usage: [SUMMARY, USAGE].join("\n"),
    scoring,
    playbooks,
    fallback: (await readRules(missing)).replace(DIRECTIVE, ""),
  }
}

// --- near-duplicate sentences across sources ------------------------------------------------
const STOP = new Set("the a an and or of to in on for with is are be by as it its this that from into not no any when where which what how than then so if at".split(" "))
const sentencesOf = (text) => text.split(/\n|(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean)
const tokensOf = (sentence) => new Set((sentence.toLowerCase().match(/[a-z0-9_][a-z0-9_./-]{2,}/g) ?? []).filter((word) => !STOP.has(word)))

// Two sentences from two different sources that share half or more of their content words say the
// same thing. One of the two is a copy, and copies drift.
export function nearDuplicates(sourceTexts, { minTokens = 6, threshold = 0.5 } = {}) {
  const found = []
  const names = Object.keys(sourceTexts)
  for (let i = 0; i < names.length; i++) {
    for (let j = i + 1; j < names.length; j++) {
      const left = sentencesOf(sourceTexts[names[i]]).map((s) => [s, tokensOf(s)]).filter(([, t]) => t.size >= minTokens)
      const right = sentencesOf(sourceTexts[names[j]]).map((s) => [s, tokensOf(s)]).filter(([, t]) => t.size >= minTokens)
      for (const [a, ta] of left) {
        for (const [b, tb] of right) {
          let shared = 0
          for (const word of ta) if (tb.has(word)) shared++
          const score = shared / (ta.size + tb.size - shared)
          if (score >= threshold) found.push({ sources: [names[i], names[j]], score: Number(score.toFixed(2)), a, b })
        }
      }
    }
  }
  return found
}

// Rules whose wording is fixed well enough to find by pattern, wherever they are put back.
const RULES = [
  ["calibration is not peer review", /calibration is not a (peer )?review|calibration,? never (peer )?review|calibration, not (peer )?review/i],
  ["only a reviewer records peer review", /only (the |that )?reviewer subagent|never call it yourself|Do NOT call truth_peer_review/i],
  // The usage text describes the /case command itself, so it necessarily says "open a case".
  ["open a case before asserting", /open (a |an )?(new )?case|start (a |an )?(new )?(case|investigation)|create (a |an )?(new )?case/i, ["usage"]],
  // "What FOUND needs" may be split over sentences, so look for three of its four needs near the word.
  ["what FOUND needs", (text) => [...text.matchAll(/\bFOUND\b/g)].some((m) => ["evidence", "prediction", "replication", "peer review"].filter((need) => text.slice(m.index, m.index + 240).toLowerCase().includes(need)).length >= 3)],
  ["authoritative sources", /authoritative (external )?sources/i],
  ["runtime evidence outranks documents", /outranks documents/i],
  ["state exactly what is missing", /exactly what is missing/i],
  ["never invent", /never invent/i],
  ["approval before an external action", /before (explicit )?(human )?approval|before the human says Yes/i],
]

test("a rule lives in at most one model-facing source", async (t) => {
  const s = await sources(t)
  for (const [name, pattern, skip = []] of RULES) {
    const homes = Object.entries(s).filter(([source, text]) => !skip.includes(source) && (typeof pattern === "function" ? pattern(text) : pattern.test(text))).map(([source]) => source)
    assert.ok(homes.length <= 1, `${name} appears in: ${homes.join(", ")}`)
  }
})

test("no sentence says the same thing in two model-facing sources", async (t) => {
  const duplicates = nearDuplicates(await sources(t))
  assert.deepEqual(duplicates, [], "the same rule restated in two places drifts; keep one")
})

test("no prompt talks about step budgets or about when to record", async (t) => {
  const { casePrompts, reviewers } = await sources(t)
  for (const [name, text] of Object.entries({ casePrompts, reviewers })) {
    assert.doesNotMatch(text, /as soon as|out of steps|steps? (run|runs) out|last steps|lose patience|step budget|\bearly\b|promptly/i, name)
  }
})

test("the /case prompts are procedures and restate nothing the tool layer enforces", async (t) => {
  const { casePrompts } = await sources(t)
  assert.doesNotMatch(casePrompts, /^\d+[a-z]\. /m, "no step with a letter glued on")
  const steps = [...casePrompts.matchAll(/^(\d+)\. /gm)].map((m) => Number(m[1]))
  assert.deepEqual(steps.slice(0, 10), steps.slice(0, 10).map((_, i) => i + 1), "the investigation steps run 1..10")
  assert.doesNotMatch(casePrompts, /rejected by the tool|FOUND requires|Do NOT call|do not write the verdict|only the reviewer subagent|never call it yourself|rejected when/i, "the tool layer enforces these")
  assert.doesNotMatch(casePrompts, /open (a |an )?(new )?case|start (a |an )?(new )?(case|investigation)|create (a |an )?(new )?case/i, "the model is already in a case")
  assert.doesNotMatch(casePrompts, /branch=/, "a context line that never carried information")
})