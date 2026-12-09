import test from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, readFile, utimes, writeFile, unlink, rm } from "node:fs/promises"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { execFile } from "node:child_process"
import { caseStore, gitHeadStore } from "../src/store/casestore.js"
import { addClaim, addCommand, addObservation } from "../src/core/ledger.js"
import { parseJournal, serializeJournal } from "../src/core/journal.js"
import { genesisHash, rowHash } from "../src/core/chain.js"

const at = "2026-12-06T00:00:00.000Z"
const check = { id: "c1", type: "file-exists", path: "README.md" }
const makeClaim = (claim = "original") => (entries) => addClaim(entries, { claim, checks: [check], origin: "human" }, at)

async function rmTree(dir) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      await rm(dir, { recursive: true, force: true })
      return
    } catch (error) {
      if (attempt === 2) throw error
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
  }
}

async function withStore(fn) {
  const dir = await mkdtemp(join(tmpdir(), "truth-store-"))
  try {
    return await fn(caseStore({ root: join(dir, ".truth") }))
  } finally {
    await rmTree(dir)
  }
}

test("a case persists: create, append, reload from disk", () => withStore(async (store) => {
  const created = await store.create("does it persist?")
  assert.match(created.id, /^case-\d{8}-[a-z0-9]{6}$/)
  await store.append(created.id, "test", makeClaim())
  const reloaded = await store.read(created.id)
  assert.equal(reloaded.entries.length, 1)
  assert.equal(reloaded.chain.state, "match")
  assert.equal(reloaded.chain.count, 1)
}))

test("concurrent appends serialize under the per-case lock", () => withStore(async (store) => {
  const { id } = await store.create("concurrent")
  await Promise.all([1, 2, 3, 4, 5].map((n) => store.append(id, "writer-" + n, makeClaim("claim " + n))))
  const loaded = await store.read(id)
  assert.equal(loaded.entries.length, 5)
  assert.equal(loaded.chain.ok, true)
  assert.equal(loaded.chain.state, "match")
}))

test("an edited ledger is broken and cannot be appended to", () => withStore(async (store) => {
  const { id } = await store.create("tamper")
  await store.append(id, "test", makeClaim())
  const file = store.fileOf(id)
  const text = await readFile(file, "utf8")
  await writeFile(file, text.replace("original", "edited"))
  const loaded = await store.read(id)
  assert.equal(loaded.chain.state, "broken")
  await assert.rejects(() => store.append(id, "test", makeClaim("next")), /broken/)
}))

test("a missing or edited anchor is a mismatch: append refuses until a human reanchors", () => withStore(async (store) => {
  const { id } = await store.create("anchor")
  await store.append(id, "test", makeClaim())
  const anchorFile = join(store.root, "anchors", id + ".json")
  await unlink(anchorFile)
  assert.equal((await store.read(id)).chain.state, "none")
  await assert.rejects(() => store.append(id, "test", makeClaim("next")), /anchor/)
  await store.append(id, "human", (entries) => addCommand(entries, { command: "reanchor", reason: "the anchor was lost" }, at), { allowMismatch: true })
  assert.equal((await store.read(id)).chain.state, "match")
}))

test("blobs are content addressed and refs are validated", () => withStore(async (store) => {
  const { id } = await store.create("blobs")
  const first = await store.writeBlob(id, "hello")
  const second = await store.writeBlob(id, "hello")
  const other = await store.writeBlob(id, "world")
  assert.equal(first.ref, second.ref)
  assert.notEqual(first.ref, other.ref)
  assert.equal((await store.readBlob(id, first.ref)).toString(), "hello")
  await assert.rejects(() => store.readBlob(id, "../etc/passwd"), /invalid blob ref/)
}))
const git = (dir, ...args) => new Promise((resolve, reject) => {
  execFile("git", ["-C", dir, ...args], (error, stdout) => (error ? reject(error) : resolve(stdout)))
})

