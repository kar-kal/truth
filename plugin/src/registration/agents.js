// Reviewer identities are registered once; the tool layer enforces the same list.
import { REVIEWER_PERMISSIONS, REVIEWER_ROLES } from "../core/roles.js"

export async function registerAgents(ctx, config) {
  return [await ctx.agent.transform((editor) => {
    for (const role of REVIEWER_ROLES) {
      editor.update(role.id, (agent) => {
        agent.description = role.description
        agent.mode = "subagent"
        agent.hidden = true
        if (config.reviewerSteps !== null) agent.steps = config.reviewerSteps
        agent.system = role.system
        agent.permissions = REVIEWER_PERMISSIONS.map((rule) => ({ ...rule }))
      })
    }
  })]
}
