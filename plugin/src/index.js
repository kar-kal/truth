import { define } from "./plugin.js"
import { DIRECTIVE } from "./constants.js"
import { makeDeps } from "./state.js"
import { registerAgents } from "./agents.js"
import { registerTools } from "./tools.js"
import { registerCommand } from "./commands.js"

export default define({
  id: "truth",
  async setup(ctx) {
    const key = `truth:${ctx.location?.project?.id ?? ctx.location?.directory ?? "unknown"}`
    const eventsKey = `truth:events:${ctx.location?.project?.id ?? ctx.location?.directory ?? "unknown"}`
    const registrations = []
    const deps = makeDeps(ctx, key)
    const controller = new AbortController()

    registrations.push(await ctx.session.hook("context", (event) => {
      if (!event.system.some((part) => part?.text === DIRECTIVE)) {
        event.system.push({ type: "text", text: DIRECTIVE })
      }
    }))

    registrations.push(...await registerAgents(ctx))
    registrations.push(...await registerTools(ctx, deps))
    registrations.push(...await registerCommand(ctx, deps))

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