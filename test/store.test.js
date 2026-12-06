import test from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, readFile, writeFile, unlink, rm } from "node:fs/promises"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { caseStore } from "../src/store/casestore.js"
import { addClaim, addCommand } from "../src/core/ledger.js"

const at = "2026-12-06T00:00:00.000Z"
const check = { id: "c1", type: "file-exists", path: "README.md" }
const makeClaim = (claim = "original") => (entries) => addClaim(entries, { claim, checks: [check], origin: "human" }, at)

async function withStore(fn) {
  const dir = await mkdtemp(join(tmpdir(), "truth-store-"))
  try {
    return await fn(caseStore({ root: join(dir, ".truth") }))
  } finally {
    await rm(dir, { recursive: true, force: true })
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
  await Promise.all([
    store.append(id, "a", makeClaim("one")),
    store.append(id, "b", makeClaim("two")),
  ])
  const loaded = await store.read(id)
  assert.equal(loaded.entries.length, 2)
  assert.equal(loaded.chain.ok, true)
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