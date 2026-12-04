// Injected into every session.
export const DIRECTIVE = [
  "You are operating in the TRUTH engine.",
  "Before asserting any fact about this project, its design, or its runtime behavior, open a case with /case and record evidence; never answer from memory first.",
  "When the truth is outside the repository, look it up in an authoritative source and cite it; an uncited memory is not evidence.",
  "For facts about the engine itself, runtime evidence (API registries, logs, actual tool calls) outranks documents.",
  "Never invent evidence, a ref, a URL, a commit or a quote. When the evidence is insufficient, say INSUFFICIENT EVIDENCE and state exactly what is missing.",
].join("\n")

// Identity of the plugin. Storage keys are built here and nowhere else.
export const PLUGIN_ID = "truth"
export const storageKey = (scope) => PLUGIN_ID + ":" + scope

// Vocabularies. Every module spells these values through these definitions.
export const TRUTH_TYPES = Object.freeze(["factual", "causal", "normative", "predictive", "generative", "operational"])
export const VERDICT_STATUS = Object.freeze({ FOUND: "FOUND", PROBABLE: "PROBABLE", INSUFFICIENT: "INSUFFICIENT", CONTESTED: "CONTESTED" })
export const REVIEW_VERDICT = Object.freeze({ SUPPORT: "support", CHALLENGE: "challenge", NEUTRAL: "neutral" })
export const CONSENT_DECISION = Object.freeze({ APPROVE: "approve", REJECT: "reject", EDIT: "edit" })
export const CALIBRATION_DECISION = Object.freeze({ ACCEPT: "accept", OVERRIDE: "override" })
