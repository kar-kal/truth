// The registration assembly: wire the pure core and the adapters to the platform.
import { join, isAbsolute } from "node:path"
import { DIRECTIVE, PLUGIN_ID, storageKey } from "../core/constants.js"
import { resolveConfig } from "../core/config.js"
import { REVIEWER_IDS } from "../core/roles.js"
import { sidecarHeadStore } from "../adapters/casestore.js"
import { registerAgents } from "./agents.js"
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
    const scope = ctx.location?.project?.id ?? locationDir
    const headPrefix = storageKey(scope) + ":head:"
    const headStore = ctx.storage
      ? {
          get: async (id) => (await ctx.storage.get(headPrefix + id)) ?? null,
          set: async (id, value) => { await ctx.storage.set(headPrefix + id, value) },
        }
      : sidecarHeadStore(casesDir)
    const deps = {
      config,
      casesDir,
      locationDir,
      reviewerIds: REVIEWER_IDS,
      now: () => Date.now(),
      headStore,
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
      for (const tool of tools) editor.add(tool)
    }))
    registrations.push(...await defineCommand(ctx, deps, cases))

    return () => {
      for (const registration of registrations.reverse()) {
        try { registration?.dispose?.() } catch { /* cleanup is best-effort */ }
      }
    }
  },
}
