import test from "node:test"
import assert from "node:assert/strict"
import { REVIEWER_IDS, REVIEWER_PERMISSIONS, REVIEWER_ROLES, isReviewer } from "../src/roles.js"

test("reviewer identities are defined once, with everything a reviewer needs", () => {
  assert.equal(new Set(REVIEWER_IDS).size, REVIEWER_IDS.length)
  assert.deepEqual([...REVIEWER_IDS], ["truth-skeptic", "truth-advocate"])
  for (const role of REVIEWER_ROLES) {
    assert.ok(role.description, `${role.id} needs a description`)
    assert.match(role.system, /truth_peer_review/, `${role.id} must know to record its review`)
    assert.match(role.system, /last steps/, `${role.id} must know to record before it runs out of steps`)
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
