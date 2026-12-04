// The registration assembly on a recording platform: what setup registers, what the
// context hook injects, and what cleanup undoes (in reverse order).
import test from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { ConfigError } from "../src/core/config.js"
import { DIRECTIVE } from "../src/core/constants.js"
import registration from "../src/registration/index.js"

async function platform(t, { options, projectId = "project-test" } = {}) {
  const directory = await mkdtemp(join(tmpdir(), "truth-setup-"))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const store = new Map()
  const disposed = []
  const hooks = []
  const agents = {}
  const tools = []
  const shell = { command: undefined }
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
  }
  return { ctx, store, disposed, hooks, agents, tools, shell }
}

test("setup registers everything the engine needs and tears it down in reverse order", async (t) => {
  const p = await platform(t)
  const cleanup = await registration.setup(p.ctx)
  assert.equal(registration.id, "truth")
  assert.deepEqual(p.hooks.map((hook) => hook.name), ["context"])
  assert.deepEqual(Object.keys(p.agents).sort(), ["truth-advocate", "truth-skeptic"])
  assert.equal(p.tools.length, 9)
  assert.equal(p.shell.command.name, "case")
  assert.equal(typeof cleanup, "function")
  cleanup()
  assert.deepEqual(p.disposed, ["command", "tools", "agents", "context hook"])
})

test("a configured reviewer budget reaches both reviewers through setup", async (t) => {
  const p = await platform(t, { options: { reviewerSteps: 15 } })
  const cleanup = await registration.setup(p.ctx)
  assert.equal(p.agents["truth-skeptic"].steps, 15)
  assert.equal(p.agents["truth-advocate"].steps, 15)
  cleanup()
})

test("the context directive is added once", async (t) => {
  const p = await platform(t)
  const cleanup = await registration.setup(p.ctx)
  const hook = p.hooks[0].handler
  const event = { system: [{ type: "text", text: "other" }] }
  await hook(event)
  await hook(event)
  assert.deepEqual(event.system.map((part) => part.text), ["other", DIRECTIVE])
  cleanup()
})

test("a bad option fails the load loudly", async (t) => {
  const p = await platform(t, { options: { reviewerStep: 3 } })
  await assert.rejects(registration.setup(p.ctx), (error) => error instanceof ConfigError && /unknown option\(s\): reviewerStep/.test(error.message))
})
