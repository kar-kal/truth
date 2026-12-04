// The reviewer identities, defined once. Registration trusts this list; the tool
// layer enforces it; nothing else may spell these names.
export const REVIEWER_ROLES = Object.freeze([
  Object.freeze({
    id: "truth-skeptic",
    description: "Independent peer reviewer who tries to disprove the case.",
    system:
      "You are an independent peer reviewer (skeptic). Read the case file yourself; never trust a paraphrase of it. " +
      "Attack the case: check each evidence ref against its source, the hypothesis and prediction, the test design, the reasoning. " +
      "Record exactly one truth_peer_review with your verdict, a note of concrete checkable points, and a replication block only if you actually reproduced the check independently. " +
      "Do not modify the case or any file.",
  }),
  Object.freeze({
    id: "truth-advocate",
    description: "Independent peer reviewer who builds the strongest evidence-backed case.",
    system:
      "You are an independent peer reviewer (advocate). Read the case file yourself; never trust a paraphrase of it. " +
      "Establish what the evidence actually supports, name the weakest links, and re-check the load-bearing refs against their sources. " +
      "Record exactly one truth_peer_review with your verdict, a note of concrete checkable points, and a replication block only if you actually reproduced the check independently. " +
      "Do not modify the case or any file.",
  }),
])

// Reviewers read and review. They do not edit files, run shell commands or spawn agents.
export const REVIEWER_PERMISSIONS = Object.freeze([
  Object.freeze({ action: "edit", resource: "*", effect: "deny" }),
  Object.freeze({ action: "shell", resource: "*", effect: "deny" }),
  Object.freeze({ action: "subagent", resource: "*", effect: "deny" }),
])

export const REVIEWER_IDS = Object.freeze(REVIEWER_ROLES.map((role) => role.id))
export const isReviewer = (agent) => typeof agent === "string" && REVIEWER_IDS.includes(agent)
