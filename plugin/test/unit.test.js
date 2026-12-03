import test from "node:test"
import assert from "node:assert/strict"
import { migrate, initialState, makeDeps } from "../src/state.js"
import { renderCase, withWarning } from "../src/render.js"
import { readRules } from "../src/rules.js"
import { verdictGate, consentGuard, consumePending, streakAfter } from "../src/guards.js"

const blank = () => ({
  evidence: [], scientific: null, replications: [], peerReviews: [], consents: [], pendingActions: [],
})

test("migrate normalizes old partial state", () => {
  const s = migrate({ cases: { old: { question: "q" } } })
  assert.equal(s.schemaVersion, 1)
  assert.deepEqual(s.cases.old.evidence, [])
  assert.deepEqual(s.cases.old.peerReviews, [])
  assert.deepEqual(s.cases.old.consents, [])
  assert.deepEqual(s.cases.old.pendingActions, [])
  assert.equal(s.cases.old.truthType, "unknown")
})

test("migrate tolerates garbage", () => {
  const s = migrate(null)
  assert.deepEqual(s, initialState())
})

test("renderCase renders verdict downgrade", () => {
  const text = renderCase({ id: "case-x", question: "q", truthType: "factual", status: "verdict", evidence: [], verdict: { claim: "c", confidence: 0.5, status: "PROBABLE", downgradedFrom: "FOUND", missing: ["peer review"] }, falsifications: [] })
  assert.match(text, /downgradedFrom: FOUND/)
  assert.match(text, /missing: peer review/)
})

test("withWarning appends warning", () => {
  assert.match(withWarning("ok", "bad"), /WARNING: bad/)
})

test("readRules returns real rules", async () => {
  const text = await readRules()
  assert.match(text, /=== scoring.md ===/)
  assert.match(text, /=== playbooks.md ===/)
})

test("verdict gate downgrades FOUND, then PROBABLE without evidence", () => {
  const r = { ...blank() }
  const g = verdictGate(r, { status: "FOUND", confidence: 1 })
  assert.equal(g.status, "INSUFFICIENT")
  assert.equal(g.downgradedFrom, "FOUND")
  assert.match(g.missing.join(","), /evidence/)
})

test("verdict gate keeps FOUND when all gates pass", () => {
  const r = {
    ...blank(),
    evidence: [{ source: "file", ref: "x", claim: "c" }],
    scientific: { prediction: "IF x THEN y" },
    replications: [{ method: "m", result: "r" }],
    peerReviews: [{ reviewer: "truth-skeptic" }],
  }
  assert.equal(verdictGate(r, { status: "FOUND", confidence: 0.9 }).status, "FOUND")
})

test("verdict gate clamps confidence", () => {
  const r = { ...blank(), evidence: [{ ref: "x" }] }
  assert.equal(verdictGate(r, { status: "PROBABLE", confidence: 7 }).confidence, 1)
})

test("consent requires a matching pending token and action", () => {
  const r = { ...blank(), pendingActions: [{ token: "t1", action: "push branch" }] }
  assert.equal(consentGuard(r, { action: "push branch", token: "wrong" }).ok, false)
  assert.equal(consentGuard(r, { action: "push branch", token: "t1" }).ok, true)
  assert.equal(consentGuard(r, { action: "", token: "t1" }).ok, false)
  consumePending(r, { token: "t1" })
  assert.equal(r.pendingActions.length, 0)
  assert.equal(consentGuard(r, { action: "push branch", token: "t1" }).ok, false)
})

test("streak ignores external actions and resets on override", () => {
  const r = { ...blank(), consents: [] }
  assert.equal(streakAfter(3, r, "accept"), 4)
  r.consents.push({ decision: "approve" })
  assert.equal(streakAfter(3, r, "accept"), 3)
  assert.equal(streakAfter(3, r, "override"), 0)
})
test("makeDeps withLock serializes work and releases the advisory lock", async () => {
  const store = new Map()
  const ctx = {
    storage: {
      get: async (k) => store.get(k),
      set: async (k, v) => { store.set(k, v) },
      remove: async (k) => { store.delete(k) },
    },
    location: { directory: "/tmp" },
  }
  const deps = makeDeps(ctx, `truth:unit:${Date.now()}`)
  const order = []
  await Promise.all([
    deps.withLock(async () => { order.push(1); await Promise.resolve(); return "a" }),
    deps.withLock(async () => { order.push(2); return "b" }),
  ])
  assert.deepEqual(order, [1, 2])
  assert.equal((await deps.load()).schemaVersion, 1)
})
