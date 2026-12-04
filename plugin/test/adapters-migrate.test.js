// A10: migration runs on fixtures only — legacy state, legacy markdown files, events
// keys excluded, storage-without-file needs confirmation, every entry marked legacy,
// and the waiver path applied. Nothing here touches the real cases directory, and the
// assembly never calls the migration.
import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { migrateLegacy, parseLegacyCaseFile } from "../src/adapters/migrate.js"
import { loadCase } from "../src/adapters/caseFile.js"
import { derive, currentK } from "../src/core/derive.js"
import { recordRereview } from "../src/core/ledger.js"

const AT = "2026-12-03T12:00:00.000Z"
const mapStore = () => {
  const m = new Map()
  return { async get(id) { return m.get(id) ?? null }, async set(id, v) { m.set(id, v) } }
}

// An old-format case file, exactly as the shipped engine's renderCase wrote it.
const legacyFileText = [
  "# case-20261203-old001",
  "",
  "question: why did the deploy fail?",
  "truthType: causal",
  "status: verdict",
  "createdAt: " + AT,
  "",
  "## Evidence",
  "- logs · deploy.log line 40 · the release job timed out · accessed=" + AT + " version=v1",
  "",
  "## Verdict",
  "claim: the deploy failed because the release job timed out",
  "confidence: 0.75",
  "status: FOUND",
  "falsification: rerun with a longer timeout",
  "",
  "## Counterexamples",
  "- a rerun succeeded once",
  "",
  "calibration: accept",
  "",
  "## Scientific Method",
  "hypothesis: the release job timed out",
  "prediction: longer timeouts make it pass",
  "test: rerun with a 30 minute timeout",
  "controls: same commit",
  "uncertainty: not stated",
  "alternatives: none",
  "",
  "## Peer Review",
  "- truth-skeptic: challenge — the rerun evidence is thin",
  "",
  "## Replication",
  "- second runner: same timeout signature (independent) — ran twice",
  "",
  "## Consents",
  "- approve: redeploy the service — human said yes",
].join("\n")

const legacyState = {
  schemaVersion: 1,
  streak: 4,
  badges: ["first-truth"],
  cases: {
    "case-20261203-old001": {
      id: "case-20261203-old001",
      question: "why did the deploy fail?",
      truthType: "causal",
      classification: "the deploy failure is causal",
      scientific: { hypothesis: "the release job timed out", prediction: "longer timeouts make it pass", testDesign: "rerun with a 30 minute timeout", controls: "same commit" },
      status: "verdict",
      createdAt: AT,
      evidence: [{ source: "logs", ref: "deploy.log line 40", claim: "the release job timed out", accessedAt: AT, version: "v1", at: AT }],
      verdict: { claim: "the deploy failed because the release job timed out", confidence: 0.75, status: "FOUND", falsificationTest: "rerun with a longer timeout", at: AT },
      falsifications: [{ counterexample: "a rerun succeeded once", at: AT }],
      replications: [{ method: "second runner", result: "same timeout signature", independent: true, at: AT }],
      peerReviews: [{ reviewer: "truth-skeptic", verdict: "challenge", note: "the rerun evidence is thin", independent: true, at: AT }],
      consents: [{ action: "redeploy the service", token: "tok", decision: "approve", note: "human said yes", at: AT }],
      pendingActions: [],
      calibration: "accept",
    },
    "case-20261203-lost01": {
      id: "case-20261203-lost01",
      question: "a storage record whose file was lost",
      truthType: "unknown",
      status: "open",
      createdAt: AT,
      evidence: [],
      falsifications: [],
      replications: [],
      peerReviews: [],
      consents: [],
      pendingActions: [],
    },
  },
}

function fixture(t) {
  const legacyDir = mkdtempSync(join(tmpdir(), "a10-legacy-"))
  const casesDir = mkdtempSync(join(tmpdir(), "a10-new-"))
  t.after(() => {
    for (const d of [legacyDir, casesDir]) { try { rmSync(d, { recursive: true, force: true }) } catch {} }
  })
  writeFileSync(join(legacyDir, "case-20261203-old001.md"), legacyFileText)
  return { legacyDir, casesDir, headStore: mapStore() }
}
const { rmSync } = await import("node:fs")