test("the git anchor lives outside the case file and detects a rewritten ledger", async () => {
  const dir = await mkdtemp(join(tmpdir(), "truth-git-"))
  try {
    await git(dir, "init", "-q")
    const store = caseStore({ root: join(dir, ".truth"), headStore: gitHeadStore({ repo: dir }) })
    const { id } = await store.create("git anchor")
    await store.append(id, "test", makeClaim())
    assert.equal((await store.read(id)).chain.state, "match")
    const ref = (await git(dir, "rev-parse", "refs/truth/anchors/" + id)).trim()
    assert.match(ref, /^[0-9a-f]{40,64}$/)

    // Rewrite the ledger with a recomputed internal chain: the anchor still disagrees.
    const file = store.fileOf(id)
    const parsed = parseJournal(await readFile(file, "utf8"))
    const entries = parsed.entries.map((entry) => (entry.kind === "claim" ? { ...entry, claim: "edited" } : entry))
    let previous = genesisHash(parsed.header)
    const rows = entries.map((entry) => {
      const hash = rowHash(entry, previous)
      previous = hash
      return { e: entry, h: hash }
    })
    await writeFile(file, serializeJournal(parsed.header, rows))
    const rewritten = await store.read(id)
    assert.equal(rewritten.chain.ok, true)
    assert.equal(rewritten.chain.state, "mismatch")
    await assert.rejects(() => store.append(id, "test", makeClaim("next")), /anchor/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test("a slow append keeps its lock past the lease via heartbeat", async () => {
  const dir = await mkdtemp(join(tmpdir(), "truth-store-lock-"))
  try {
    const store = caseStore({ root: join(dir, ".truth"), lock: { leaseMs: 80, waitMs: 3000, pollMs: 10 } })
    const { id } = await store.create("slow lock")
    await store.append(id, "test", makeClaim())
    const slow = store.append(id, "slow", (entries) => new Promise((resolve) => {
      setTimeout(() => resolve(makeClaim("slow claim")(entries)), 300)
    }))
    const next = store.append(id, "next", makeClaim("next claim"))
    await Promise.all([slow, next])
    const loaded = await store.read(id)
    assert.equal(loaded.entries.length, 3)
    assert.equal(loaded.chain.ok, true)
    assert.equal(loaded.chain.state, "match")
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test("verifyBlobs reports corrupt and missing evidence blobs", () => withStore(async (store) => {
  const { id } = await store.create("blob verify")
  const blob = await store.writeBlob(id, "evidence")
  await store.append(id, "test", (entries) => {
    const claimedEntries = makeClaim()(entries)
    return addObservation(claimedEntries, { checkId: "c1", ok: true, detail: "ran", outputSha256: "a".repeat(64), blob: blob.ref }, at)
  })
  assert.deepEqual(await store.verifyBlobs(id), { ok: true, problems: [] })
  const blobFile = join(store.root, "cases", id, "blobs", blob.sha256)
  await writeFile(blobFile, "tampered")
  let result = await store.verifyBlobs(id)
  assert.equal(result.ok, false)
  assert.deepEqual(result.problems, [{ id: "O1", ref: blob.ref, problem: "corrupt" }])
  await unlink(blobFile)
  result = await store.verifyBlobs(id)
  assert.deepEqual(result.problems, [{ id: "O1", ref: blob.ref, problem: "missing" }])
}))

test("orphan blobs are listed and pruned past the grace age only", () => withStore(async (store) => {
  const { id } = await store.create("orphans")
  const referenced = await store.writeBlob(id, "evidence")
  const orphan = await store.writeBlob(id, "never committed")
  await store.append(id, "test", (entries) => {
    const claimedEntries = makeClaim()(entries)
    return addObservation(claimedEntries, { checkId: "c1", ok: true, detail: "ran", outputSha256: "a".repeat(64), blob: referenced.ref }, at)
  })
  assert.deepEqual(await store.listOrphanBlobs(id), [orphan.ref])
  assert.deepEqual(await store.pruneOrphanBlobs(id), { pruned: 0, kept: 1 })
  const orphanFile = join(store.root, "cases", id, "blobs", orphan.sha256)
  const old = new Date(Date.now() - 7_200_000)
  await utimes(orphanFile, old, old)
  assert.deepEqual(await store.pruneOrphanBlobs(id), { pruned: 1, kept: 0 })
  await assert.rejects(() => store.readBlob(id, orphan.ref))
  assert.equal((await store.readBlob(id, referenced.ref)).toString(), "evidence")
  assert.deepEqual(await store.listOrphanBlobs(id), [])
}))

test("writeBlob repairs a partial file left at the final path", () => withStore(async (store) => {
  const { id } = await store.create("blob repair")
  const blob = await store.writeBlob(id, "complete evidence")
  const path = join(store.root, "cases", id, "blobs", blob.sha256)
  await writeFile(path, "partial")
  assert.equal((await store.readBlob(id, blob.ref)).toString(), "partial")
  await store.writeBlob(id, "complete evidence")
  assert.equal((await store.readBlob(id, blob.ref)).toString(), "complete evidence")
}))
