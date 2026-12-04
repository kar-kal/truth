// AD-1 single-file persistence: round-trips, malformed inputs, atomic saves, and
// load-time chain verification with the cap (no-record / mismatch / tamper shapes),
// plus the re-anchor mechanism.
import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, writeFileSync, readdirSync, mkdirSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { serializeCase, parseCase, emptyCase, saveCase, loadCase, reanchorCase, MARK_OPEN, MARK_CLOSE } from "../src/adapters/caseFile.js"
import { addEvidence, addFalsify, addHypothesis, addVerdict, addReview } from "../src/core/ledger.js"
import { currentK } from "../src/core/derive.js"

const AT = "2026-12-04T00:00:00.000Z"
const VER = { origin: "tool", sessionID: "s", messageID: "m", callID: "c", toolName: "t", inputDigest: "d", check: "verified" }
const ROLES = ["truth-skeptic", "truth-advocate"]
const dir = mkdtempSync(join(tmpdir(), "a6-case-"))
const mapStore = () => {
  const m = new Map()
  return { async get(id) { return m.get(id) ?? null }, async set(id, v) { m.set(id, v) } }
}

function completeRecord(id) {
  let entries = []
  entries = addEvidence(entries, { source: "file", ref: "a.txt", claim: "observed A" }, VER, AT)
  entries = addHypothesis(entries, { hypothesis: "H", prediction: "P", testDesign: "T" }, VER, AT)
  entries = addFalsify(entries, { counterexample: "cx", outcome: "survives" }, VER, AT)
  entries = addVerdict(entries, { claim: "C", confidence: 0.8, status: "FOUND", falsificationTest: "F" }, VER, AT)
  entries = addFalsify(entries, { counterexample: "answered", outcome: "withstood", resolves: "X1" }, VER, AT)
  const k = currentK(entries)
  entries = addReview(entries, { reviewer: "truth-skeptic", verdict: "support", reviewedKey: k, replication: { call: "t", outputRef: "o", predicted: "p", outcome: "confirmed" } }, VER, { reviewerIds: ROLES, at: AT })
  return { schemaVersion: 1, id, question: "does it hold?", entries, createdAt: AT }
}

test("serialize/parse round-trip preserves the record, provenance included", () => {
  const record = completeRecord("case-20261204-aaaa1")
  const text = serializeCase(record)
  assert.ok(text.startsWith(MARK_OPEN + "\n"))
  assert.ok(text.includes(MARK_CLOSE))
  const back = parseCase(text)
  assert.deepEqual(back, record)
  assert.equal(back.entries[0].provenance.check, "verified")
  assert.ok(text.includes("## Evidence"))
  assert.ok(text.includes("Derived status") === false)
})

test("parse rejects malformed files", () => {
  assert.throws(() => parseCase("no markers at all"), { code: "CASE_FILE_MALFORMED" })
  assert.throws(() => parseCase(MARK_OPEN + "\n{broken\n" + MARK_CLOSE), { code: "CASE_FILE_MALFORMED" })
  assert.throws(() => parseCase(MARK_OPEN + "\n{\"schemaVersion\":2,\"entries\":[]}\n" + MARK_CLOSE), /schemaVersion/)
})

test("saveCase writes atomically; the file parses; no tmp leftovers", async () => {
  const casesDir = join(dir, "cases1")
  const record = completeRecord("case-20261204-aaaa2")
  await saveCase(casesDir, record)
  const raw = readFileSync(join(casesDir, record.id + ".md"), "utf8")
  assert.deepEqual(parseCase(raw), record)
  const leftovers = readdirSync(casesDir).filter((n) => n.endsWith(".tmp"))
  assert.equal(leftovers.length, 0)
})

test("loadCase: no stored head caps FOUND at PROBABLE; after anchoring it is FOUND", async () => {
  const casesDir = join(dir, "cases2")
  const store = mapStore()
  const record = completeRecord("case-20261204-aaaa3")
  await saveCase(casesDir, record)
  const first = await loadCase(casesDir, record.id, { headStore: store })
  assert.equal(first.chain.state, "no-record")
  assert.equal(first.derived.cappedByChain, true)
  assert.equal(first.derived.status, "PROBABLE")
  assert.equal(first.derived.ladder, "FOUND")
  await reanchorCase(casesDir, record.id, store)
  const second = await loadCase(casesDir, record.id, { headStore: store })
  assert.equal(second.chain.state, "match")
  assert.equal(second.derived.status, "FOUND")
  assert.equal(second.derived.cappedByChain, false)
})

test("appending without re-anchoring: append-type mismatch, diff names the new entries", async () => {
  const casesDir = join(dir, "cases3")
  const store = mapStore()
  const record = completeRecord("case-20261204-aaaa4")
  await saveCase(casesDir, record)
  await reanchorCase(casesDir, record.id, store)
  const later = parseCase(readFileSync(join(casesDir, record.id + ".md"), "utf8"))
  later.entries = addEvidence(later.entries, { source: "file", ref: "b.txt", claim: "observed B" }, VER, AT)
  await saveCase(casesDir, later)
  const loaded = await loadCase(casesDir, record.id, { headStore: store })
  assert.equal(loaded.chain.state, "mismatch")
  assert.equal(loaded.chain.prefix, "append")
  assert.deepEqual(loaded.chain.diff, ["E2"])
  assert.equal(loaded.chain.reanchor, "diff-computable")
  assert.equal(loaded.derived.status, "PROBABLE")
})

test("an in-place tamper is a non-prefix mismatch; the case stays capped", async () => {
  const casesDir = join(dir, "cases4")
  const store = mapStore()
  const record = completeRecord("case-20261204-aaaa5")
  await saveCase(casesDir, record)
  await reanchorCase(casesDir, record.id, store)
  const path = join(casesDir, record.id + ".md")
  const tampered = readFileSync(path, "utf8").replace("observed A", "TAMPERED")
  writeFileSync(path, tampered)
  const loaded = await loadCase(casesDir, record.id, { headStore: store })
  assert.equal(loaded.chain.state, "mismatch")
  assert.equal(loaded.chain.prefix, "nonprefix")
  assert.equal(loaded.chain.reanchor, "anchored-prefix-not-found")
  assert.equal(loaded.derived.status, "PROBABLE")
})

test("loadCase returns null for a missing case and throws a coded error for garbage", async () => {
  const casesDir5 = join(dir, "cases5")
  assert.equal(await loadCase(casesDir5, "case-20261204-none1", { headStore: mapStore() }), null)
  mkdirSync(casesDir5, { recursive: true })
  writeFileSync(join(casesDir5, "case-20261204-none2.md"), "garbage")
  await assert.rejects(() => loadCase(casesDir5, "case-20261204-none2", { headStore: mapStore() }), { code: "CASE_FILE_MALFORMED" })
})
