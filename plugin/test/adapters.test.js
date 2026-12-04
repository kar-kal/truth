import test from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { caseStore, sidecarHeadStore, CaseError } from "../src/adapters/casestore.js"
import { addClassification, addEvidence, addReview } from "../src/core/ledger.js"
import { project } from "../src/core/projection.js"
import { evaluate } from "../src/core/policy.js"
import { renderCase } from "../src/adapters/render.js"
import { readRules, RULES_DIR } from "../src/adapters/rules.js"

const prov = (check = "verified") => ({ origin: "tool", sessionID: "s", messageID: "m", callID: "c", toolName: "t", inputDigest: "d", check })
const at = "2026-12-04T00:00:00.000Z"
const roles = ["truth-skeptic", "truth-advocate"]

async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), "truth-cases-"))
  const store = caseStore({ casesDir: dir, headStore: sidecarHeadStore(dir), now: () => Date.parse(at) })
  return { dir, store }
}

test("create, append and read keep the anchor in step", async () => {
  const { store, dir } = await fixture()
  const created = await store.create("is the store working?")
  assert.match(created.id, /^case-\d{8}-[a-z0-9]+$/)
  let loaded = await store.read(created.id)
  assert.equal(loaded.chain.state, "match")
  assert.equal(loaded.entries.length, 0)
  loaded = await store.mutate(created.id, "test", (entries) => addClassification(entries, { truthType: "factual", rationale: "storage test" }, prov(), at))
  assert.equal(loaded.entries.length, 1)
  const again = await store.read(created.id)
  assert.equal(again.chain.state, "match")
  assert.equal(again.chain.count, 1)
  await rm(dir, { recursive: true, force: true })
})

test("an edit outside the write path is detected and blocks mutation", async () => {
  const { store, dir } = await fixture()
  const created = await store.create("tamper test")
  await store.mutate(created.id, "test", (entries) => addEvidence(entries, { source: "runtime", ref: "/api", claim: "listed", tier: "L1" }, prov(), at))
  const file = join(dir, created.id + ".md")
  const original = await readFile(file, "utf8")
  await writeFile(file, original.replace("listed", "edited"), "utf8")
  const loaded = await store.read(created.id)
  assert.equal(loaded.chain.ok, false)
  assert.equal(loaded.chain.state, "broken")
  await assert.rejects(() => store.mutate(created.id, "test", (entries) => entries), /internally broken/)
  await rm(dir, { recursive: true, force: true })
})

test("an anchor mismatch is healed only by human reanchor or rereview", async () => {
  const { store, dir } = await fixture()
  const created = await store.create("anchor test")
  await store.mutate(created.id, "test", (entries) => addClassification(entries, { truthType: "factual", rationale: "x" }, prov(), at))
  const anchorFile = join(dir, ".anchors", created.id + ".json")
  await writeFile(anchorFile, JSON.stringify({ head: "0".repeat(64), count: 1 }), "utf8")
  let loaded = await store.read(created.id)
  assert.equal(loaded.chain.state, "mismatch")
  await assert.rejects(() => store.mutate(created.id, "test", (entries) => entries), /changed outside the write path/)
  await store.command(created.id, "reanchor", {}, { origin: "command", check: "verified" }, at, { allowMismatch: true })
  loaded = await store.read(created.id)
  assert.equal(loaded.chain.state, "match")
  assert.equal(loaded.entries[loaded.entries.length - 1].command, "reanchor")
  await rm(dir, { recursive: true, force: true })
})

test("legacy case files are reported and never parsed as v2", async () => {
  const { store, dir } = await fixture()
  await writeFile(join(dir, "case-20261204-legacy.md"), "<!-- truth-case:v1\n{}\n", "utf8")
  assert.deepEqual(await store.listCaseIds(), ["case-20261204-legacy"])
  await assert.rejects(() => store.read("case-20261204-legacy"), (error) => error.code === "CASE_LEGACY")
  await rm(dir, { recursive: true, force: true })
})

test("rereview waives only unverified entries and resets the budget", async () => {
  const { store, dir } = await fixture()
  const created = await store.create("rereview test")
  await store.mutate(created.id, "test", (entries) => addEvidence(entries, { source: "memory", ref: "none", claim: "unsourced", tier: "L4" }, prov("unverified"), at))
  let waivedIds = []
  const result = await store.command(created.id, "rereview", (entries) => {
    waivedIds = project(entries).openUnverified.map((entry) => entry.id)
    return { waivedIds }
  }, { origin: "command", check: "verified" }, at, { allowMismatch: true })
  assert.deepEqual(waivedIds, ["E1"])
  const projection = project(result.entries)
  assert.equal(projection.openUnverified.length, 0)
  assert.equal(projection.waivedIds.has("E1"), true)
  await rm(dir, { recursive: true, force: true })
})

test("render is generated and contains status, missing and K", async () => {
  const { store, dir } = await fixture()
  const created = await store.create("render test")
  const loaded = await store.read(created.id)
  const projection = project(loaded.entries)
  const evaluation = evaluate(projection)
  const text = renderCase({ loaded, projection, evaluation })
  assert.match(text, /Derived status:\*\* INSUFFICIENT/)
  assert.match(text, /Content key K:/)
  assert.match(text, /Chain:\*\* match/)
  await rm(dir, { recursive: true, force: true })
})

test("the rulebook and playbooks are readable", async () => {
  const text = await readRules()
  assert.match(text, /Scoring and Verdict Rules/)
  assert.match(text, /Investigation Playbooks/)
  assert.ok(RULES_DIR.endsWith("/references/"))
})
