// The case store: one file per case, an append-only journal, a per-case lock and a
// chain-head anchor kept outside the file. Every write re-reads and verifies before it
// appends, so an edit made outside this module is detected rather than absorbed.
import { mkdir, readFile, writeFile, rename, readdir, rm, stat } from "node:fs/promises"
import { join, dirname } from "node:path"
import { randomBytes } from "node:crypto"
import { parseJournal, serializeJournal, JournalError } from "../core/journal.js"
import { genesisHash, rowHash } from "../core/chain.js"
import { addCommand, assertOverrulable, assertRollbackTarget, assertWaivable } from "../core/ledger.js"
import { project } from "../core/projection.js"

export class CaseError extends Error {
  constructor(message, code) {
    super(message)
    this.name = "CaseError"
    this.code = code ?? "CASE_ERROR"
  }
}

const CASE_ID = /^case-\d{8}-[a-z0-9]+$/
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

export function caseStore({ casesDir, headStore, now = () => Date.now(), lock = {} }) {
  const lockOptions = {
    leaseMs: lock.leaseMs ?? 5000,
    waitMs: lock.waitMs ?? 5000,
    pollMs: lock.pollMs ?? 50,
  }
  const fileOf = (id) => {
    if (!CASE_ID.test(id)) throw new CaseError("invalid case id: " + id, "INVALID_CASE_ID")
    return join(casesDir, id + ".md")
  }
  const ensureDir = async () => { await mkdir(casesDir, { recursive: true }); await mkdir(join(casesDir, ".anchors"), { recursive: true }).catch(() => {}) }

  async function reapLocks() {
    let names
    try { names = await readdir(casesDir) } catch { return }
    const nowMs = now()
    for (const name of names) {
      if (!name.endsWith(".lock")) continue
      const path = join(casesDir, name)
      let meta = null
      try { meta = JSON.parse(await readFile(join(path, "meta.json"), "utf8")) } catch { /* unreadable lock is stale */ }
      let age = Infinity
      try { age = nowMs - (await stat(path)).mtimeMs } catch { continue }
      if (!meta || nowMs > (meta.leaseUntil ?? 0) || age > lockOptions.leaseMs * 6) {
        await rm(path, { recursive: true, force: true }).catch(() => {})
      }
    }
  }

  async function acquire(lockPath, owner) {
    const deadline = now() + lockOptions.waitMs
    while (true) {
      try {
        await mkdir(lockPath)
        const meta = { owner, pid: process.pid, leaseUntil: now() + lockOptions.leaseMs }
        await writeFile(join(lockPath, "meta.json"), JSON.stringify(meta), { mode: 0o600 })
        let released = false
        return {
          release: async () => {
            if (released) return
            released = true
            await rm(lockPath, { recursive: true, force: true }).catch(() => {})
          },
          meta,
        }
      } catch (error) {
        if (error?.code !== "EEXIST") throw error
        let meta = null
        try { meta = JSON.parse(await readFile(join(lockPath, "meta.json"), "utf8")) } catch { /* stale */ }
        if (!meta || now() > (meta.leaseUntil ?? 0) + lockOptions.pollMs) {
          await rm(lockPath, { recursive: true, force: true }).catch(() => {})
          continue
        }
        if (now() > deadline) throw new CaseError("the case ledger is busy (LedgerBusy); nothing was written.", "BUSY")
        await delay(lockOptions.pollMs)
      }
    }
  }

  async function withLock(name, owner, fn) {
    await ensureDir()
    await reapLocks()
    const gate = await acquire(join(casesDir, name + ".lock"), owner)
    try { return await fn() } finally { await gate.release() }
  }

  async function readRaw(id) {
    let text
    try { text = await readFile(fileOf(id), "utf8") } catch (error) {
      if (error?.code === "ENOENT") return null
      throw error
    }
    if (!text.trimStart().startsWith("{")) throw new CaseError("case " + id + " is a legacy case file", "CASE_LEGACY")
    let parsed
    try { parsed = parseJournal(text) } catch (error) {
      if (error instanceof JournalError && error.code === "CASE_LEGACY") throw new CaseError("case " + id + " is a legacy case file", "CASE_LEGACY")
      throw new CaseError("case " + id + " is malformed: " + error.message, error.code === "CASE_MALFORMED" ? "CASE_MALFORMED" : "CASE_MALFORMED")
    }
    const anchor = await headStore.get(id)
    let state = "match"
    if (!parsed.chain.ok) state = "broken"
    else if (!anchor) state = "none"
    else if (anchor.head !== parsed.chain.head || anchor.count !== parsed.entries.length) state = "mismatch"
    return {
      id, header: parsed.header, rows: parsed.rows, entries: parsed.entries,
      chain: {
        ok: parsed.chain.ok, brokenAt: parsed.chain.brokenAt, head: parsed.chain.head,
        count: parsed.entries.length, state,
        anchor: anchor ?? null,
      },
      file: fileOf(id),
    }
  }

  async function read(id) { return readRaw(id) }

  async function save(loaded) {
    const text = serializeJournal(loaded.header, loaded.rows)
    const tmp = join(dirname(loaded.file), "." + loaded.id + ".tmp-" + process.pid + "-" + randomBytes(4).toString("hex"))
    await writeFile(tmp, text, { mode: 0o600 })
    await rename(tmp, loaded.file)
    await headStore.set(loaded.id, { head: loaded.chain.head, count: loaded.entries.length })
  }

  async function assertAppendOnly(previous, next) {
    if (!Array.isArray(next) || next.length < previous.length) throw new CaseError("ledger mutation must append, not replace", "LEDGER_INVALID")
    for (let index = 0; index < previous.length; index += 1) {
      if (JSON.stringify(previous[index]) !== JSON.stringify(next[index])) {
        throw new CaseError("ledger mutation changed entry " + previous[index].id + "; append-only", "LEDGER_INVALID")
      }
    }
  }

  function rowsFrom(header, entries) {
    let previous = genesisHash(header)
    return entries.map((entry) => {
      const row = { e: entry, h: rowHash(entry, previous) }
      previous = row.h
      return row
    })
  }

  async function create(question) {
    return withLock(".create", "create", async () => {
      const existing = new Set(await listCaseIds())
      const date = new Date(now())
      const pad = (value) => String(value).padStart(2, "0")
      const prefix = "case-" + date.getUTCFullYear() + pad(date.getUTCMonth() + 1) + pad(date.getUTCDate()) + "-"
      let id = null
      for (let attempt = 0; attempt < 8; attempt += 1) {
        const candidate = prefix + randomBytes(3).toString("hex")
        if (!existing.has(candidate)) { id = candidate; break }
      }
      if (!id) throw new CaseError("could not mint a fresh case id", "CASE_MINT")
      const header = { id, question: String(question).trim(), createdAt: new Date(now()).toISOString() }
      const loaded = { id, header, rows: [], entries: [], chain: { ok: true, head: genesisHash(header), count: 0, state: "match" }, file: fileOf(id) }
      await save(loaded)
      return loaded
    })
  }

  async function mutate(id, owner, build) {
    return withLock(id, owner, async () => {
      const loaded = await readRaw(id)
      if (!loaded) throw new CaseError("Unknown case: " + id, "UNKNOWN_CASE")
      if (loaded.chain.state === "broken") throw new CaseError("the case ledger is internally broken at row " + loaded.chain.brokenAt + "; restore it from evidence instead of rewriting it", "CHAIN_BROKEN")
      if (loaded.chain.state !== "match") throw new CaseError("the case ledger changed outside the write path (" + loaded.chain.state + "); a human /case reanchor or /case rereview must heal it first", "CHAIN_MISMATCH")
      const next = await build(loaded.entries, loaded)
      await assertAppendOnly(loaded.entries, next)
      const rows = rowsFrom(loaded.header, next)
      const updated = { ...loaded, entries: next, rows, chain: { ...loaded.chain, head: rows.length ? rows[rows.length - 1].h : genesisHash(loaded.header), count: next.length, state: "match" } }
      await save(updated)
      return updated
    })
  }

  async function reanchor(id, provenance, at) {
    return withLock(id, "reanchor", async () => {
      const loaded = await readRaw(id)
      if (!loaded) throw new CaseError("Unknown case: " + id, "UNKNOWN_CASE")
      if (loaded.chain.state === "broken") throw new CaseError("the case ledger is internally broken at row " + loaded.chain.brokenAt + "; re-anchoring would hide tampering", "CHAIN_BROKEN")
      const next = addCommand(loaded.entries, "reanchor", {}, provenance, at)
      const rows = rowsFrom(loaded.header, next)
      const updated = { ...loaded, entries: next, rows, chain: { ...loaded.chain, ok: true, brokenAt: null, head: rows[rows.length - 1].h, count: next.length, state: "match" } }
      await save(updated)
      return updated
    })
  }

  async function command(id, name, fields, provenance, at) {
    return mutate(id, "command:" + name, (entries) => addCommand(entries, name, fields, provenance, at))
  }

  async function rereview(id, provenance, at) {
    return withLock(id, "rereview", async () => {
      const loaded = await readRaw(id)
      if (!loaded) throw new CaseError("Unknown case: " + id, "UNKNOWN_CASE")
      if (loaded.chain.state === "broken") throw new CaseError("the case ledger is internally broken at row " + loaded.chain.brokenAt + "; restore it instead of re-anchoring", "CHAIN_BROKEN")
      const projection = project(loaded.entries)
      const waivedIds = projection.openUnverified.map((entry) => entry.id)
      const next = addCommand(loaded.entries, "rereview", { waivedIds }, provenance, at)
      const rows = rowsFrom(loaded.header, next)
      const updated = { ...loaded, entries: next, rows, chain: { ...loaded.chain, ok: true, brokenAt: null, head: rows[rows.length - 1].h, count: next.length, state: "match" } }
      await save(updated)
      return { ...updated, waivedIds }
    })
  }

  async function waive(id, ids, provenance, at) {
    return withLock(id, "waive", async () => {
      const loaded = await readRaw(id)
      if (!loaded) throw new CaseError("Unknown case: " + id, "UNKNOWN_CASE")
      if (loaded.chain.state !== "match") throw new CaseError("the case ledger changed outside the write path; heal it with /case reanchor first", "CHAIN_MISMATCH")
      assertWaivable(loaded.entries, ids)
      const next = addCommand(loaded.entries, "waive", { waivedIds: ids }, provenance, at)
      const rows = rowsFrom(loaded.header, next)
      const updated = { ...loaded, entries: next, rows, chain: { ...loaded.chain, head: rows[rows.length - 1].h, count: next.length } }
      await save(updated)
      return updated
    })
  }

  async function overrule(id, reviewId, reason, provenance, at) {
    return withLock(id, "overrule", async () => {
      const loaded = await readRaw(id)
      if (!loaded) throw new CaseError("Unknown case: " + id, "UNKNOWN_CASE")
      if (loaded.chain.state !== "match") throw new CaseError("the case ledger changed outside the write path; heal it with /case reanchor first", "CHAIN_MISMATCH")
      assertOverrulable(loaded.entries, reviewId)
      const next = addCommand(loaded.entries, "overrule", { reviewId, reason }, provenance, at)
      const rows = rowsFrom(loaded.header, next)
      const updated = { ...loaded, entries: next, rows, chain: { ...loaded.chain, head: rows[rows.length - 1].h, count: next.length } }
      await save(updated)
      return updated
    })
  }

  async function rollback(id, verdictId, provenance, at) {
    return withLock(id, "rollback", async () => {
      const loaded = await readRaw(id)
      if (!loaded) throw new CaseError("Unknown case: " + id, "UNKNOWN_CASE")
      if (loaded.chain.state !== "match") throw new CaseError("the case ledger changed outside the write path; heal it with /case reanchor first", "CHAIN_MISMATCH")
      assertRollbackTarget(loaded.entries, verdictId)
      const next = addCommand(loaded.entries, "rollback", { verdictId }, provenance, at)
      const rows = rowsFrom(loaded.header, next)
      const updated = { ...loaded, entries: next, rows, chain: { ...loaded.chain, head: rows[rows.length - 1].h, count: next.length } }
      await save(updated)
      return updated
    })
  }

  async function listCaseIds() {
    let names
    try { names = await readdir(casesDir) } catch { return [] }
    return names.filter((name) => name.endsWith(".md")).map((name) => name.slice(0, -3)).filter((id) => CASE_ID.test(id)).sort()
  }

  return { casesDir, listCaseIds, create, read, mutate, reanchor, rereview, waive, overrule, rollback, command }
}

// A sidecar anchor store for environments without platform storage. It lives beside the
// cases so the head travels with the ledger; the API is the same get/set pair.
export function sidecarHeadStore(casesDir) {
  const anchors = join(casesDir, ".anchors")
  const fileOf = (id) => join(anchors, id + ".json")
  return {
    async get(id) {
      try { return JSON.parse(await readFile(fileOf(id), "utf8")) } catch { return null }
    },
    async set(id, value) {
      await mkdir(anchors, { recursive: true })
      const tmp = fileOf(id) + ".tmp-" + process.pid
      await writeFile(tmp, JSON.stringify(value), { mode: 0o600 })
      await rename(tmp, fileOf(id))
    },
  }
}
