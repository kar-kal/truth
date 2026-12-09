import test from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, rm, stat, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { createServer } from "node:http"
import { registerTruth, REVIEWER_AGENT } from "../src/opencode/adapter.js"

function fakeContext(dir) {
  const tools = new Map()
  const agents = new Map()
  const commands = new Map()
  const prompts = []
  const assertions = []
  const sessionDirs = new Map()
  const permissionState = { deny: false }
  const permissionHooks = new Map()
  const ctx = {
    location: { directory: dir },
    tool: {
      transform: async (callback) => {
        callback({
          namespace: () => {},
          add: (tool) => tools.set("truth_" + tool.name, tool),
        })
        return { dispose: async () => {} }
      },
    },
    agent: {
      transform: async (callback) => {
        callback({
          update: (id, update) => {
            const agent = agents.get(id) ?? { id }
            update(agent)
            agents.set(id, agent)
          },
        })
        return { dispose: async () => {} }
      },
    },
    command: {
      transform: async (callback) => {
        callback({ add: (definition) => commands.set(definition.name, definition) })
        return { dispose: async () => {} }
      },
    },
    session: {
      prompt: async (input) => { prompts.push(input) },
      get: async (input) => ({ location: { directory: sessionDirs.get(input.sessionID) ?? dir }, model: { providerID: "test-provider", id: "reviewer-model", variant: "high" } }),
    },
    permission: {
      hook: async (name, callback) => {
        permissionHooks.set(name, callback)
        return { dispose: async () => {} }
      },
      assert: async (input) => {
        assertions.push(input)
        if (permissionState.deny) {
          const error = new Error("permission denied by test")
          error.name = "Tool.Error"
          throw error
        }
      },
    },
  }
  return { ctx, tools, agents, commands, prompts, assertions, sessionDirs, permissionState, permissionHooks }
}

