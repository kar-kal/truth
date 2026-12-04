import { LEDGER_COMMANDS } from "./commands.js"

// The engine's vocabulary. Every value is spelled here and nowhere else.
export const PLUGIN_ID = "truth"
export const NS = "truth:v2"
export const storageKey = (scope) => NS + ":" + scope

export const DIRECTIVE = [
  "You are operating in the TRUTH engine.",
  "Open a case only for a claim you will act on, publish, or use to correct an existing case. For exploratory questions, answer directly and label the evidence provisional; do not open a case merely to assert a fact.",
  "When a case is open, never answer a consequential claim from memory: record evidence and let the ledger derive the status.",
  "When the truth is outside the repository, look it up in an authoritative source and cite it; an uncited memory is not evidence.",
  "For facts about the engine itself, runtime evidence (API registries, logs, actual tool calls) outranks documents.",
  "Never invent evidence, a ref, a URL, a commit or a quote. When the evidence is insufficient, say INSUFFICIENT EVIDENCE and state exactly what is missing.",
].join("\n")

export const STATUSES = Object.freeze(["INSUFFICIENT", "CONTESTED", "PROBABLE", "FOUND"])
export const STATUS_RANK = Object.freeze({ INSUFFICIENT: 0, CONTESTED: 1, PROBABLE: 2, FOUND: 3 })
export const VERDICT_STATUS = Object.freeze({ FOUND: "FOUND", PROBABLE: "PROBABLE", INSUFFICIENT: "INSUFFICIENT", CONTESTED: "CONTESTED" })

export const TRUTH_TYPES = Object.freeze(["factual", "causal", "normative", "predictive", "generative", "operational"])
export const PREDICTION_OUTCOMES = Object.freeze(["confirmed", "refuted", "revised"])
export const REVIEW_VERDICTS = Object.freeze(["support", "challenge", "neutral"])
export const REVIEW_VERDICT = Object.freeze({ SUPPORT: "support", CHALLENGE: "challenge", NEUTRAL: "neutral" })
export const CONSENT_DECISIONS = Object.freeze(["approve", "reject", "edit"])
export const CONSENT_DECISION = Object.freeze({ APPROVE: "approve", REJECT: "reject", EDIT: "edit" })
export const CALIBRATION_DECISIONS = Object.freeze(["accept", "override"])
export const CALIBRATION_DECISION = Object.freeze({ ACCEPT: "accept", OVERRIDE: "override" })
export const FALSIFY_OUTCOMES = Object.freeze(["survives", "withstood"])
export const REPLICATION_OUTCOMES = Object.freeze(["confirmed", "refuted"])
export const EVIDENCE_TIERS = Object.freeze(["L1", "L2", "L3", "L4"])
export const STRONG_EVIDENCE_TIERS = Object.freeze(["L1", "L2"])
export const STRONG_EVIDENCE_TYPES = Object.freeze(["factual", "causal", "predictive", "operational"])

// Internal ledger commands are derived from the one command table.
export const COMMAND_NAMES = LEDGER_COMMANDS

export const ENTRY_PREFIX = Object.freeze({
  classification: "L",
  hypothesis: "H",
  evidence: "E",
  falsify: "X",
  replication: "P",
  verdict: "V",
  review: "R",
  calibration: "T",
  consent: "N",
  command: "C",
})

export const REVIEW_BUDGET = 2
