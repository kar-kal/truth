// Grammar of the /case command. Pure: no I/O, so every dispatch rule is unit-tested.

export const CASE_ID = /^case-\d{8}-[a-z0-9]+$/

// The reserved words, with what each takes and what it is for. This table is the only place a
// reserved word is spelled out: the parser, the usage text and the command description all read it.
const VERBS = Object.freeze({
  ledger: { args: [], help: "list cases, streak and badges" },
  rules: { args: [], help: "show the detective rulebook" },
  verify: { args: ["<caseID>"], help: "re-verify a case with both reviewers" },
  rereview: { args: ["<caseID>"], help: "human: waive unverified entries, reset the review budget, re-anchor the chain" },
  act: { args: ["<caseID>", "<action description>"], help: "request consent for an external action" },
  open: { args: ["<reserved word>", "…"], help: "the same, for a task that starts with a reserved word" },
})
const FREE_TEXT = "/case <task description>"
const formOf = (verb) => ["/case", verb, ...VERBS[verb].args].join(" ")
const isVerb = (word) => typeof word === "string" && Object.hasOwn(VERBS, word)

export const USAGE = [
  "Usage:",
  `  ${FREE_TEXT.padEnd(44)} open a case and investigate it`,
  ...Object.keys(VERBS).map((verb) => `  ${formOf(verb).padEnd(44)} ${VERBS[verb].help}`),
].join("\n")

export const SUMMARY = `Open a truth case or inspect the ledger: ${[FREE_TEXT, ...Object.keys(VERBS).map(formOf)].join(", ")}`

// Returns exactly one of:
//   { kind: "open", question }                       a new case to investigate
//   { kind: "ledger" } | { kind: "rules" }
//   { kind: "verify", caseId } | { kind: "act", caseId, action }
//   { kind: "case-id", caseId }                      a bare case id: nothing is created
//   { kind: "usage", expected? }                     empty input, or a reserved word used wrongly
// A reserved word used wrongly never opens a case. A misspelled one ("verfy …") is free text and
// does open one: the grammar does not guess at what was meant.
export function parseCommand(text) {
  const trimmed = String(text ?? "").trim()
  if (!trimmed) return { kind: "usage" }
  const [head, ...rest] = trimmed.split(/\s+/)
  const restText = trimmed.slice(head.length).trim()
  // Own properties only: "constructor" and "toString" are task words, not verbs.
  if (!isVerb(head)) {
    return CASE_ID.test(trimmed) ? { kind: "case-id", caseId: trimmed } : { kind: "open", question: trimmed }
  }
  if (head === "open") {
    // "open" is an escape hatch only in front of another reserved word; otherwise it is an ordinary
    // task word and stays in the question ("open the lock file" is about a lock file).
    if (!rest.length) return { kind: "usage", expected: formOf("open") }
    return isVerb(rest[0]) ? { kind: "open", question: restText } : { kind: "open", question: trimmed }
  }
  if (head === "ledger" || head === "rules") return restText ? { kind: "usage", expected: formOf(head) } : { kind: head }
  // verify and act take a case id; act then takes everything after it as the action.
  if (!rest.length || !CASE_ID.test(rest[0])) return { kind: "usage", expected: formOf(head) }
  const caseId = rest[0]
  if (head === "verify") return rest.length === 1 ? { kind: "verify", caseId } : { kind: "usage", expected: formOf(head) }
  if (head === "rereview") return rest.length === 1 ? { kind: "rereview", caseId } : { kind: "usage", expected: formOf(head) }
  const action = restText.slice(caseId.length).trim()
  return action ? { kind: "act", caseId, action } : { kind: "usage", expected: formOf(head) }
}