async function withPlugin(fn, options = {}) {
  const dir = await mkdtemp(join(tmpdir(), "truth-plugin-"))
  try {
    await writeFile(join(dir, "target.txt"), "content")
    const fake = fakeContext(dir)
    const registerOptions = typeof options.register === "function" ? options.register(dir) : (options.register ?? {})
    await registerTruth(fake.ctx, registerOptions)
    return await fn({
      dir, ...fake,
      call: (name, input, context = { agent: "build", sessionID: "ses_test", messageID: "msg_test", id: "tool_test" }) => fake.tools.get(name).execute(input, context),
    })
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

test("the adapter registers the tools and the reviewer agent", () => withPlugin(async ({ tools, agents, commands }) => {
  assert.deepEqual([...tools.keys()].sort(), ["truth_case", "truth_claim", "truth_list", "truth_review", "truth_run", "truth_show"])
  assert.equal(agents.get(REVIEWER_AGENT).mode, "subagent")
  assert.equal(agents.get(REVIEWER_AGENT).hidden, true)
  assert.match(agents.get(REVIEWER_AGENT).system, /only the engine writes observations/)
  assert.match(agents.get(REVIEWER_AGENT).description, /independent support to reach VERIFIED/)
  assert.match(tools.get("truth_show").description, /resume a case in a new session/)
  assert.match(commands.get("case").description, /consent/)
  const rules = agents.get(REVIEWER_AGENT).permissions
  assert.ok(rules.some((rule) => rule.action === "*" && rule.effect === "deny"))
  assert.ok(rules.some((rule) => rule.action === "shell" && rule.effect === "deny"))
  assert.ok(rules.some((rule) => rule.action === "edit" && rule.effect === "deny"))
  assert.ok(rules.some((rule) => rule.action === "read" && rule.effect === "allow"))
  assert.ok(rules.some((rule) => rule.action === "truth_show" && rule.effect === "allow"))
  assert.ok(rules.some((rule) => rule.action === "truth_review" && rule.effect === "allow"))
  assert.equal(rules.some((rule) => rule.action === "truth_run" && rule.effect === "allow"), false)
}))

test("a case reaches VERIFIED through the adapter, and a reviewer can challenge it", () => withPlugin(async ({ call }) => {
  const caseId = (await call("truth_case", { question: "does target.txt exist?" })).content
  await call("truth_claim", { caseId, claim: "target.txt exists", checks: [{ id: "c1", type: "file-exists", path: "target.txt" }] })
  const first = await call("truth_run", { caseId })
  assert.match(first.content, /status: PROBABLE/)
  const second = await call("truth_run", { caseId })
  assert.match(second.content, /status: PROBABLE/)
  assert.match(second.content, /independent support review/)
  const reviewer = { agent: REVIEWER_AGENT, sessionID: "ses_reviewer" }
  const packet = await call("truth_show", { caseId }, reviewer)
  const digest = packet.content.match(/claimDigest: ([0-9a-f]{64})/)[1]
  const supported = await call("truth_review", { caseId, verdict: "support", note: "checked c1 against target.txt", claimDigest: digest }, reviewer)
  assert.match(supported.content, /review recorded: R1/)
  assert.doesNotMatch(supported.content, /status:/)
  assert.match((await call("truth_show", { caseId })).content, /status: VERIFIED/)
  assert.match((await call("truth_show", { caseId })).content, /test-provider\/reviewer-model#high/)
  const challenged = await call("truth_review", { caseId, verdict: "challenge", note: "c1 only checks existence, not content", claimDigest: digest }, reviewer)
  assert.match(challenged.content, /review recorded: R2/)
  assert.match((await call("truth_show", { caseId })).content, /status: CONTESTED/)
  const denied = await call("truth_run", { caseId }, reviewer)
  assert.match(denied.content, /Rejected: .*reviewer/)
  const mainAgentReview = await call("truth_review", { caseId, verdict: "support", note: "checked c1" }, { agent: "build", sessionID: "ses_test" })
  assert.match(mainAgentReview.content, /Rejected: only independent reviewer subagents/)
}))

test("command checks need allowCommand and a recorded consent, and a review needs an identity", () => withPlugin(async ({ call, commands, prompts }) => {
  const caseId = (await call("truth_case", { question: "exit 0" })).content
  await call("truth_claim", { caseId, claim: "exit 0 succeeds", checks: [{ id: "c1", type: "command", command: "exit 0" }] })
  const skipped = await call("truth_run", { caseId })
  assert.match(skipped.content, /nothing was run/)
  const noConsent = await call("truth_run", { caseId, allowCommand: true })
  assert.match(noConsent.content, /must consent first/)
  await commands.get("case").execute({ sessionID: "ses_human", prompt: { text: "consent " + caseId + " --reason run the test" }, delivery: "queue" })
  assert.ok(prompts.some((prompt) => /consenting to: c1 command/.test(prompt.text)))
  const ran = await call("truth_run", { caseId, allowCommand: true })
  assert.match(ran.content, /status: PROBABLE/)
  const anonymous = await call("truth_review", { caseId, verdict: "support", note: "looks right" }, { sessionID: "ses_x" })
  assert.match(anonymous.content, /Rejected: a review needs a reviewer identity/)
  const listed = await call("truth_list", {})
  assert.match(listed.content, new RegExp(caseId))
}))
test("the /case command opens a case, shows it and records a human waiver", () => withPlugin(async ({ call, commands, prompts }) => {
  const command = commands.get("case")
  assert.ok(command)
  const invoke = (text) => command.execute({ sessionID: "ses_human", prompt: { text }, delivery: "queue" })
  await invoke("does target.txt exist?")
  assert.match(prompts.at(-1).text, /A truth case was opened: /)
  const caseId = prompts.at(-1).text.match(/A truth case was opened: (case-\S+)/)[1]
  await call("truth_claim", { caseId, claim: "target.txt exists", checks: [{ id: "c1", type: "file-exists", path: "target.txt" }] })
  await invoke("show " + caseId)
  assert.match(prompts.at(-1).text, /status: UNVERIFIED/)
  await invoke("waive " + caseId + " c1 --reason the check is not relevant")
  assert.match(prompts.at(-1).text, /waived check\(s\) ignored: c1/)
  await invoke("ledger")
  assert.match(prompts.at(-1).text, new RegExp(caseId))
  await invoke("override " + caseId + " R9 --reason x")
  assert.match(prompts.at(-1).text, /truth: override target is not a review/)
}))

test("http checks need consent too", () => withPlugin(async ({ call, commands }) => {
  const server = createServer((request, response) => {
    response.writeHead(200)
    response.end("ok")
  })
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
  const port = server.address().port
  try {
    const caseId = (await call("truth_case", { question: "local http" })).content
    await call("truth_claim", { caseId, claim: "the local server answers 200", checks: [{ id: "h1", type: "http", url: "http://127.0.0.1:" + port + "/" }] })
    const skipped = await call("truth_run", { caseId })
    assert.match(skipped.content, /nothing was run: a human must consent first/)
    await commands.get("case").execute({ sessionID: "ses_human", prompt: { text: "consent " + caseId + " --reason hit the local server" }, delivery: "queue" })
    const ran = await call("truth_run", { caseId })
    assert.match(ran.content, /run 1 ok/)
    assert.match(ran.content, /HTTP 200/)
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
}))

test("runs ask the platform permission before touching files, and a denial propagates", () => withPlugin(async ({ call, dir, assertions, permissionState }) => {
  const caseId = (await call("truth_case", { question: "does target.txt exist?" })).content
  await call("truth_claim", { caseId, claim: "target.txt exists", checks: [{ id: "c1", type: "file-exists", path: "target.txt" }] })
  await call("truth_run", { caseId })
  const readAssert = assertions.find((entry) => entry.action === "read")
  assert.ok(readAssert)
  assert.deepEqual(readAssert.resources, [join(dir, "target.txt")])
  assert.equal(readAssert.source.type, "tool")
  permissionState.deny = true
  await assert.rejects(call("truth_run", { caseId }), /permission denied by test/)
  const shown = await call("truth_show", { caseId })
  assert.match(shown.content, /run 1 ok/)
  assert.doesNotMatch(shown.content, /run 3 ok/)
}))

test("cases are stored under the calling session's location", () => withPlugin(async ({ call, dir, sessionDirs }) => {
  const other = await mkdtemp(join(tmpdir(), "truth-plugin-other-"))
  try {
    sessionDirs.set("ses_other", other)
    const caseId = (await call("truth_case", { question: "where am I?" }, { agent: "build", sessionID: "ses_other" })).content
    await stat(join(other, ".truth", "cases", caseId, "ledger.jsonl"))
    await assert.rejects(stat(join(dir, ".truth", "cases", caseId, "ledger.jsonl")))
  } finally {
    await rm(other, { recursive: true, force: true })
  }
}))

test("plugin options root redirects the case store", () => withPlugin(async ({ call, dir }) => {
  const caseId = (await call("truth_case", { question: "custom root" })).content
  await stat(join(dir, "elsewhere", "cases", caseId, "ledger.jsonl"))
  await assert.rejects(stat(join(dir, ".truth", "cases", caseId, "ledger.jsonl")))
}, { register: (dir) => ({ root: join(dir, "elsewhere") }) }))

test("the permission hook forces a live ask for truth_execute over a default allow", () => withPlugin(async ({ permissionHooks }) => {
  const hook = permissionHooks.get("evaluate")
  assert.ok(hook)
  const allowed = { action: "truth_execute", effect: "allow", resources: ["exit 0"] }
  hook(allowed)
  assert.equal(allowed.effect, "ask")
  assert.match(allowed.message, /live approval/)
  const asked = { action: "truth_execute", effect: "ask" }
  hook(asked)
  assert.equal(asked.effect, "ask")
  const denied = { action: "truth_execute", effect: "deny" }
  hook(denied)
  assert.equal(denied.effect, "deny")
  const other = { action: "read", effect: "allow" }
  hook(other)
  assert.equal(other.effect, "allow")
  const truthHttp = { action: "webfetch", effect: "allow", metadata: { caseId: "case-x" } }
  hook(truthHttp)
  assert.equal(truthHttp.effect, "ask")
  const plainWeb = { action: "webfetch", effect: "allow", metadata: {} }
  hook(plainWeb)
  assert.equal(plainWeb.effect, "allow")
}))

test("options.commandPrompt=false skips the permission hook", () => withPlugin(async ({ permissionHooks }) => {
  assert.equal(permissionHooks.has("evaluate"), false)
}, { register: { commandPrompt: false } }))

test("the /case consent prompt names the full command", () => withPlugin(async ({ call, commands, prompts }) => {
  const caseId = (await call("truth_case", { question: "exit 0" })).content
  await call("truth_claim", { caseId, claim: "exit 0 succeeds", checks: [{ id: "c1", type: "command", command: "exit 0" }] })
  await commands.get("case").execute({ sessionID: "ses_human", prompt: { text: "consent " + caseId + " --reason run the test" }, delivery: "queue" })
  assert.ok(prompts.some((prompt) => /command="exit 0"/.test(prompt.text)))
}))

test("truth_show returns a blind packet to the reviewer and the full case to others", () => withPlugin(async ({ call }) => {
  const caseId = (await call("truth_case", { question: "does target.txt exist?" })).content
  await call("truth_claim", { caseId, claim: "target.txt exists", checks: [{ id: "c1", type: "file-exists", path: "target.txt" }] })
  await call("truth_run", { caseId })
  const reviewer = { agent: REVIEWER_AGENT, sessionID: "ses_reviewer" }
  const blind = await call("truth_show", { caseId }, reviewer)
  assert.match(blind.content, /BLIND REVIEW PACKET/)
  assert.match(blind.content, /claimDigest: [0-9a-f]{64}/)
  assert.doesNotMatch(blind.content, /status:/)
  assert.doesNotMatch(blind.content, /reviews:/)
  assert.match(blind.content, /truth_review/)
  const full = await call("truth_show", { caseId })
  assert.match(full.content, /status: PROBABLE/)
  assert.match(full.content, /claimDigest: [0-9a-f]{64}/)
}))

test("a review pinned to a stale claim digest is rejected", () => withPlugin(async ({ call }) => {
  const caseId = (await call("truth_case", { question: "does target.txt exist?" })).content
  await call("truth_claim", { caseId, claim: "target.txt exists", checks: [{ id: "c1", type: "file-exists", path: "target.txt" }] })
  const reviewer = { agent: REVIEWER_AGENT, sessionID: "ses_reviewer" }
  const blind = await call("truth_show", { caseId }, reviewer)
  const stale = blind.content.match(/claimDigest: ([0-9a-f]{64})/)[1]
  await call("truth_claim", { caseId, claim: "target.txt changed", checks: [{ id: "c1", type: "file-exists", path: "target.txt" }] })
  const rejected = await call("truth_review", { caseId, verdict: "support", note: "looked at the old claim", claimDigest: stale }, reviewer)
  assert.match(rejected.content, /Rejected: .*stale/)
  const freshPacket = await call("truth_show", { caseId }, reviewer)
  const freshDigest = freshPacket.content.match(/claimDigest: ([0-9a-f]{64})/)[1]
  const accepted = await call("truth_review", { caseId, verdict: "support", note: "looked at the current claim", claimDigest: freshDigest }, reviewer)
  assert.match(accepted.content, /review recorded: R1/)
  assert.doesNotMatch(accepted.content, /status:/)
}))

test("reviewer and investigation prompts carry the current rules", () => withPlugin(async ({ agents, commands, prompts }) => {
  const system = agents.get(REVIEWER_AGENT).system
  assert.match(system, /blind packet/)
  assert.match(system, /Support only if/)
  assert.match(system, /claimDigest/)
  const command = commands.get("case")
  await command.execute({ sessionID: "ses_human", prompt: { text: "does target.txt exist?" }, delivery: "queue" })
  const investigation = prompts.at(-1).text
  assert.match(investigation, /never execute checks yourself via shell/)
  assert.match(investigation, /Clarify intent before checking/)
  assert.match(investigation, /at most two rounds/)
  assert.match(investigation, /not decidable as posed/)
  assert.match(investigation, /unrelated files there are not evidence/)
  assert.match(investigation, /exercise the claim itself/)
  assert.match(investigation, /claim text/)
  assert.match(investigation, /last two runs must agree/)
  assert.match(investigation, /independent support to reach VERIFIED/)
}))
