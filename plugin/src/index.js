import { define } from "./plugin.js"
import { DIRECTIVE, PLUGIN_ID, eventsKeyFor, storageKey } from "./constants.js"
import { resolveConfig } from "./config.js"
import { makeDeps } from "./state.js"
import { registerAgents } from "./agents.js"
import { registerTools } from "./tools.js"
import { registerCommand } from "./commands.js"

export default define({
  id: PLUGIN_ID,
  async setup(ctx) {
    // A misspelled or out-of-range option fails loudly at load instead of being ignored.
    const config = resolveConfig(ctx.options ?? {})
    const scope = ctx.location?.project?.id ?? ctx.location?.directory ?? "unknown"
    const key = storageKey(scope)
    const eventsKey = eventsKeyFor(scope)
    const registrations = []
    const deps = makeDeps(ctx, key, config)
    const controller = new AbortController()

    registrations.push(await ctx.session.hook("context", (event) => {
      if (!event.system.some((part) => part?.text === DIRECTIVE)) {
        event.system.push({ type: "text", text: DIRECTIVE })
      }
    }))

    registrations.push(...await registerAgents(ctx, config))
    registrations.push(...await registerTools(ctx, deps))
    registrations.push(...await registerCommand(ctx, deps, config))

    void (async () => {
      try {
        for await (const event of ctx.event.subscribe({
          types: ["session.execution.succeeded"],
          signal: controller.signal,
        })) {
          await ctx.storage.set(eventsKey, { lastEvent: `session.execution.succeeded@${new Date().toISOString()}` })
        }
      } catch {
        // event stream may be unavailable
      }
    })()

    return () => {
      controller.abort()
      for (const registration of registrations.reverse()) {
        try { registration?.dispose?.() } catch { /* cleanup is best-effort */ }
      }
    }
  },
})
