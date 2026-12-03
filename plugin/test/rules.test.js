import test from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DIRECTIVE, PLAYBOOKS } from "../src/constants.js"
import { RULE_FILES, readRules } from "../src/rules.js"

test("the rulebook is readable and carries every cross-cutting section", async () => {
  const text = await readRules()
  for (const file of RULE_FILES) assert.ok(text.includes(`=== ${file} ===`), `the rules should embed ${file}`)
  for (const heading of ["Scientific method requirements", "Scientific classification", "External verification", "Meta investigation"]) {
    assert.ok(text.includes(heading), `scoring.md should contain "${heading}"`)
  }
  for (const heading of ["Cross-cutting: Scientific method", "Cross-cutting: External corroboration", "Cross-cutting: Meta investigation"]) {
    assert.ok(text.includes(heading), `playbooks.md should contain "${heading}"`)
  }
})

test("without the rulebook the directive and the playbook index are still delivered", async (t) => {
  const empty = await mkdtemp(join(tmpdir(), "truth-norules-"))
  t.after(() => rm(empty, { recursive: true, force: true }))
  const text = await readRules(empty)
  assert.match(text, /^TRUTH RULES \(fallback\)/)
  assert.ok(text.includes(DIRECTIVE))
  assert.ok(text.includes(PLAYBOOKS))
  assert.match(text, /Rule files unavailable: /)
})

test("the directive states the three cross-cutting rules", () => {
  assert.match(DIRECTIVE, /Before asserting any fact about this project/)
  assert.match(DIRECTIVE, /When the truth is outside the repo/)
  assert.match(DIRECTIVE, /meta questions about the engine itself/)
})