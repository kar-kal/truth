// The /case surface's behavioral contract on the new engine: wrong reserved words fail
// closed, unknown and bare ids never create or investigate, the rules print, ordinary
// task words (property names included) open with the question intact, and the ledger
// lists derived statuses while skipping legacy files.
import test from "node:test"
import assert from "node:assert/strict"
import { readdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { makeEngine } from "./helpers/registration-harness.js"

const caseCount = (eng) => { try { return readdirSync(eng.casesDir).filter((n) => n.endsWith(".md")).length } catch { return 0 } }

test("wrong reserved words fail closed: usage, nothing created", async (t) => {
  const eng = await makeEngine(t)
  const wrong = ["", "  ", "ledger extra", "verify", "verify case-2026120-abcde", "verify case-20261204-zzzzz extra", "act case-20261204-zzzzz", "act not-an-id do it", "open", "rereview", "rereview case-2026120-abcde"]
  for (const text of wrong) {
    await eng.runCommand(text)
    assert.ok(eng.synthetic.at(-1).length > 0, '"' + text + '" should answer')
  }
  assert.equal(eng.prompts.length, 0, "a wrong reserved word must not start an investigation")
  assert.equal(caseCount(eng), 0)
})

test("unknown and bare case ids never create or investigate", async (t) => {
  const eng = await makeEngine(t)
  for (const text of ["verify case-20261204-zzzzz", "act case-20261204-zzzzz do something", "rereview case-20261204-zzzzz", "case-20261204-zzzzz"]) {
    await eng.runCommand(text)
    assert.equal(eng.synthetic.at(-1), "Unknown case: case-20261204-zzzzz", text)
  }
  assert.equal(eng.prompts.length, 0)
  assert.equal(caseCount(eng), 0)
})

test("an existing case answers with its content key", async (t) => {
  const eng = await makeEngine(t)
  await eng.runCommand("does the fix hold?")
  const caseId = eng.prompts[0].match(/case-\d{8}-[a-z0-9]+/)[0]
  await eng.runCommand(caseId)
  assert.match(eng.synthetic.at(-1), new RegExp("Case " + caseId + " exists \\(K [0-9a-f]{12}…\\)\\. Use /case verify " + caseId))
})

test("rules prints the rulebook; nothing prompts", async (t) => {
  const eng = await makeEngine(t)
  await eng.runCommand("rules")
  assert.match(eng.synthetic.at(-1), /=== scoring\.md ===/)
  assert.equal(eng.prompts.length, 0)
})

test("property-name task words open a case with the question intact", async (t) => {
  const eng = await makeEngine(t)
  await eng.runCommand("constructor fails on null")
  assert.match(eng.prompts[0], /QUESTION: constructor fails on null/)
})

test("the ledger lists derived statuses and skips legacy files with a note", async (t) => {
  const eng = await makeEngine(t)
  await eng.runCommand("why does it fail?")
  writeFileSync(join(eng.casesDir, "case-20261203-old000.md"), "# a previous-engine case file\n")
  await eng.runCommand("ledger")
  const out = eng.synthetic.at(-1)
  assert.match(out, /TRUTH LEDGER/)
  assert.match(out, /INSUFFICIENT/)
  assert.match(out, /legacy case file/)
})