test("A10: a storage record migrates with legacy provenance and anchors its chain", async (t) => {
  const fx = fixture(t)
  const report = await migrateLegacy({ ...fx, legacyState, legacyEventsKeys: ["plugin:truth:events:a", "plugin:truth:events:b", "plugin:truth:events:c", "plugin:truth:events:d", "plugin:truth:events:e"], now: () => Date.parse(AT) })
  assert.equal(report.skippedEvents, 5)
  assert.deepEqual(report.migrated, [{ id: "case-20261203-old001", entries: 9, source: "storage" }])
  assert.deepEqual(report.needsConfirmation, [{ id: "case-20261203-lost01", reason: "storage record without a case file" }])
  assert.deepEqual(report.dropped.streak, 4)
  const loaded = await loadCase(fx.casesDir, "case-20261203-old001", { headStore: fx.headStore })
  assert.equal(loaded.chain.state, "match")
  assert.equal(loaded.record.entries.filter((e) => !["consent", "calibration"].includes(e.kind)).every((e) => e.provenance?.check === "legacy"), true)
  assert.equal(loaded.record.entries.filter((e) => ["consent", "calibration"].includes(e.kind)).every((e) => e.flow === "model-mediated"), true)
  // the derived status is honest: legacy evidence is not valid evidence until waived
  assert.equal(loaded.derived.status, "INSUFFICIENT")
})

test("A10: a file-only case parses from the markdown view and migrates", async (t) => {
  const fx = fixture(t)
  const state = { ...legacyState, cases: {} }
  const report = await migrateLegacy({ ...fx, legacyState: state, now: () => Date.parse(AT) })
  assert.equal(report.migrated[0].source, "file")
  const loaded = await loadCase(fx.casesDir, "case-20261203-old001", { headStore: fx.headStore })
  assert.equal(loaded.record.entries.length, 9)
  const kinds = loaded.record.entries.map((e) => e.kind)
  assert.deepEqual(kinds, ["hypothesis", "evidence", "classification", "falsify", "verdict", "replication", "review", "consent", "calibration"])
})

test("A10: the legacy markdown parser recovers the view's facts", () => {
  const old = parseLegacyCaseFile(legacyFileText)
  assert.equal(old.id, "case-20261203-old001")
  assert.equal(old.question, "why did the deploy fail?")
  assert.equal(old.truthType, "causal")
  assert.equal(old.evidence.length, 1)
  assert.equal(old.evidence[0].source, "logs")
  assert.equal(old.evidence[0].accessedAt, AT)
  assert.equal(old.verdict.claim, "the deploy failed because the release job timed out")
  assert.equal(old.verdict.confidence, 0.75)
  assert.equal(old.falsifications.length, 1)
  assert.equal(old.peerReviews[0].reviewer, "truth-skeptic")
  assert.equal(old.peerReviews[0].verdict, "challenge")
  assert.equal(old.scientific.testDesign, "rerun with a 30 minute timeout")
  assert.equal(old.calibration, "accept")
  assert.equal(old.consents[0].action, "redeploy the service")
  assert.equal(old.replications[0].method, "second runner")
  assert.equal(old.replications[0].independent, true)
  assert.equal(old.replications[0].note, "ran twice")
})

test("A10: waiver flips legacy to verified-but-uncounted; FOUND still needs a fresh K-bound review", async (t) => {
  const fx = fixture(t)
  await migrateLegacy({ ...fx, legacyState, now: () => Date.parse(AT) })
  const loaded = await loadCase(fx.casesDir, "case-20261203-old001", { headStore: fx.headStore })
  const legacyIds = loaded.record.entries.filter((e) => e.provenance?.check === "legacy").map((e) => e.id)
  const entries = recordRereview(loaded.record.entries, { waivedIds: legacyIds }, { origin: "command", sessionID: "s1", commandDigest: "d" }, AT)
  const k = currentK(entries)
  const d = derive(entries, "FOUND")
  // the migrated counterexample stands open (the old world had no resolution concept):
  // CONTESTED, not PROBABLE — and the waived legacy no longer blocks via condition 7
  assert.equal(d.status, "CONTESTED")
  assert.ok(d.missing.some((m) => m.includes("unresolved counterexample")))
  assert.ok(!d.missing.some((m) => m.includes("condition 7")))
})

test("A10: confirmation required for storage-without-file cases, even on request", async (t) => {
  const fx = fixture(t)
  const report = await migrateLegacy({ ...fx, legacyState, confirmMissingFiles: true, now: () => Date.parse(AT) })
  assert.equal(report.migrated.some((m) => m.id === "case-20261203-lost01"), false)
  assert.equal(report.needsConfirmation[0].id, "case-20261203-lost01")
})

test("A10: the assembly never calls the migration (nothing migrates without the owner)", async (t) => {
  const src = readFileSync(join(import.meta.dirname, "../src/registration/index.js"), "utf8")
  assert.ok(!src.includes("migrat"), "registration/index.js must not reference the migration")
})
