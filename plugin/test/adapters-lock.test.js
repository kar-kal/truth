// A6: the advisory lock — claim with no empty window, explicit busy (fn never runs),
// release to successor, the expired-claim dance, renewal vs original expiry,
// commit-budget renewal, the displaced-writer lost-update guard, and the
// move-back-EEXIST branch. Real fs in a temp dir; short real timers.
import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, writeFileSync, readFileSync, readdirSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { acquireAdvisory, withLock, collectOrphans } from "../src/adapters/lock.js"

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const dir = mkdtempSync(join(tmpdir(), "a6-lock-"))
const lockPath = (name) => join(dir, name + ".lock")

test("acquisition creates the lease in place at once (no empty window)", async () => {
  const p = lockPath("t1")
  const lease = await acquireAdvisory(p, { owner: "A", leaseMs: 500, waitMs: 1, pollMs: 5 })
  assert.equal(lease.busy, undefined)
  const onDisk = JSON.parse(readFileSync(p, "utf8"))
  assert.equal(onDisk.owner, "A")
  assert.equal(onDisk.generation, 1)
  await lease.release()
})

test("a contender without wait gets an explicit LedgerBusy and its callback never runs", async () => {
  const p = lockPath("t2")
  const a = await acquireAdvisory(p, { owner: "A", leaseMs: 500, waitMs: 1, pollMs: 5 })
  let ran = false
  const r = await withLock(p, { owner: "B", leaseMs: 500, waitMs: 20, pollMs: 5 }, async () => { ran = true })
  assert.equal(r.ok, false)
  assert.equal(r.error, "LedgerBusy")
  assert.equal(ran, false)
  await a.release()
})

test("release lets the successor in immediately", async () => {
  const p = lockPath("t3")
  const a = await acquireAdvisory(p, { owner: "A", leaseMs: 5000, waitMs: 1, pollMs: 5 })
  await a.release()
  const b = await acquireAdvisory(p, { owner: "B", leaseMs: 5000, waitMs: 300, pollMs: 5 })
  assert.equal(b.busy, undefined)
  await b.release()
})

test("an expired lease is claimed through the dance; the new generation is custody+1", async () => {
  const p = lockPath("t4")
  const a = await acquireAdvisory(p, { owner: "A", leaseMs: 60, waitMs: 1, pollMs: 5 })
  const b = await acquireAdvisory(p, { owner: "B", leaseMs: 5000, waitMs: 800, pollMs: 10 })
  assert.equal(b.busy, undefined)
  const onDisk = JSON.parse(readFileSync(p, "utf8"))
  assert.equal(onDisk.owner, "B")
  assert.equal(onDisk.generation, 2)
  await b.release()
  await a.release().catch(() => {})
})

test("a renewed lease is not claimable at the original expiry; release then lets B in", async (t) => {
  const p = lockPath("t5")
  let clock = 0
  const a = await acquireAdvisory(p, { owner: "A", leaseMs: 60, waitMs: 0, pollMs: 5, now: () => clock })
  clock = 30
  await a.renew()                       // renewed until 90
  clock = 65                            // past the original expiry (60), before the renewal (90)
  const early = await acquireAdvisory(p, { owner: "B", leaseMs: 500, waitMs: 0, pollMs: 5, now: () => clock })
  assert.equal(early.busy, true)
  await a.release()
  clock = 95                            // past the renewed expiry too
  const b = await acquireAdvisory(p, { owner: "B", leaseMs: 500, waitMs: 0, pollMs: 5, now: () => clock })
  assert.equal(b.busy, undefined)
  await b.release()
})

test("commit check renews when the remaining lease is under the commit budget", async () => {
  const p = lockPath("t6")
  const a = await acquireAdvisory(p, { owner: "A", leaseMs: 120, waitMs: 1, pollMs: 5 })
  const before = a.until
  await sleep(40)
  const c = await a.checkCommit(100)
  assert.equal(c.ok, true)
  assert.ok(a.until > before)
  const onDisk = JSON.parse(readFileSync(p, "utf8"))
  assert.equal(onDisk.generation, 2)
  await a.release()
})

test("a displaced writer gets LedgerBusy at commit and cannot persist (lost-update guard)", async () => {
  const p = lockPath("t7")
  const store = { value: 0 }
  const a = await acquireAdvisory(p, { owner: "W1", leaseMs: 50, waitMs: 1, pollMs: 5 })
  const writer = (async () => {
    await sleep(120)
    let threw = null
    try {
      await a.commit(30, async () => { store.value = 1 })
    } catch (e) {
      threw = e
    }
    return threw
  })()
  const b = await acquireAdvisory(p, { owner: "W2", leaseMs: 5000, waitMs: 500, pollMs: 5 })
  assert.equal(b.busy, undefined)
  store.value = 2
  const threw = await writer
  assert.ok(threw, "commit must throw LedgerBusy for the displaced writer")
  assert.equal(threw.code, "LedgerBusy")
  assert.equal(store.value, 2)
  await b.release()
  await a.release().catch(() => {})
})

test("move-back EEXIST: the contender reports a spurious busy, the renewed holder is untouched", async () => {
  const p = lockPath("t8")
  const L0 = JSON.stringify({ owner: "C", generation: 3, until: Date.now() - 1000 })
  writeFileSync(p, L0)
  const fresh4 = JSON.stringify({ owner: "C", generation: 4, until: Date.now() + 5000 })
  const fresh5 = JSON.stringify({ owner: "C", generation: 5, until: Date.now() + 5000 })
  const acquired = await acquireAdvisory(p, {
    owner: "A", leaseMs: 500, waitMs: 120, pollMs: 10,
    hooks: {
      beforeRename: async () => { writeFileSync(p, fresh4) },
      afterRename: async () => { writeFileSync(p, fresh5) },
    },
  })
  assert.equal(acquired.busy, true)
  const onDisk = JSON.parse(readFileSync(p, "utf8"))
  assert.equal(onDisk.generation, 5)
  const leftovers = readdirSync(dir).filter((n) => n.startsWith("t8.lock.stale."))
  assert.equal(leftovers.length, 0)
})

test("collectOrphans reaps old droppings and nothing else", async () => {
  const p = lockPath("t9")
  writeFileSync(p + ".stale.old", "x")
  const old = new Date(Date.now() - 120000)
  const { utimesSync } = await import("node:fs")
  utimesSync(p + ".stale.old", old, old)
  writeFileSync(p + ".stale.fresh", "x")
  const n = await collectOrphans(p, 60000)
  assert.equal(n, 1)
  const left = readdirSync(dir).filter((nm) => nm.startsWith("t9.lock.stale."))
  assert.deepEqual(left, ["t9.lock.stale.fresh"])
})
