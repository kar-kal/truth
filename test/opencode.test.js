import test from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { registerTruth, REVIEWER_AGENT } from "../src/opencode/adapter.js"

function fakeContext(dir) {
  const tools = new Map()
  const agents = new Map()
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
  }
  return { ctx, tools, agents }
}

async function withPlugin(fn) {
  const dir = await mkdtemp(join(tmpdir(), "truth-plugin-"))
  try {
    await writeFile(join(dir, "target.txt"), "content")
    const { ctx, tools, agents } = fakeContext(dir)
    const dispose = await registerTruth(ctx)
    try {
      return await fn({
        dir, tools, agents,
        call: (name, input, context = { agent: "build", sessionID: "ses_test" }) => tools.get(name).execute(input, context),
      })
    } finally {
      await dispose()
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

test("the adapter registers the tools and the reviewer agent", () => withPlugin(async ({ tools, agents }) => {
  assert.deepEqual([...tools.keys()].sort(), ["truth_case", "truth_claim", "truth_list", "truth_review", "truth_run", "truth_show"])
  assert.equal(agents.get(REVIEWER_AGENT).mode, "subagent")
  assert.match(agents.get(REVIEWER_AGENT).system, /only the engine writes observations/)
}))

test("a case reaches VERIFIED through the adapter, and a reviewer can challenge it", () => withPlugin(async ({ call }) => {
  const caseId = (await call("truth_case", { question: "does target.txt exist?" })).content
  await call("truth_claim", { caseId, claim: "target.txt exists", checks: [{ id: "c1", type: "file-exists", path: "target.txt" }] })
  const first = await call("truth_run", { caseId })
  assert.match(first.content, /status: PROBABLE/)
  const second = await call("truth_run", { caseId })
  assert.match(second.content, /status: VERIFIED/)
  const reviewer = { agent: REVIEWER_AGENT, sessionID: "ses_reviewer" }
  const challenged = await call("truth_review", { caseId, verdict: "challenge", note: "c1 only checks existence, not content" }, reviewer)
  assert.match(challenged.content, /status: CONTESTED/)
  const denied = await call("truth_run", { caseId }, reviewer)
  assert.match(denied.content, /Rejected: .*reviewer/)
}))

test("command checks need allowCommand, and a review needs an identity", () => withPlugin(async ({ call }) => {
  const caseId = (await call("truth_case", { question: "exit 0" })).content
  await call("truth_claim", { caseId, claim: "exit 0 succeeds", checks: [{ id: "c1", type: "command", command: "exit 0" }] })
  const skipped = await call("truth_run", { caseId })
  assert.match(skipped.content, /nothing was run/)
  const ran = await call("truth_run", { caseId, allowCommand: true })
  assert.match(ran.content, /status: PROBABLE/)
  const anonymous = await call("truth_review", { caseId, verdict: "support", note: "looks right" }, { sessionID: "ses_x" })
  assert.match(anonymous.content, /Rejected: a review needs a reviewer identity/)
  const listed = await call("truth_list", {})
  assert.match(listed.content, new RegExp(caseId))
}))