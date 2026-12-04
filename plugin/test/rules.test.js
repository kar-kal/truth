import test from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DIRECTIVE } from "../src/core/constants.js"
import { RULE_FILES, readRules } from "../src/adapters/rules.js"

test("the rulebook is readable and carries its policy sections", async () => {
  const text = await readRules()
  for (const file of RULE_FILES) assert.ok(text.includes(`=== ${file} ===`), `the rules should embed ${file}`)
  for (const heading of ["## Evidence tiers", "## Truth types", "## Scientific method", "## What each verdict status means", "## External actions", "## Confidence", "## External and runtime evidence"]) {
    assert.ok(text.includes(heading), `scoring.md should contain "${heading}"`)
  }
  assert.ok(text.includes("## 1. Pre-commit review") && text.includes("## 10. Release chronicle"), "the ten playbooks should be there")
})

test("without the rulebook the directive is delivered and the fault is named, with no substitute text", async (t) => {
  const empty = await mkdtemp(join(tmpdir(), "truth-norules-"))
  t.after(() => rm(empty, { recursive: true, force: true }))
  const text = await readRules(empty)
  assert.match(text, /^TRUTH RULES \(fallback\)/)
  assert.ok(text.includes(DIRECTIVE))
  assert.match(text, /Rule files unavailable: /)
  assert.doesNotMatch(text, /PLAYBOOKS|cross-cutting/, "no stale index of sections that no longer exist")
})

test("the session directive holds the evidence rules and no procedure, policy or style", () => {
  assert.match(DIRECTIVE, /Before asserting any fact about this project/)
  assert.match(DIRECTIVE, /When the truth is outside the repository/)
  assert.match(DIRECTIVE, /For facts about the engine itself/)
  assert.match(DIRECTIVE, /Never invent evidence, a ref, a URL, a commit or a quote/)
  assert.equal(DIRECTIVE.split("\n").length, 5)
  assert.doesNotMatch(DIRECTIVE, /truth_classify|peer review|detective|non-rigid|INSUFFICIENT,? status/)
})