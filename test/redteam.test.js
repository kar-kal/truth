import test from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { caseStore } from "../src/store/casestore.js"
import { addClaim, addObservation, addReview } from "../src/core/ledger.js"
import { project } from "../src/core/projection.js"
import { derive } from "../src/core/policy.js"

const at = "2026-12-06T00:00:00.000Z"
const check = { id: "c1", type: "file-exists", path: "README.md" }
const claim = (entries) => addClaim(entries, { claim: "x", checks: [check], origin: "human" }, at)
const observe = (entries, hash = "a".repeat(64)) =>
  addObservation(entries, { checkId: "c1", ok: true, detail: "looked fine", outputSha256: hash }, at)

test("a status cannot be smuggled into a claim", () => {
  const entries = addClaim([], { claim: "x", checks: [check], origin: "human", status: "VERIFIED" }, at)
  assert.equal(Object.hasOwn(entries[0], "status"), false)
})

test("a review cannot exist without a claim", () => {
  assert.throws(() => addReview([], { reviewer: "skeptic", verdict: "support", note: "x" }, at), /no claim/)
})

test("an observation cannot exist without a claim", () => {
  assert.throws(() => addObservation([], { checkId: "c1", ok: true, detail: "x" }, at), /no claim/)
})

test("a chain that does not match its anchor cannot reach VERIFIED", async () => {
  const dir = await mkdtemp(join(tmpdir(), "truth-red-"))
  try {
    const store = caseStore({ root: join(dir, ".truth") })
    const { id } = await store.create("anchor cap")
    await store.append(id, "test", claim)
    await store.append(id, "test", (entries) => observe(entries))
    let loaded = await store.append(id, "test", (entries) => observe(entries))
    assert.equal(derive(project(loaded.entries), { chainState: loaded.chain.state }).status, "VERIFIED")

    // The content is intact but the anchor is wrong: a rewrite must not pass silently.
    await writeFile(join(store.root, "anchors", id + ".json"), JSON.stringify({ head: "0".repeat(64), count: 3 }))
    loaded = await store.read(id)
    assert.equal(loaded.chain.state, "mismatch")
    const capped = derive(project(loaded.entries), { chainState: loaded.chain.state })
    assert.equal(capped.status, "PROBABLE")
    assert.equal(capped.cappedByChain, true)
    await assert.rejects(() => store.append(id, "test", (entries) => observe(entries)), /anchor/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})