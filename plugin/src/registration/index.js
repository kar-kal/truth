// registration/index.js — the AD-2 assembly: wires core/ + adapters/ to the platform.
// Same seams as the shipped engine (define/setup, ctx.tool.transform, ctx.command,
// ctx.storage), new ledger underneath. Cut-over from the shipped engine happens after
// runtime acceptance (plan section 7, P7) with the owner's confirmation.
import { join, isAbsolute } from "node:path"
import { DIRECTIVE, PLUGIN_ID, storageKey } from "../core/constants.js"
import { resolveConfig } from "../core/config.js"
import { registerAgents } from "./agents.js"
import { REVIEWER_IDS } from "../core/roles.js"
import { caseService } from "./cases.js"
import { defineTools } from "./tools.js"
import { defineCommand } from "./commands.js"

export default {
  id: PLUGIN_ID,
  async setup(ctx) {
    const config = resolveConfig(ctx.options ?? {})
    const locationDir = ctx.location?.directory ?? "."
    const base = config.casesDir ?? join(locationDir, ".opencode", "cases")
    const casesDir = isAbsolute(base) ? base : join(locationDir, base)
    const scope = ctx.location?.project?.id ?? ctx.location?.directory ?? "unknown"
    const headPrefix = storageKey(scope) + ":head:"
    const deps = {
      config,
      casesDir,
      reviewerIds: REVIEWER_IDS,
      now: () => Date.now(),
      headStore: {
        get: async (id) => await ctx.storage.get(headPrefix + id),
        set: async (id, value) => { await ctx.storage.set(headPrefix + id, value) },
      },
    }
    const cases = caseService(deps)
    const registrations = []

    registrations.push(await ctx.session.hook("context", (event) => {
      if (!event.system.some((part) => part?.text === DIRECTIVE)) {
        event.system.push({ type: "text", text: DIRECTIVE })
      }
    }))

    registrations.push(...await registerAgents(ctx, config))
    const tools = defineTools(deps, cases)
    registrations.push(await ctx.tool.transform((editor) => {
      for (const t of tools) editor.add(t)
    }))
    registrations.push(...await defineCommand(ctx, deps, cases))

    return () => {
      for (const registration of registrations.reverse()) {
        try { registration?.dispose?.() } catch { /* cleanup is best-effort */ }
      }
    }
  },
}
