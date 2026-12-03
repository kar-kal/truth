import test from "node:test"
import assert from "node:assert/strict"
import { CASE_ID, USAGE, parseCommand } from "../src/grammar.js"

const id = "case-20261204-abcde"

test("free text opens a case; empty input asks for usage", () => {
  assert.deepEqual(parseCommand("  why did the build break?  "), { kind: "open", question: "why did the build break?" })
  assert.deepEqual(parseCommand(""), { kind: "usage" })
  assert.deepEqual(parseCommand("   "), { kind: "usage" })
  assert.deepEqual(parseCommand(undefined), { kind: "usage" })
})

test("the informational verbs match only on their own", () => {
  assert.deepEqual(parseCommand("ledger"), { kind: "ledger" })
  assert.deepEqual(parseCommand("rules"), { kind: "rules" })
  assert.deepEqual(parseCommand("ledger please"), { kind: "usage", expected: "/case ledger" })
})

test("verify takes exactly one well-formed case id", () => {
  assert.deepEqual(parseCommand(`verify ${id}`), { kind: "verify", caseId: id })
  assert.deepEqual(parseCommand("verify"), { kind: "usage", expected: "/case verify <caseID>" })
  assert.deepEqual(parseCommand("verify case-2026120-abcde"), { kind: "usage", expected: "/case verify <caseID>" })
  assert.deepEqual(parseCommand(`verify ${id} extra`), { kind: "usage", expected: "/case verify <caseID>" })
})

test("act takes a case id and everything after it as the action", () => {
  assert.deepEqual(parseCommand(`act ${id} push the branch`), { kind: "act", caseId: id, action: "push the branch" })
  assert.deepEqual(parseCommand(`act ${id}  run   the tests `), { kind: "act", caseId: id, action: "run   the tests" })
  assert.deepEqual(parseCommand(`act ${id}`), { kind: "usage", expected: "/case act <caseID> <action description>" })
  assert.deepEqual(parseCommand("act not-an-id do something"), { kind: "usage", expected: "/case act <caseID> <action description>" })
})

test("a reserved word is an escape hatch, not a trap", () => {
  assert.deepEqual(parseCommand("open verify the login flow"), { kind: "open", question: "verify the login flow" })
  assert.deepEqual(parseCommand("open act 的设计是否合理"), { kind: "open", question: "act 的设计是否合理" })
  assert.deepEqual(parseCommand("open"), { kind: "usage", expected: "/case open <task description>" })
})

test("a bare case id never opens a case", () => {
  assert.deepEqual(parseCommand(id), { kind: "case-id", caseId: id })
  assert.equal(CASE_ID.test("case-20261204-ABCDE"), false)
  assert.equal(CASE_ID.test("case-20261204-abcde.md"), false)
})

test("usage lists every form", () => {
  for (const form of ["/case <task description>", "/case open", "/case verify <caseID>", "/case act <caseID> <action>", "/case ledger", "/case rules"]) {
    assert.ok(USAGE.includes(form), `usage should mention ${form}`)
  }
})