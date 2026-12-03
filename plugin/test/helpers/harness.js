import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { registerAgents } from "../../src/agents.js"
import { registerTools } from "../../src/tools.js"
import { registerCommand } from "../../src/commands.js"
import { makeDeps } from "../../src/state.js"
import { resolveConfig } from "../../src/config.js"

// A stand-in for the OpenCode plugin context. It records what the plugin registers, says and stores,
// and never talks to a real server.
export async function makePlatform(t, { options, directory, project } = {}) {
  directory ??= await mkdtemp(join(tmpdir(), "truth-harness-"))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const store = new Map()
  const synthetic = []
  const prompts = []
  const hooks = []
  const agents = {}
  const tools = []
  const shell = { command: undefined }
  const ctx = {
    options,
    location: { directory, project },
    storage: {
      get: async (key) => store.get(key),
      set: async (key, value) => { store.set(key, value) },
      remove: async (key) => { store.delete(key) },
    },
    tool: {
      transform: async (edit) => {
        edit({ add: (tool) => tools.push(tool) })
        return { dispose() {}, tools }
      },
    },
    agent: {
      transform: async (edit) => {
        edit({ update: (id, mutate) => { agents[id] = {}; mutate(agents[id]) } })
        return { dispose() {}, agents }
      },
    },
    command: {
      transform: async (edit) => {
        edit({ add: (definition) => { shell.command = definition } })
        return { dispose() {}, command: shell.command }
      },
    },
    session: {
      hook: async (name, handler) => {
        hooks.push({ name, handler })
        return { dispose() {} }
      },
      synthetic: async (message) => { synthetic.push(message.text) },
      prompt: async (message) => { prompts.push(message.text) },
    },
    vcs: { get: async () => ({ branch: { current: "main" } }) },
  }
  return { ctx, store, synthetic, prompts, hooks, agents, tools, command: shell }
}

// The plugin with its agents, tools and /case command registered on a platform.
export async function makeHarness(t, options) {
  const p = await makePlatform(t)
  const config = resolveConfig(options)
  const deps = makeDeps(p.ctx, `truth:harness:${Date.now()}:${Math.random()}`, config)
  const agents = (await registerAgents(p.ctx, config))[0].agents
  const tools = Object.fromEntries((await registerTools(p.ctx, deps))[0].tools.map((tool) => [tool.name, tool]))
  const command = (await registerCommand(p.ctx, deps, config))[0].command
  const run = (text) => command.execute({ sessionID: "session-test", prompt: { text }, delivery: "queue" })
  return {
    config, deps, agents, tools, run,
    synthetic: p.synthetic,
    prompts: p.prompts,
    said: [...p.synthetic, ...p.prompts],
    directory: p.ctx.location.directory,
  }
}

export const caseIdIn = (text) => /^CASE (case-\d{8}-[a-z0-9]+)$/m.exec(text)?.[1]

export async function openCase(h, question = "where is the ledger?") {
  await h.run(question)
  const id = caseIdIn(h.prompts.at(-1))
  if (!id) throw new Error(`the command should announce the case id, got: ${h.prompts.at(-1)?.slice(0, 80)}`)
  return id
}

// Escape a literal for use inside a RegExp.
export const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")