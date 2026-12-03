// Grammar of the /case command. Pure: no I/O, so every dispatch rule is unit-tested.
export const CASE_ID = /^case-\d{8}-[a-z0-9]+$/

const VERBS = {
  ledger: { usage: "/case ledger" },
  rules: { usage: "/case rules" },
  open: { usage: "/case open <task description>" },
  verify: { usage: "/case verify <caseID>" },
  act: { usage: "/case act <caseID> <action description>" },
}

export const USAGE = [
  "Usage:",
  "  /case <task description>          open a case and investigate it",
  "  /case open <task description>     the same, for a task that starts with a reserved word",
  "  /case verify <caseID>             re-verify a case with both reviewers",
  "  /case act <caseID> <action>       request consent for an external action",
  "  /case ledger                      list cases, streak and badges",
  "  /case rules                       show the detective rulebook",
].join("\n")

// Returns exactly one of:
//   { kind: "open", question }                       a new case to investigate
//   { kind: "ledger" } | { kind: "rules" }
//   { kind: "verify", caseId } | { kind: "act", caseId, action }
//   { kind: "case-id", caseId }                      a bare case id: nothing is created
//   { kind: "usage", expected? }                     empty input, or a reserved word used wrongly
// A reserved word never opens a case, so a typo cannot start an investigation by accident.
export function parseCommand(text) {
  const trimmed = String(text ?? "").trim()
  if (!trimmed) return { kind: "usage" }
  const [head, ...rest] = trimmed.split(/\s+/)
  const restText = trimmed.slice(head.length).trim()
  if (!(head in VERBS)) {
    return CASE_ID.test(trimmed) ? { kind: "case-id", caseId: trimmed } : { kind: "open", question: trimmed }
  }
  if (head === "open") return restText ? { kind: "open", question: restText } : { kind: "usage", expected: VERBS.open.usage }
  if (head === "ledger" || head === "rules") return restText ? { kind: "usage", expected: VERBS[head].usage } : { kind: head }
  // verify and act take a case id; act then takes everything after it as the action.
  if (!rest.length || !CASE_ID.test(rest[0])) return { kind: "usage", expected: VERBS[head].usage }
  const caseId = rest[0]
  if (head === "verify") return rest.length === 1 ? { kind: "verify", caseId } : { kind: "usage", expected: VERBS.verify.usage }
  const action = restText.slice(caseId.length).trim()
  return action ? { kind: "act", caseId, action } : { kind: "usage", expected: VERBS.act.usage }
}