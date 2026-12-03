import test from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { ConfigError } from "../src/config.js"
import { DIRECTIVE, eventsKeyFor, storageKey } from "../src/constants.js"
import plugin from "../src/index.js"

// The whole plugin on a recording platform: what setup registers, and what its cleanup undoes.
async function platform(t, { options, projectId = "project-test" } = {}) {
  const directory = await mkdtemp(join(tmpdir(), "truth-setup-"))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const store = new Map()
  const disposed = []
  const hooks = []
  const agents = {}
  const tools = []
  const events = []
  const shell = { command: undefined, signal: undefined }
  const ctx = {
    options,
    location: { directory, project: { id: projectId } },
    storage: {
      get: async (key) => store.get(key),
      set: async (key, value) => { store.set(key, value) },
      remove: async (key) => { store.delete(key) },
    },
    session: {
      hook: async (name, handler) => {
        hooks.push({ name, handler })
        return { dispose: () => disposed.push("context hook") }
      },
      synthetic: async () => {},
      prompt: async () => {},
    },
    tool: {
      transform: async (edit) => {
        edit({ add: (tool) => tools.push(tool) })
        return { dispose: () => disposed.push("tools") }
      },
    },
    agent: {
      transform: async (edit) => {
        edit({ update: (id, mutate) => { agents[id] = {}; mutate(agents[id]) } })
        return { dispose: () => disposed.push("agents") }
      },
    },
    command: {
      transform: async (edit) => {
        edit({ add: (definition) => { shell.command = definition } })
        return { dispose: () => disposed.push("command") }
      },
    },
    vcs: { get: async () => ({}) },
    event: {
      // The real subscribe returns an async iterable synchronously; for-await does not await a Promise operand.
      subscribe: ({ signal }) => {
        shell.signal = signal
        return {
          [Symbol.asyncIterator]: () => ({
            next: async () => (events.length ? { value: events.shift(), done: false } : { value: undefined, done: true }),
          }),
        }
      },
    },
  }
  return { ctx, store, disposed, hooks, agents, tools, events, shell }
}

const tick = () => new Promise((resolve) => setImmediate(resolve))

test("setup registers everything the engine needs and tears it down in reverse order", async (t) => {
  const p = await platform(t)
  const cleanup = await plugin.setup(p.ctx)
  assert.equal(plugin.id, "truth")
  assert.deepEqual(p.hooks.map((hook) => hook.name), ["context"])
  assert.deepEqual(Object.keys(p.agents).sort(), ["truth-advocate", "truth-skeptic"])
  assert.equal(p.tools.length, 9)
  assert.equal(p.shell.command.name, "case")
  assert.equal(typeof cleanup, "function")
  cleanup()
  assert.deepEqual(p.disposed, ["command", "tools", "agents", "context hook"])
  assert.equal(p.shell.signal.aborted, true)
})

test("a configured reviewer budget reaches both reviewers through setup", async (t) => {
  const p = await platform(t, { options: { reviewerSteps: 15 } })
  const cleanup = await plugin.setup(p.ctx)
  assert.equal(p.agents["truth-skeptic"].steps, 15)
  assert.equal(p.agents["truth-advocate"].steps, 15)
  cleanup()
})

test("the context directive is added once", async (t) => {
  const p = await platform(t)
  const cleanup = await plugin.setup(p.ctx)
  const hook = p.hooks[0].handler
  const event = { system: [{ type: "text", text: "other" }] }
  await hook(event)
  await hook(event)
  assert.deepEqual(event.system.map((part) => part.text), ["other", DIRECTIVE])
  cleanup()
})

test("event bookkeeping lives under its own storage key, never in the ledger", async (t) => {
  const p = await platform(t, { projectId: "project-events" })
  p.events.push({ type: "session.execution.succeeded" })
  const cleanup = await plugin.setup(p.ctx)
  await tick()
  await tick()
  assert.match(p.store.get(eventsKeyFor("project-events")).lastEvent, /^session.execution.succeeded@/)
  assert.equal(p.store.has(storageKey("project-events")), false, "nothing may write the ledger key at load")
  cleanup()
})

test("a bad option fails the load loudly", async (t) => {
  const p = await platform(t, { options: { reviewerStep: 3 } })
  await assert.rejects(plugin.setup(p.ctx), (error) => error instanceof ConfigError && /unknown option\(s\): reviewerStep/.test(error.message))
})