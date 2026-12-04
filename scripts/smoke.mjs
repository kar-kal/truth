// End-to-end smoke: the real registration, the real ledger, a real derivation.
import { mkdtemp, rm } from "node:fs/promises"
import { join } from "node:path"
import { tmpdir } from "node:os"
import assert from "node:assert/strict"
import plugin from "../plugin/src/index.js"
import { parseJournal } from "../plugin/src/core/journal.js"
import { project } from "../plugin/src/core/projection.js"

const dir = await mkdtemp(join(tmpdir(), "truth-smoke-"))
const storage = new Map()
const tools = new Map()
const prompts = []
let command = null
const ctx = {
  options: {},
  location: { directory: dir, project: { id: "smoke" } },
  storage: { get: async (key) => storage.get(key), set: async (key, value) => storage.set(key, value) },
  session: {
    hook: async () => ({ dispose() {} }),
    synthetic: async ({ text }) => prompts.push(text),
    prompt: async ({ text }) => prompts.push(text),
  },
  command: { transform: async (fn) => { fn({ add: (value) => { command = value } }); return { dispose() {} } } },
  tool: { transform: async (fn) => { fn({ add: (tool) => tools.set(tool.name, tool) }); return { dispose() {} } } },
  agent: { transform: async () => ({ dispose() {} }) },
}
const dispose = await plugin.setup(ctx)
const call = (name, args, agent = "build") => tools.get(name).execute(args, {
  sessionID: agent === "truth-skeptic" ? "ses_smoke_reviewer" : "ses_smoke",
  messageID: "msg_" + name, id: "call_" + name, agent,
})

try {
  await call("truth_classify", { caseId: "pending", truthType: "factual", rationale: "probe" }).catch(() => {})
  await command.execute({ prompt: { text: "does the smoke case derive FOUND?" }, sessionID: "ses_smoke" })
  const { readdir } = await import("node:fs/promises")
  const id = (await readdir(join(dir, ".opencode", "cases"))).find((name) => name.endsWith(".md")).slice(0, -3)

  await call("truth_classify", { caseId: id, truthType: "factual", rationale: "smoke path" })
  await call("truth_hypothesis", {
    caseId: id, hypothesis: "the smoke case can be assembled",
    prediction: "if all eight conditions hold, the derived status is FOUND",
    testDesign: "read the ledger state only; no external mutation",
  })
  await call("truth_evidence", {
    caseId: id, source: "runtime", ref: "/smoke", claim: "the registration and ledger run", tier: "L1",
    accessedAt: new Date().toISOString(),
    artifact: { kind: "command", locator: "/smoke", sha256: "a".repeat(64) },
  })
  await call("truth_falsify", { caseId: id, counterexample: "the ledger rejects a component", outcome: "survives" })
  await call("truth_falsify", { caseId: id, counterexample: "the ledger rejects a component", outcome: "withstood", resolves: "X1" })
  await call("truth_verdict", {
    caseId: id, claim: "the smoke case is FOUND", confidence: 0.9, status: "FOUND",
    falsificationTest: "the ledger rejects a component", predictionOutcome: "confirmed",
  })
  const parsed = parseJournal(await (await import("node:fs/promises")).readFile(join(dir, ".opencode", "cases", id + ".md"), "utf8"))
  const key = project(parsed.entries).K
  const review = await call("truth_peer_review", {
    caseId: id, verdict: "support", note: "checked /smoke and the journal in .opencode/cases", reviewedKey: key,
    replication: { call: "truth_verdict", outputRef: "/smoke", predicted: "FOUND", outcome: "confirmed", replay: { command: "read /smoke", exitCode: 0, outputSha256: "a".repeat(64), matched: true } },
  }, "truth-skeptic")
  assert.match(review.content, /Derived status: FOUND/)
  console.log("SMOKE OK · " + id + " · FOUND")
} finally {
  await dispose()
  await rm(dir, { recursive: true, force: true })
}
