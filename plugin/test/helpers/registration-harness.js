// A stand-in platform for the registration assembly: records what it registers, says
// and prompts, and keeps storage in a Map. Never talks to a real server.
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import registration from "../../src/registration/index.js"

export async function makeEngine(t) {
  const directory = await mkdtemp(join(tmpdir(), "truth-reg-"))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const store = new Map()
  const synthetic = []
  const prompts = []
  const tools = []
  const commandDefs = []
  const hooks = []
  const ctx = {
    options: {},
    location: { directory, project: "proj-reg" },
    storage: {
      get: async (k) => store.get(k),
      set: async (k, v) => { store.set(k, v) },
      remove: async (k) => { store.delete(k) },
    },
    tool: { transform: async (edit) => { edit({ add: (tool) => tools.push(tool) }); return { dispose() {} } } },
    agent: { transform: async (edit) => { edit({ update: () => {} }); return { dispose() {} } } },
    command: { transform: async (edit) => { edit({ add: (d) => commandDefs.push(d) }); return { dispose() {} } } },
    session: {
      hook: async (name, handler) => {
        hooks.push({ name, handler })
        return { dispose() {} }
      },
      synthetic: async (m) => { synthetic.push(m.text) },
      prompt: async (m) => { prompts.push(m.text) },
    },
  }
  await registration.setup(ctx)
  return {
    directory,
    store,
    synthetic,
    prompts,
    tools,
    hooks,
    command: commandDefs[0],
    casesDir: join(directory, ".opencode", "cases"),
    toolByName: (name) => tools.find((x) => x.name === name),
    callTool: async (name, input, context) => await tools.find((x) => x.name === name).execute(input, context),
    runCommand: async (text, sessionID = "s1") => {
      await commandDefs[0].execute({ prompt: { text }, sessionID, delivery: undefined })
    },
    caseFile: (caseId) => join(directory, ".opencode", "cases", caseId + ".md"),
  }
}
