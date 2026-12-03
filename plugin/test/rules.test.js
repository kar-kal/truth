import test from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DIRECTIVE, PLAYBOOKS } from "../src/constants.js"
import { RULE_FILES, readRules } from "../src/rules.js"

test("the rulebook is readable and carries its policy sections", async () => {
  const text = await readRules()
  for (const file of RULE_FILES) assert.ok(text.includes(`=== ${file} ===`), `the rules should embed ${file}`)
  for (const heading of ["## Evidence tiers", "## What each verdict status means", "## Confidence", "## External and runtime evidence"]) {
    assert.ok(text.includes(heading), `scoring.md should contain "${heading}"`)
  }
  assert.ok(text.includes("## 1. Pre-commit review") && text.includes("## 10. Release chronicle"), "the ten playbooks should be there")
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

test("the session directive holds the three evidence rules and nothing else", () => {
  assert.match(DIRECTIVE, /Before asserting any fact about this project/)
  assert.match(DIRECTIVE, /When the truth is outside the repository/)
  assert.match(DIRECTIVE, /For facts about the engine itself/)
  assert.match(DIRECTIVE, /Never invent evidence/)
  assert.equal(DIRECTIVE.split("\n").length, 5)
  // Procedure, policy and style live elsewhere; the directive is injected into every session.
  assert.doesNotMatch(DIRECTIVE, /truth_classify|peer review|detective|non-rigid|INSUFFICIENT,? status/)
})