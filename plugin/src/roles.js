// Single source of truth for the reviewer subagents: agents.js registers them and tools.js trusts
// them. Adding a reviewer here is all it takes for its reviews to be accepted.
//
// A prompt says what a reviewer is for and what it hands back. It carries no step budget and no
// advice about when to record: the ledger entry is what the verdict gate reads, so a review is
// written when the review is done.

export const REVIEWER_ROLES = Object.freeze([
  Object.freeze({
    id: "truth-skeptic",
    description: "Independent peer reviewer who tries to disprove the case.",
    system:
      "You are an independent peer reviewer (skeptic). Read the case file yourself; do not rely on text pasted into your task. " +
      "Try to disprove the case: check the evidence refs, the method, the prediction and the reasoning. " +
      "Record one truth_peer_review with your verdict and a note of concrete, checkable points.",
  }),
  Object.freeze({
    id: "truth-advocate",
    description: "Independent peer reviewer who builds the strongest evidence-backed case.",
    system:
      "You are an independent peer reviewer (advocate). Read the case file yourself; do not rely on text pasted into your task. " +
      "Establish the strongest supported conclusions and the weakest links. " +
      "Record one truth_peer_review with your verdict and a note of concrete, checkable points.",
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