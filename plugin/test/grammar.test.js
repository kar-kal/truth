import test from "node:test"
import assert from "node:assert/strict"
import { CASE_ID, SUMMARY, USAGE, parseCommand } from "../src/core/grammar.js"

const id = "case-20261204-abcde"

test("free text opens a case; empty input asks for usage", () => {
  assert.deepEqual(parseCommand("  why did the build break?  "), { kind: "open", question: "why did the build break?" })
  assert.deepEqual(parseCommand(""), { kind: "usage" })
  assert.deepEqual(parseCommand("   "), { kind: "usage" })
  assert.deepEqual(parseCommand(undefined), { kind: "usage" })
})

test("only the spelled-out reserved words are reserved", () => {
  // Names that exist on Object.prototype are ordinary task words, and never dispatch as a verb.
  const tasks = ["constructor fails on null", "toString returns [object Object]", "hasOwnProperty is not a function", "valueOf NaN", `toString ${id} push the branch`]
  for (const text of tasks) assert.deepEqual(parseCommand(text), { kind: "open", question: text }, text)
  // A misspelled reserved word is free text too, so it does open a case.
  assert.deepEqual(parseCommand("verfy case-20261204-abcde"), { kind: "open", question: "verfy case-20261204-abcde" })
  assert.deepEqual(parseCommand("ledgr"), { kind: "open", question: "ledgr" })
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

test("rereview takes exactly one well-formed case id", () => {
  assert.deepEqual(parseCommand(`rereview ${id}`), { kind: "rereview", caseId: id })
  assert.deepEqual(parseCommand("rereview"), { kind: "usage", expected: "/case rereview <caseID>" })
  assert.deepEqual(parseCommand(`rereview ${id} extra`), { kind: "usage", expected: "/case rereview <caseID>" })
})

test("act takes a case id and everything after it as the action", () => {
  assert.deepEqual(parseCommand(`act ${id} push the branch`), { kind: "act", caseId: id, action: "push the branch" })
  assert.deepEqual(parseCommand(`act ${id}  run   the tests `), { kind: "act", caseId: id, action: "run   the tests" })
  assert.deepEqual(parseCommand(`act ${id}`), { kind: "usage", expected: "/case act <caseID> <action description>" })
  assert.deepEqual(parseCommand("act not-an-id do something"), { kind: "usage", expected: "/case act <caseID> <action description>" })
})

test('"open" is an escape hatch only in front of another reserved word', () => {
  assert.deepEqual(parseCommand("open verify the login flow"), { kind: "open", question: "verify the login flow" })
  assert.deepEqual(parseCommand("open act 的设计是否合理"), { kind: "open", question: "act 的设计是否合理" })
  assert.deepEqual(parseCommand("open open sesame"), { kind: "open", question: "open sesame" })
  // Everywhere else it is an ordinary task word and stays in the question.
  assert.deepEqual(parseCommand("open the lock file"), { kind: "open", question: "open the lock file" })
  assert.deepEqual(parseCommand("open"), { kind: "usage", expected: "/case open <reserved word> …" })
})

test("a bare case id never opens a case", () => {
  assert.deepEqual(parseCommand(id), { kind: "case-id", caseId: id })
  assert.equal(CASE_ID.test("case-20261204-ABCDE"), false)
  assert.equal(CASE_ID.test("case-20261204-abcde.md"), false)
})

test("usage and the command summary come from the same table as the parser", () => {
  for (const form of ["/case <task description>", "/case ledger", "/case rules", "/case verify <caseID>", "/case rereview <caseID>", "/case act <caseID> <action description>", "/case open <reserved word> …"]) {
    assert.ok(USAGE.includes(form), `usage should mention ${form}`)
    assert.ok(SUMMARY.includes(form), `the command description should mention ${form}`)
  }
  assert.equal(USAGE.split("\n").length, 8, "one header plus one line per form")
})