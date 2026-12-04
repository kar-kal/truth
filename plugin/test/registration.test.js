import test from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { createHash } from "node:crypto"
import { join } from "node:path"
import { tmpdir } from "node:os"
import plugin from "../src/index.js"
import { parseJournal } from "../src/core/journal.js"
import { project } from "../src/core/projection.js"
import { evaluate } from "../src/core/policy.js"

async function harness() {
  const dir = await mkdtemp(join(tmpdir(), "truth-reg-"))
  const storage = new Map()
  const state = { tools: new Map(), agents: [], command: null, synthetic: [], prompts: [], contextHooks: [] }
  const editor = (register) => ({ add: register, update: (id, change) => state.agents.push({ id, change }) })
  const ctx = {
    options: {},
    location: { directory: dir, project: { id: "test-project" } },
    storage: {
      get: async (key) => storage.get(key),
      set: async (key, value) => { storage.set(key, value) },
    },
    session: {
      hook: async (name, handler) => { state.contextHooks.push(handler); return { dispose() {} } },
      synthetic: async ({ text }) => { state.synthetic.push(text) },
      prompt: async ({ text }) => { state.prompts.push(text) },
    },
    command: {
      transform: async (fn) => {
        const registration = fn({ add: (command) => { state.command = command } })
        return { dispose() {}, registration }
      },
    },
    tool: {
      transform: async (fn) => {
        fn({ add: (tool) => state.tools.set(tool.name, tool) })
        return { dispose() {} }
      },
    },
    agent: {
      transform: async (fn) => {
        fn(editor())
        return { dispose() {} }
      },
    },
  }
  const dispose = await plugin.setup(ctx)
  const call = (name, args, agent = "build", overrides = {}) => state.tools.get(name).execute(args, {
    sessionID: agent === "truth-skeptic" ? "ses_skeptic" : agent === "truth-advocate" ? "ses_advocate" : "ses_main",
    messageID: "msg_" + Math.random(), id: "call_" + Math.random(), agent, ...overrides,
  })
  const command = (text) => state.command.execute({ prompt: { text }, sessionID: "ses_main", delivery: undefined })
  const casesDir = join(dir, ".opencode", "cases")
  const cases = async () => {
    const { readdir } = await import("node:fs/promises")
    return (await readdir(casesDir)).filter((name) => name.endsWith(".md")).map((name) => name.slice(0, -3))
  }
  const read = async (id) => {
    const parsed = parseJournal(await readFile(join(casesDir, id + ".md"), "utf8"))
    return { entries: parsed.entries, header: parsed.header, projection: project(parsed.entries) }
  }
  return { dir, state, call, command, cases, read, dispose, casesDir }
}

async function openCase(h) {
  await h.command("does the registry list the truth tool?")
  assert.ok(h.state.prompts.length > 0)
  const match = h.state.prompts.at(-1).match(/^CASE (case-\d{8}-[a-z0-9]+)$/m)
  assert.ok(match, "open prompt did not name the case id")
  return match[1]
}

async function buildEvidence(h, id) {
  await h.call("truth_classify", { caseId: id, truthType: "factual", rationale: "runtime registry behavior" })
  await h.call("truth_hypothesis", {
    caseId: id, hypothesis: "the tool is registered",
    prediction: "if registered, the registry lists truth_verdict",
    testDesign: "read /api/tool only; do not mutate the session",
  })
  await h.call("truth_evidence", {
    caseId: id, source: "runtime", ref: "/api/tool", claim: "registry lists truth_verdict", tier: "L1",
    accessedAt: "2026-12-04T00:00:00.000Z",
    artifact: { kind: "command", locator: "/api/tool", sha256: "a".repeat(64) },
  })
  await h.call("truth_falsify", { caseId: id, counterexample: "the registry omits it", outcome: "survives" })
  await h.call("truth_falsify", { caseId: id, counterexample: "the registry omits it", outcome: "withstood", resolves: "X1" })
  await h.call("truth_verdict", {
    caseId: id, claim: "the tool is registered", confidence: 0.9, status: "FOUND",
    falsificationTest: "the registry omits truth_verdict", predictionOutcome: "confirmed",
  })
}

test("setup registers 9 tools, 2 reviewers and the /case command", async () => {
  const h = await harness()
  assert.equal(h.state.tools.size, 9)
  assert.equal(h.state.agents.length, 2)
  assert.equal(h.state.agents[0].id, "truth-skeptic")
  assert.equal(h.state.command.name, "case")
  assert.equal(h.state.contextHooks.length, 1)
  await h.dispose()
  await rm(h.dir, { recursive: true, force: true })
})

