// The one command vocabulary. Grammar, the ledger schema and the help text all derive
// from this table; a command name is never spelled twice.
export const COMMANDS = Object.freeze({
  ledger: {
    args: ["[query]"],
    help: "list cases, optionally filtered by question or claim",
    kind: "read",
  },
  rules: {
    args: [],
    help: "show the rulebook",
    kind: "read",
  },
  show: {
    args: ["<caseID>"],
    help: "render a case: status, missing, chain, content key",
    kind: "read",
  },
  verify: {
    args: ["<caseID>"],
    help: "have both reviewers re-review a case",
    kind: "read",
  },
  act: {
    args: ["<caseID>", "<action>"],
    help: "request consent for an external action",
    kind: "command",
  },
  rereview: {
    args: ["<caseID>"],
    help: "waive unverified entries, reset the budget, re-anchor",
    kind: "command",
  },
  reanchor: {
    args: ["<caseID>"],
    help: "re-anchor the chain after a human-verified edit",
    kind: "command",
  },
  waive: {
    args: ["<caseID>", "<entryID>..."],
    help: "waive unverified or legacy entries",
    kind: "command",
  },
  budget: {
    args: ["reset", "<caseID>"],
    help: "reset the review budget for the current content key",
    kind: "command",
  },
  overrule: {
    args: ["<caseID>", "<reviewID>", "<reason>"],
    help: "human ruling on one review; recorded, never deleted",
    kind: "command",
  },
  rollback: {
    args: ["<caseID>", "<verdictID>"],
    help: "make a prior verdict current again",
    kind: "command",
  },
  open: {
    args: ["<reserved word>", "…"],
    help: "escape hatch for a task that starts with a reserved word",
    kind: "open",
  },
})

// Entries the ledger may carry as command entries (the subset of commands that write).
export const LEDGER_COMMANDS = Object.freeze(
  Object.keys(COMMANDS).filter((name) => COMMANDS[name].kind === "command"),
)
