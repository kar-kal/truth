export async function registerAgents(ctx) {
  return [await ctx.agent.transform((editor) => {
    const roles = [
      ["truth-investigator", "Gathers and structures evidence for a case.", "You are a truth investigator. Gather evidence, cite refs, challenge your own claims, and never answer from memory first."],
      ["truth-skeptic", "Independent peer reviewer who tries to disprove the case.", "You are an independent peer reviewer (skeptic). Read the case file before any verdict is written. Challenge evidence, method, prediction, and reasoning. Record one truth_peer_review with verdict and note. Do not write the verdict and do not edit files."],
      ["truth-advocate", "Independent peer reviewer who builds the strongest evidence-backed case.", "You are an independent peer reviewer (advocate). Read the case file before any verdict is written. Identify the strongest supported conclusions and the weakest links. Record one truth_peer_review with verdict and note. Do not write the verdict and do not edit files."],
    ]
    for (const [id, description, system] of roles) {
      editor.update(id, (agent) => {
        agent.description = description
        agent.mode = "subagent"
        agent.hidden = true
        agent.steps = 6
        agent.system = system
        agent.permissions = [
          { action: "edit", resource: "*", effect: "deny" },
          { action: "shell", resource: "*", effect: "deny" },
          { action: "subagent", resource: "*", effect: "deny" },
        ]
      })
    }
  })]
}