test("the full tool path derives FOUND and /case show renders it", async () => {
  const h = await harness()
  const id = await openCase(h)
  assert.match(h.state.prompts[0], /Start BOTH reviewers/)
  assert.match(h.state.prompts[0], /asynchronously/)
  await buildEvidence(h, id)
  let current = await h.read(id)
  const key = current.projection.K
  const review = await h.call("truth_peer_review", {
    caseId: id, verdict: "support", note: "checked /api/tool and /plugin/src/registration/tools.js",
    reviewedKey: key,
    replication: { call: "truth_verdict", outputRef: "/api/tool", predicted: "listed", outcome: "confirmed", replay: { command: "read /api/tool", exitCode: 0, outputSha256: "a".repeat(64), matched: true } },
  }, "truth-skeptic")
  assert.match(review.content, /Derived status: FOUND/)
  await h.command("/case show " + id)
  assert.match(h.state.synthetic.at(-1), /Derived status:\*\* FOUND/)
  await h.dispose()
  await rm(h.dir, { recursive: true, force: true })
})

test("identity and stale-key guards fail closed", async () => {
  const h = await harness()
  const id = await openCase(h)
  await buildEvidence(h, id)
  const byMain = await h.call("truth_peer_review", {
    caseId: id, verdict: "support", note: "checked /api/tool", reviewedKey: (await h.read(id)).projection.K,
  }, "build")
  assert.match(byMain.content, /Peer review rejected/)
  const byReviewer = await h.call("truth_verdict", {
    caseId: id, claim: "x", confidence: 0.9, status: "FOUND", falsificationTest: "y", predictionOutcome: "confirmed",
  }, "truth-skeptic")
  assert.match(byReviewer.content, /may only record truth_peer_review/)
  const stale = await h.call("truth_peer_review", {
    caseId: id, verdict: "support", note: "checked /api/tool", reviewedKey: "deadbeef",
  }, "truth-skeptic")
  assert.match(stale.content, /stale/)
  await h.dispose()
  await rm(h.dir, { recursive: true, force: true })
})

test("overrule heals an otherwise permanent partial-challenge cap", async () => {
  const h = await harness()
  const id = await openCase(h)
  await buildEvidence(h, id)
  let key = (await h.read(id)).projection.K
  await h.call("truth_peer_review", {
    caseId: id, verdict: "support", note: "checked /api/tool", reviewedKey: key,
    replication: { call: "truth_verdict", outputRef: "/api/tool", predicted: "listed", outcome: "confirmed", replay: { command: "read /api/tool", exitCode: 0, outputSha256: "a".repeat(64), matched: true } },
  }, "truth-skeptic")
  key = (await h.read(id)).projection.K
  const challenge = await h.call("truth_peer_review", {
    caseId: id, verdict: "challenge", note: "could not check /api/tool in this session", reviewedKey: key, partial: true,
  }, "truth-advocate")
  assert.match(challenge.content, /CONTESTED/)
  await h.command("/case overrule " + id + " R2 human checked /api/tool; the challenge is factually wrong")
  assert.match(h.state.synthetic.at(-1), /FOUND/)
  const final = await h.read(id)
  assert.equal(evaluate(final.projection).status, "FOUND")
  await h.dispose()
  await rm(h.dir, { recursive: true, force: true })
})

test("a prior case can be cited as evidence with its K and status", async () => {
  const h = await harness()
  const first = await openCase(h)
  await buildEvidence(h, first)
  const second = await openCase(h)
  const evidence = await h.call("truth_evidence", {
    caseId: second, source: "case:" + first, ref: first, claim: "the registry listing was established", tier: "L1",
  })
  assert.match(evidence.content, /recorded/)
  const loaded = await h.read(second)
  const cited = loaded.entries.find((entry) => entry.kind === "evidence")
  assert.equal(cited.caseRef.id, first)
  assert.equal(cited.caseRef.key, (await h.read(first)).projection.K)
  assert.equal(cited.caseRef.status, evaluate((await h.read(first)).projection).status)
  await h.dispose()
  await rm(h.dir, { recursive: true, force: true })
})

test("legacy files are skipped and unknown cases are named", async () => {
  const h = await harness()
  const { mkdir, writeFile } = await import("node:fs/promises")
  await mkdir(h.casesDir, { recursive: true })
  await writeFile(join(h.casesDir, "case-20261204-legacy.md"), "<!-- truth-case:v1\n{}\n")
  await h.command("/case ledger")
  assert.match(h.state.synthetic.at(-1), /skipped 1 legacy/)
  await h.command("/case show case-20261204-legacy")
  assert.match(h.state.synthetic.at(-1), /legacy case/)
  await h.dispose()
  await rm(h.dir, { recursive: true, force: true })
})

