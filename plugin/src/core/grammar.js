// The /case command grammar. Pure and closed: a reserved word used wrongly never
// opens a case; `open` is the escape hatch only in front of another reserved word.
import { COMMANDS } from "./commands.js"

const CASE_ID = /^case-\d{8}-[a-z0-9]+$/

const formOf = (verb) => ["/case", verb, ...COMMANDS[verb].args].join(" ").trim()

export const USAGE = [
  "USAGE",
  "  " + "/case <task description>".padEnd(44) + " open a case and investigate it",
  ...Object.keys(COMMANDS).map((verb) => "  " + formOf(verb).padEnd(44) + " " + COMMANDS[verb].help),
].join("\n")

export const SUMMARY = "Open a truth case: answer at the shallowest honest status; full review only after you confirm."

const isVerb = (word) => Object.hasOwn(COMMANDS, word)
const idForm = (verb) => formOf(verb)

// One of: open(question) · ledger(query?) · rules · show · act · rereview ·
// reanchor · waive · budget · overrule · rollback · case-id · usage(expected?)
export function parseCommand(text) {
  let trimmed = String(text ?? "").trim()
  // The platform usually passes the arguments after /case; accept the full form too.
  if (/^\/case(?:\s|$)/.test(trimmed)) trimmed = trimmed.slice(5).trim()
  if (!trimmed) return { kind: "usage" }
  const [head, ...rest] = trimmed.split(/\s+/)
  const restText = trimmed.slice(head.length).trim()
  if (head === "verify") {
    return { kind: "usage", expected: "/case verify was retired: open the case and confirm full review in the conversation" }
  }
  if (!isVerb(head)) {
    return CASE_ID.test(trimmed) ? { kind: "case-id", caseId: trimmed } : { kind: "open", question: trimmed }
  }
  if (head === "open") {
    if (!rest.length) return { kind: "usage", expected: idForm("open") }
    return isVerb(rest[0]) ? { kind: "open", question: restText } : { kind: "open", question: trimmed }
  }
  if (head === "rules") return restText ? { kind: "usage", expected: idForm("rules") } : { kind: "rules" }
  if (head === "ledger") return { kind: "ledger", query: restText || null }
  if (head === "budget") {
    if (rest[0] !== "reset" || !rest[1] || !CASE_ID.test(rest[1]) || rest.length > 2) return { kind: "usage", expected: idForm("budget") }
    return { kind: "budget", caseId: rest[1] }
  }
  if (!rest.length || !CASE_ID.test(rest[0])) return { kind: "usage", expected: idForm(head) }
  const caseId = rest[0]
  const tail = restText.slice(caseId.length).trim()
  if (head === "waive") {
    const ids = tail.split(/\s+/).filter(Boolean)
    return ids.length ? { kind: "waive", caseId, ids } : { kind: "usage", expected: idForm(head) }
  }
  if (head === "overrule") {
    const [reviewId, ...reasonParts] = tail.split(/\s+/)
    const reason = reasonParts.join(" ").trim()
    return reviewId && reason ? { kind: "overrule", caseId, reviewId, reason } : { kind: "usage", expected: idForm(head) }
  }
  if (head === "rollback") {
    return tail && !tail.includes(" ") ? { kind: "rollback", caseId, verdictId: tail } : { kind: "usage", expected: idForm(head) }
  }
  if (head === "act") {
    return tail ? { kind: "act", caseId, action: tail } : { kind: "usage", expected: idForm(head) }
  }
  // show / verify / rereview / reanchor take exactly one id
  return tail ? { kind: "usage", expected: idForm(head) } : { kind: head, caseId }
}
