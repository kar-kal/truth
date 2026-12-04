// The /case command grammar. Pure and closed: a reserved word used wrongly never
// opens a case; `open` is the escape hatch only in front of another reserved word.
import { COMMAND_NAMES } from "./constants.js"

const CASE_ID = /^case-\d{8}-[a-z0-9]+$/

const VERBS = Object.freeze({
  ledger: { args: ["[query]"], help: "list cases, optionally filtered by question or claim" },
  rules: { args: [], help: "show the rulebook" },
  show: { args: ["<caseID>"], help: "render a case: status, missing, chain, content key" },
  verify: { args: ["<caseID>"], help: "have both reviewers re-review a case" },
  act: { args: ["<caseID>", "<action>"], help: "request consent for an external action" },
  rereview: { args: ["<caseID>"], help: "waive unverified entries, reset the budget, re-anchor" },
  reanchor: { args: ["<caseID>"], help: "re-anchor the chain after a human-verified edit" },
  waive: { args: ["<caseID>", "<entryID>..."], help: "waive unverified or legacy entries" },
  budget: { args: ["reset", "<caseID>"], help: "reset the review budget for the current content key" },
  overrule: { args: ["<caseID>", "<reviewID>", "<reason>"], help: "human ruling on one review; recorded, never deleted" },
  rollback: { args: ["<caseID>", "<verdictID>"], help: "make a prior verdict current again" },
  open: { args: ["<reserved word>", "…"], help: "escape hatch for a task that starts with a reserved word" },
})

const formOf = (verb) => "/case " + verb + " " + VERBS[verb].args.join(" ")

export const USAGE = [
  "USAGE",
  "  " + "/case <task description>".padEnd(44) + " open a case and investigate it",
  ...Object.keys(VERBS).map((verb) => "  " + formOf(verb).padEnd(44) + " " + VERBS[verb].help),
].join("\n")

export const SUMMARY = "Open a truth case or inspect the ledger: " + ["/case <task description>", ...Object.keys(VERBS).map(formOf)].join(", ")

const isVerb = (word) => Object.hasOwn(VERBS, word)
const idForm = (verb) => formOf(verb)

// One of: open(question) · ledger(query?) · rules · show · verify · act · rereview ·
// reanchor · waive · budget · overrule · rollback · case-id · usage(expected?)
export function parseCommand(text) {
  let trimmed = String(text ?? "").trim()
  // The platform usually passes the arguments after /case; accept the full form too.
  if (/^\/case(?:\s|$)/.test(trimmed)) trimmed = trimmed.slice(5).trim()
  if (!trimmed) return { kind: "usage" }
  const [head, ...rest] = trimmed.split(/\s+/)
  const restText = trimmed.slice(head.length).trim()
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