test("act and consent are linked by a token and cannot be replayed", async () => {
  const h = await harness()
  const id = await openCase(h)
  await h.command("act " + id + " publish the report")
  const prompt = h.state.prompts.at(-1)
  const token = prompt.match(/CONSENT TOKEN: ([0-9a-f]+)/)[1]
  assert.ok(token)
  const approved = await h.call("truth_consent", { caseId: id, action: "publish the report", token, decision: "approve" })
  assert.match(approved.content, /recorded/)
  const replay = await h.call("truth_consent", { caseId: id, action: "publish the report", token, decision: "approve" })
  assert.match(replay.content, /already recorded/)
  const loaded = await h.read(id)
  assert.equal(loaded.entries.find((entry) => entry.kind === "consent").decision, "approve")
  await h.dispose()
  await rm(h.dir, { recursive: true, force: true })
})

test("rereview waives an unverified entry and resets the review budget", async () => {
  const h = await harness()
  const id = await openCase(h)
  await h.call("truth_evidence", { caseId: id, source: "memory", ref: "none", claim: "unsourced", tier: "L4" }, "build", { id: undefined })
  let loaded = await h.read(id)
  assert.equal(loaded.entries[0].provenance.check, "unverified")
  await h.command("rereview " + id)
  assert.match(h.state.synthetic.at(-1), /waived E1/)
  loaded = await h.read(id)
  const projection = project(loaded.entries)
  assert.equal(projection.openUnverified.length, 0)
  assert.equal(projection.waivedIds.has("E1"), true)
  await h.dispose()
  await rm(h.dir, { recursive: true, force: true })
})

test("rollback makes a prior verdict current without deleting the later one", async () => {
  const h = await harness()
  const id = await openCase(h)
  await h.call("truth_evidence", { caseId: id, source: "runtime", ref: "/x", claim: "x", tier: "L1" })
  await h.call("truth_verdict", { caseId: id, claim: "first", confidence: 0.9, status: "PROBABLE", falsificationTest: "not first", predictionOutcome: "confirmed" })
  await h.call("truth_verdict", { caseId: id, claim: "second", confidence: 0.9, status: "PROBABLE", falsificationTest: "not second", predictionOutcome: "confirmed" })
  let loaded = await h.read(id)
  assert.equal(loaded.projection.currentVerdict.claim, "second")
  await h.command("rollback " + id + " V1")
  assert.match(h.state.synthetic.at(-1), /Rolled back to V1/)
  loaded = await h.read(id)
  assert.equal(loaded.projection.currentVerdict.id, "V1")
  assert.equal(loaded.projection.verdicts.length, 2)
  await h.dispose()
  await rm(h.dir, { recursive: true, force: true })
})

test("the open prompt triages depth and starts reviewers only after confirmation", async () => {
  const h = await harness()
  const id = await openCase(h)
  const prompt = h.state.prompts[0]
  assert.match(prompt, /quick/)
  assert.match(prompt, /full/i)
  assert.match(prompt, /Do not start reviewers/)
  assert.match(prompt, /only after the user confirms/)
  assert.match(prompt, /answer first/i)
  assert.match(prompt, /background result/)
  await h.command("verify " + id)
  assert.match(h.state.synthetic.at(-1), /retired/)
  await h.dispose()
  await rm(h.dir, { recursive: true, force: true })
})

test("a local artifact is hashed and a mismatch is rejected", async () => {
  const h = await harness()
  const id = await openCase(h)
  const content = "proof snapshot\n"
  await writeFile(join(h.dir, "proof.txt"), content)
  const hash = createHash("sha256").update(content).digest("hex")
  const ok = await h.call("truth_evidence", {
    caseId: id, source: "file", ref: "proof.txt", claim: "the proof file exists", tier: "L1",
    artifact: { kind: "file", locator: "proof.txt", sha256: hash },
  })
  assert.match(ok.content, /recorded/)
  const loaded = await h.read(id)
  const entry = loaded.entries.find((value) => value.kind === "evidence")
  assert.equal(entry.artifact.check, "verified")
  assert.equal(entry.artifact.sha256, hash)
  const bad = await h.call("truth_evidence", {
    caseId: id, source: "file", ref: "proof.txt", claim: "the proof file exists", tier: "L1",
    artifact: { kind: "file", locator: "proof.txt", sha256: "0".repeat(64) },
  })
  assert.match(bad.content, /hash mismatch/)
  await h.dispose()
  await rm(h.dir, { recursive: true, force: true })
})
