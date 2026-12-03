import test from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { registerAgents } from "../src/agents.js"
import { registerTools } from "../src/tools.js"
import { registerCommand } from "../src/commands.js"
import { makeDeps } from "../src/state.js"
import { resolveConfig } from "../src/config.js"
import { REVIEWER_IDS } from "../src/roles.js"

// A stand-in for the OpenCode plugin context: it records what the plugin registers and says.
async function makeHarness(t, options) {
  const directory = await mkdtemp(join(tmpdir(), "truth-harness-"))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const store = new Map()
  const said = []
  const ctx = {
    storage: {
      get: async (key) => store.get(key),
      set: async (key, value) => { store.set(key, value) },
      remove: async (key) => { store.delete(key) },
    },
    location: { directory },
    tool: {
      transform: async (edit) => {
        const tools = []
        edit({ add: (tool) => tools.push(tool) })
        return { dispose() {}, tools }
      },
    },
    agent: {
      transform: async (edit) => {
        const agents = {}
        edit({ update: (id, mutate) => { agents[id] = {}; mutate(agents[id]) } })
        return { dispose() {}, agents }
      },
    },
    command: {
      transform: async (edit) => {
        let command
        edit({ add: (definition) => { command = definition } })
        return { dispose() {}, command }
      },
    },
    session: {
      synthetic: async (message) => { said.push(message.text) },
      prompt: async (message) => { said.push(message.text) },
    },
    vcs: { get: async () => ({ branch: { current: "main" } }) },
  }
  const config = resolveConfig(options)
  const deps = makeDeps(ctx, `truth:harness:${Date.now()}:${Math.random()}`, config)
  const agents = (await registerAgents(ctx, config))[0].agents
  const tools = Object.fromEntries((await registerTools(ctx, deps))[0].tools.map((tool) => [tool.name, tool]))
  const command = (await registerCommand(ctx, deps, config))[0].command
  const run = (text) => command.execute({ sessionID: "session-test", prompt: { text }, delivery: "queue" })
  return { config, deps, agents, tools, run, said }
}

const openCase = async (h, question = "where is the ledger?") => {
  await h.run(question)
  const id = /^CASE (case-\d{8}-[a-z0-9]+)$/m.exec(h.said.at(-1))?.[1]
  assert.ok(id, `the command should announce the case id, got: ${h.said.at(-1)?.slice(0, 80)}`)
  return id
}

test("reviewers inherit the platform step budget unless one is configured", async (t) => {
  const plain = await makeHarness(t)
  assert.deepEqual(Object.keys(plain.agents).sort(), ["truth-advocate", "truth-skeptic"])
  for (const id of REVIEWER_IDS) {
    assert.equal(plain.agents[id].steps, undefined, `${id} must not carry a hard-coded budget`)
    assert.equal(plain.agents[id].mode, "subagent")
    assert.equal(plain.agents[id].hidden, true)
  }
  const configured = await makeHarness(t, { reviewerSteps: 12 })
  assert.equal(configured.agents["truth-skeptic"].steps, 12)
  assert.equal(configured.agents["truth-advocate"].steps, 12)
})

test("the peer-review guard trusts the same definition that registers the reviewers", async (t) => {
  const h = await makeHarness(t)
  const caseId = await openCase(h)
  const review = { caseId, verdict: "support", note: "checked the case file" }
  for (const agent of ["build", "general", "explore", undefined]) {
    const result = await h.tools.truth_peer_review.execute({ ...review }, { agent })
    assert.match(result.content, /^Peer review rejected: only independent reviewer subagents may record peer review; got (build|general|explore|unknown)\.$/)
  }
  for (const agent of REVIEWER_IDS) {
    const result = await h.tools.truth_peer_review.execute({ ...review }, { agent })
    assert.match(result.content, /^Independent peer review recorded/)
  }
  const { peerReviews } = (await h.deps.load()).cases[caseId]
  assert.deepEqual(peerReviews.map((r) => r.reviewer), [...REVIEWER_IDS])
})

test("the ledger lists as many recent cases as configured", async (t) => {
  const h = await makeHarness(t, { ledgerLimit: 2 })
  for (let i = 0; i < 3; i++) await openCase(h, `question ${i}`)
  await h.run("ledger")
  const ledger = h.said.at(-1)
  assert.match(ledger, /^cases: 3$/m)
  assert.equal([...ledger.matchAll(/^- case-/gm)].length, 2)
})

test("consent tokens are crypto-random and sized by configuration", async (t) => {
  const h = await makeHarness(t)
  const caseId = await openCase(h)
  const tokenOf = async () => {
    await h.run(`act ${caseId} push the branch`)
    return /^CONSENT TOKEN: ([0-9a-f]+)$/m.exec(h.said.at(-1))?.[1]
  }
  const first = await tokenOf()
  const second = await tokenOf()
  assert.match(first, /^[0-9a-f]{64}$/)
  assert.notEqual(first, second)
  const small = await makeHarness(t, { approvalBytes: 16 })
  const shortCase = await openCase(small)
  await small.run(`act ${shortCase} push the branch`)
  assert.match(small.said.at(-1), /^CONSENT TOKEN: [0-9a-f]{32}$/m)
})

test("the case file path is built in one place and follows casesDir", async (t) => {
  const custom = join(tmpdir(), `truth-cases-${process.pid}-${Date.now()}`)
  t.after(() => rm(custom, { recursive: true, force: true }))
  const h = await makeHarness(t, { casesDir: custom })
  const caseId = await openCase(h)
  assert.equal(h.deps.caseFile(caseId), join(custom, `${caseId}.md`))
  assert.match(await readFile(join(custom, `${caseId}.md`), "utf8"), new RegExp(`^# ${caseId}$`, "m"))
  await h.run(`verify ${caseId}`)
  assert.match(h.said.at(-1), new RegExp(`^CASE FILE: ${join(custom, `${caseId}.md`)}$`, "m"))
})
