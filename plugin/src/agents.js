import { REVIEWER_PERMISSIONS, REVIEWER_ROLES } from "./roles.js"

export async function registerAgents(ctx, config) {
  return [await ctx.agent.transform((editor) => {
    for (const role of REVIEWER_ROLES) {
      editor.update(role.id, (agent) => {
        agent.description = role.description
        agent.mode = "subagent"
        agent.hidden = true
        // null leaves the platform default in place; the built-in subagents declare no budget either.
        if (config.reviewerSteps !== null) agent.steps = config.reviewerSteps
        agent.system = role.system
        agent.permissions = REVIEWER_PERMISSIONS.map((rule) => ({ ...rule }))
      })
    }
  })]
}
