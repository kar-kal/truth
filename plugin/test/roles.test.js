import test from "node:test"
import assert from "node:assert/strict"
import { REVIEWER_IDS, REVIEWER_PERMISSIONS, REVIEWER_ROLES, isReviewer } from "../src/core/roles.js"

test("reviewer identities are defined once, and each prompt says what the reviewer is for, hands back and must not touch", () => {
  assert.equal(new Set(REVIEWER_IDS).size, REVIEWER_IDS.length)
  assert.deepEqual([...REVIEWER_IDS], ["truth-skeptic", "truth-advocate"])
  for (const role of REVIEWER_ROLES) {
    assert.ok(role.description, `${role.id} needs a description`)
    assert.match(role.system, /Read the case file yourself/, `${role.id} must read the case file itself`)
    assert.match(role.system, /Record one truth_peer_review/, `${role.id} must know what to hand back`)
    assert.match(role.system, /Do not modify the case or any file/, `${role.id} must know what it must not touch`)
  }
})

test("reviewer prompts carry no step budget and no advice about when to record", () => {
  // "Record early" has no criterion for "early"; the ledger entry is what the verdict gate reads.
  for (const role of REVIEWER_ROLES) {
    assert.doesNotMatch(role.system, /step|budget|as soon as|early|promptly/i, role.id)
  }
})

test("isReviewer accepts exactly the defined reviewers", () => {
  for (const id of REVIEWER_IDS) assert.equal(isReviewer(id), true)
  for (const other of ["build", "general", "explore", "truth", "truth-skeptic ", undefined, null, "", 42]) {
    assert.equal(isReviewer(other), false, String(other))
  }
})

test("reviewers are denied file edits, shell and subagents", () => {
  assert.deepEqual(REVIEWER_PERMISSIONS.map((rule) => rule.action), ["edit", "shell", "subagent"])
  assert.ok(REVIEWER_PERMISSIONS.every((rule) => rule.effect === "deny" && rule.resource === "*"))
})