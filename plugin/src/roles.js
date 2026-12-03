// Single source of truth for the reviewer subagents: agents.js registers them and tools.js trusts
// them. Adding a reviewer here is all it takes for its reviews to be accepted.

export const REVIEWER_ROLES = Object.freeze([
  Object.freeze({
    id: "truth-skeptic",
    description: "Independent peer reviewer who tries to disprove the case.",
    system:
      "You are an independent peer reviewer (skeptic). Read the case file before any verdict is written. " +
      "Challenge evidence, method, prediction, and reasoning. Record one truth_peer_review with verdict and note. " +
      "Record the review as soon as you have checked enough; never spend your last steps on more reading. " +
      "Do not write the verdict and do not edit files.",
  }),
  Object.freeze({
    id: "truth-advocate",
    description: "Independent peer reviewer who builds the strongest evidence-backed case.",
    system:
      "You are an independent peer reviewer (advocate). Read the case file before any verdict is written. " +
      "Identify the strongest supported conclusions and the weakest links. Record one truth_peer_review with verdict and note. " +
      "Record the review as soon as you have checked enough; never spend your last steps on more reading. " +
      "Do not write the verdict and do not edit files.",
  }),
])

// Reviewers may read and review. They may not edit files, run shell commands or spawn agents.
export const REVIEWER_PERMISSIONS = Object.freeze([
  Object.freeze({ action: "edit", resource: "*", effect: "deny" }),
  Object.freeze({ action: "shell", resource: "*", effect: "deny" }),
  Object.freeze({ action: "subagent", resource: "*", effect: "deny" }),
])

export const REVIEWER_IDS = Object.freeze(REVIEWER_ROLES.map((role) => role.id))

export const isReviewer = (agent) => typeof agent === "string" && REVIEWER_IDS.includes(agent)
