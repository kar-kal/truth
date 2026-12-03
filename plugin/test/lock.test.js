import test from "node:test"
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { resolveConfig } from "../src/config.js"
import { makeDeps } from "../src/state.js"

const fakeCtx = (directory) => ({
  storage: { get: async () => undefined, set: async () => {}, remove: async () => {} },
  location: { directory },
})
const lockFile = (key) => join(tmpdir(), "truth-locks", `${createHash("sha256").update(key).digest("hex")}.lock`)
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const uniqueKey = () => `truth:test:${Date.now()}:${Math.random()}`

async function scratch(t) {
  const dir = await mkdtemp(join(tmpdir(), "truth-lock-"))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return dir
}

test("two independent instances never run their critical sections at the same time", async (t) => {
  const dir = await scratch(t)
  const key = uniqueKey()
  const a = makeDeps(fakeCtx(dir), key)
  const b = makeDeps(fakeCtx(dir), key) // a separate queue stands in for a second process
  const events = []
  await Promise.all([
    a.withLock(async () => { events.push("a:start"); await sleep(150); events.push("a:end") }),
    (async () => {
      await sleep(20)
      await b.withLock(async () => { events.push("b:start"); await sleep(20); events.push("b:end") })
    })(),
  ])
  assert.deepEqual(events, ["a:start", "a:end", "b:start", "b:end"])
})

test("a held lock is renewed, so a long critical section keeps it", async (t) => {
  const dir = await scratch(t)
  const key = uniqueKey()
  const deps = makeDeps(fakeCtx(dir), key, resolveConfig({ lock: { leaseMs: 200, pollMs: 20 } }))
  let observed
  await deps.withLock(async () => {
    await sleep(260) // longer than one lease
    observed = JSON.parse(await readFile(lockFile(key), "utf8"))
  })
  assert.ok(observed.until > Date.now(), "the lease should still be in the future after a hold longer than the lease")
  assert.ok(observed.until <= Date.now() + 200, "and never further ahead than one lease")
  await assert.rejects(readFile(lockFile(key)), "the lock is released afterwards")
})

test("a lock abandoned with an expired lease is taken over at once", async (t) => {
  const dir = await scratch(t)
  const key = uniqueKey()
  await mkdir(join(tmpdir(), "truth-locks"), { recursive: true })
  await writeFile(lockFile(key), JSON.stringify({ owner: "ghost", until: Date.now() - 1 }))
  const deps = makeDeps(fakeCtx(dir), key, resolveConfig({ lock: { leaseMs: 200, pollMs: 20 } }))
  const started = Date.now()
  let ran = false
  await deps.withLock(async () => { ran = true })
  assert.equal(ran, true)
  assert.ok(Date.now() - started < 150, "an expired lease must not be waited for")
})

test("waitMs bounds how long a contender waits on a live lock", async (t) => {
  const dir = await scratch(t)
  const key = uniqueKey()
  const config = resolveConfig({ lock: { leaseMs: 200, pollMs: 20, waitMs: 120 } })
  const holder = makeDeps(fakeCtx(dir), key, config)
  const contender = makeDeps(fakeCtx(dir), key, config)
  let release
  const holding = holder.withLock(() => new Promise((resolve) => { release = resolve }))
  await sleep(30) // the holder has the lock and keeps renewing it
  const started = Date.now()
  let ran = false
  await contender.withLock(async () => { ran = true })
  const waited = Date.now() - started
  release()
  await holding
  assert.equal(ran, true)
  assert.ok(waited >= 100, `the contender should wait about waitMs; it waited ${waited}ms`)
})

test("case files are written whole, with no temporary file left behind", async (t) => {
  const dir = await scratch(t)
  const deps = makeDeps(fakeCtx(dir), uniqueKey())
  const record = { id: "case-20261204-abcde", question: "q", evidence: [], falsifications: [] }
  assert.equal(await deps.writeCase(record.id, record), null)
  assert.match(await readFile(deps.caseFile(record.id), "utf8"), /^# case-20261204-abcde\n/)
  assert.deepEqual((await readdir(join(dir, ".opencode", "cases"))).filter((name) => name.includes(".tmp")), [])
})

test("an unwritable cases directory is reported, never silently ignored", async (t) => {
  const dir = await scratch(t)
  const blocker = join(dir, "blocker")
  await writeFile(blocker, "not a directory")
  const deps = makeDeps(fakeCtx(dir), uniqueKey(), resolveConfig({ casesDir: join(blocker, "cases") }))
  const warning = await deps.writeCase("case-20261204-abcde", { id: "case-20261204-abcde" })
  assert.match(warning, /^case file write failed for case-20261204-abcde: /)
})

test("a relative casesDir is taken relative to the location, not to the working directory", async (t) => {
  const dir = await scratch(t)
  const deps = makeDeps(fakeCtx(dir), uniqueKey(), resolveConfig({ casesDir: "ledger/cases" }))
  assert.equal(deps.caseFile("case-20261204-abcde"), join(dir, "ledger", "cases", "case-20261204-abcde.md"))
})

test("a new id never collides with a case in the ledger or a file already on disk", async (t) => {
  const dir = await scratch(t)
  const deps = makeDeps(fakeCtx(dir), uniqueKey())
  const realRandom = Math.random
  t.after(() => { Math.random = realRandom })
  Math.random = () => 0.123
  const taken = deps.newId({ cases: {} })
  let calls = 0
  Math.random = () => (calls++ === 0 ? 0.123 : 0.456)
  assert.notEqual(deps.newId({ cases: { [taken]: {} } }), taken, "ledger collision")
  calls = 0
  await mkdir(join(dir, ".opencode", "cases"), { recursive: true })
  await writeFile(deps.caseFile(taken), "# written by another ledger\n")
  assert.notEqual(deps.newId({ cases: {} }), taken, "file on disk")
  assert.match(await readFile(deps.caseFile(taken), "utf8"), /another ledger/, "the other ledger's file is untouched")
})