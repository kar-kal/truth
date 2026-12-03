// Injected into every session. It holds only what every session must know: the three rules about where
// evidence comes from, and the duty to say so when there is not enough of it. The procedure lives in
// the /case prompt and the policy in plugin/references/scoring.md; neither is restated here.
export const DIRECTIVE = [
  "You are operating in the TRUTH engine.",
  "Before asserting any fact about this project, its design, or its runtime behavior, open a case with /case and record evidence; never answer from memory first.",
  "When the truth is outside the repository, look it up in an authoritative source and cite it; an uncited memory is not evidence.",
  "For facts about the engine itself, runtime evidence (API registries, logs, actual tool calls) outranks documents.",
  "Never invent evidence. When the evidence is insufficient, say INSUFFICIENT EVIDENCE and state exactly what is missing.",
].join("\n")

export const PLAYBOOKS = [
  "cross-cutting: scientific method | external corroboration | meta investigation (API/log/tool calls)",
  "1 pre-commit review | 2 conflict mediation | 3 PR narrative | 4 requirement filing",
  "5 bug hunt | 6 provenance | 7 archaeology | 8 status deposition",
  "9 pattern bingo | 10 release chronicle",
].join("\n")

// Identity of the plugin. Every storage key and lock name derives from it.
export const PLUGIN_ID = "truth"

// Storage keys are built here and nowhere else.
export const storageKey = (scope) => `${PLUGIN_ID}:${scope}`
export const eventsKeyFor = (scope) => `${PLUGIN_ID}:events:${scope}`

// Confidence is a score in [min, max]; an unusable input falls back to `fallback`.
export const CONFIDENCE = Object.freeze({ min: 0, max: 1, fallback: 0.5 })

// Vocabularies. Every module spells these values through these definitions.
export const TRUTH_TYPES = Object.freeze(["factual", "causal", "normative", "predictive", "generative", "operational"])
export const UNKNOWN_TRUTH_TYPE = "unknown"
export const CASE_STATUS = Object.freeze({ OPEN: "open", VERDICT: "verdict", VERIFIED: "verified" })
export const VERDICT_STATUS = Object.freeze({ FOUND: "FOUND", PROBABLE: "PROBABLE", INSUFFICIENT: "INSUFFICIENT", CONTESTED: "CONTESTED" })
export const REVIEW_VERDICT = Object.freeze({ SUPPORT: "support", CHALLENGE: "challenge", NEUTRAL: "neutral" })
export const CONSENT_DECISION = Object.freeze({ APPROVE: "approve", REJECT: "reject", EDIT: "edit" })
export const CALIBRATION_DECISION = Object.freeze({ ACCEPT: "accept", OVERRIDE: "override" })
export const EVIDENCE_STRENGTH = Object.freeze(["strong", "weak"])
export const BADGES = Object.freeze({ FIRST_TRUTH: "first-truth", FALSIFIER: "falsifier" })
