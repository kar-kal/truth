// The case store: one directory per case, an append-only hashed journal, a per-case
// lock and a chain-head anchor kept outside the case file. Every append re-reads and
// verifies before it writes.
import { mkdir, readFile, writeFile, rename, readdir, rm, stat } from "node:fs/promises"
import { join } from "node:path"
import { createHash, randomBytes } from "node:crypto"
import { parseJournal, serializeJournal, JournalError } from "../core/journal.js"
import { genesisHash, rowHash } from "../core/chain.js"

export class CaseError extends Error {
  constructor(message, code = "CASE_ERROR") {
    super(message)
    this.name = "CaseError"
    this.code = code
  }
}

const CASE_ID = /^case-\d{8}-[a-z0-9]{6}$/
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

export function caseStore({ root, now = () => Date.now(), lock = {} }) {
  const casesDir = join(root, "cases")
  const anchorsDir = join(root, "anchors")
  const lockOptions = {
    leaseMs: lock.leaseMs ?? 5000,
    waitMs: lock.waitMs ?? 5000,
    pollMs: lock.pollMs ?? 25,
  }

  const dirOf = (id) => {
    if (!CASE_ID.test(id)) throw new CaseError("invalid case id: " + id, "INVALID_CASE_ID")
    return join(casesDir, id)
  }
  const fileOf = (id) => join(dirOf(id), "ledger.jsonl")
  const anchorOf = (id) => join(anchorsDir, id + ".json")

  async function ensureDirs() {
    await mkdir(casesDir, { recursive: true })
    await mkdir(anchorsDir, { recursive: true })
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
        }
      } catch (error) {
        if (error?.code !== "EEXIST") throw error
        let meta = null
        try {
          meta = JSON.parse(await readFile(join(lockPath, "meta.json"), "utf8"))
        } catch { /* an unreadable lock is stale */ }
        if (!meta || now() > (meta.leaseUntil ?? 0) + lockOptions.pollMs) {
          await rm(lockPath, { recursive: true, force: true }).catch(() => {})
          continue
        }
        if (now() > deadline) throw new CaseError("the case ledger is busy; nothing was written", "BUSY")
        await delay(lockOptions.pollMs)
      }
    }
  }

  async function withLock(name, owner, fn) {
    await ensureDirs()
    const gate = await acquire(join(casesDir, "." + name + ".lock"), owner)
    try {
      return await fn()
    } finally {
      await gate.release()
    }
  }

  async function read(id) {
    let text
    try {
      text = await readFile(fileOf(id), "utf8")
    } catch (error) {
      if (error?.code === "ENOENT") return null
      throw error
    }
    let parsed
    try {
      parsed = parseJournal(text)
    } catch (error) {
      if (error instanceof JournalError) throw new CaseError("case " + id + ": " + error.message, error.code)
      throw error
    }
    let anchor = null
    try {
      anchor = JSON.parse(await readFile(anchorOf(id), "utf8"))
    } catch { anchor = null }
    let state = "match"
    if (!parsed.chain.ok) state = "broken"
    else if (!anchor) state = "none"
    else if (anchor.head !== parsed.chain.head || anchor.count !== parsed.entries.length) state = "mismatch"
    return {
      id,
      header: parsed.header,
      rows: parsed.rows,
      entries: parsed.entries,
      chain: { ok: parsed.chain.ok, brokenAt: parsed.chain.brokenAt, head: parsed.chain.head, count: parsed.entries.length, state, anchor },
      file: fileOf(id),
      dir: dirOf(id),
    }
  }

  async function save(loaded) {
    const text = serializeJournal(loaded.header, loaded.rows)
    const tmp = join(loaded.dir, ".ledger.tmp-" + process.pid + "-" + randomBytes(4).toString("hex"))
    await writeFile(tmp, text, { mode: 0o600 })
    await rename(tmp, loaded.file)
    await writeFile(anchorOf(loaded.id), JSON.stringify({ head: loaded.chain.head, count: loaded.entries.length }) + "\n", { mode: 0o600 })
  }

  function rowsFrom(header, entries) {
    let previous = genesisHash(header)
    return entries.map((entry) => {
      const row = { e: entry, h: rowHash(entry, previous) }
      previous = row.h
      return row
    })
  }

  function assertAppendOnly(previous, next) {
    if (!Array.isArray(next) || next.length < previous.length) throw new CaseError("ledger mutation must append, not replace", "LEDGER_INVALID")
    for (let index = 0; index < previous.length; index += 1) {
      if (JSON.stringify(previous[index]) !== JSON.stringify(next[index])) {
        throw new CaseError("ledger mutation changed entry " + previous[index].id + "; append-only", "LEDGER_INVALID")
      }
    }
  }

  async function listCaseIds() {
    let names
    try {
      names = await readdir(casesDir, { withFileTypes: true })
    } catch { return [] }
    return names
      .filter((entry) => entry.isDirectory() && CASE_ID.test(entry.name))
      .map((entry) => entry.name)
      .sort()
  }

  async function create(question) {
    return withLock(".create", "create", async () => {
      const date = new Date(now())
      const pad = (value) => String(value).padStart(2, "0")
      const prefix = "case-" + date.getUTCFullYear() + pad(date.getUTCMonth() + 1) + pad(date.getUTCDate()) + "-"
      const existing = new Set(await listCaseIds())
      let id = null
      for (let attempt = 0; attempt < 8 && !id; attempt += 1) {
        const candidate = prefix + randomBytes(3).toString("hex")
        if (!existing.has(candidate)) id = candidate
      }
      if (!id) throw new CaseError("could not mint a fresh case id", "CASE_MINT")
      const header = { id, question: String(question).trim(), createdAt: new Date(now()).toISOString() }
      await mkdir(dirOf(id), { recursive: true })
      const loaded = {
        id, header, rows: [], entries: [],
        chain: { ok: true, brokenAt: null, head: genesisHash(header), count: 0, state: "match", anchor: null },
        file: fileOf(id), dir: dirOf(id),
      }
      await save(loaded)
      return loaded
    })
  }

  // One append path: re-read, verify, apply the pure builder, assert append-only, save.
  async function append(id, owner, build, { allowMismatch = false } = {}) {
    return withLock(id, owner, async () => {
      const loaded = await read(id)
      if (!loaded) throw new CaseError("unknown case: " + id, "UNKNOWN_CASE")
      if (loaded.chain.state === "broken") {
        throw new CaseError("the ledger is internally broken at row " + loaded.chain.brokenAt + "; restore it from evidence instead of rewriting it", "CHAIN_BROKEN")
      }
      if (!allowMismatch && loaded.chain.state !== "match") {
        throw new CaseError("the ledger does not match its anchor (" + loaded.chain.state + "); a human reanchor must heal it first", "CHAIN_MISMATCH")
      }
      const next = await build(loaded.entries, loaded)
      assertAppendOnly(loaded.entries, next)
      const rows = rowsFrom(loaded.header, next)
      const updated = {
        ...loaded,
        entries: next,
        rows,
        chain: {
          ...loaded.chain,
          ok: true,
          brokenAt: null,
          head: rows.length ? rows[rows.length - 1].h : genesisHash(loaded.header),
          count: next.length,
          state: "match",
        },
      }
      await save(updated)
      return updated
    })
  }

  async function writeBlob(id, content) {
    const buffer = Buffer.isBuffer(content) ? content : Buffer.from(String(content))
    const hash = createHash("sha256").update(buffer).digest("hex")
    const blobDir = join(dirOf(id), "blobs")
    await mkdir(blobDir, { recursive: true })
    const path = join(blobDir, hash)
    try {
      await stat(path)
    } catch {
      await writeFile(path, buffer, { mode: 0o600 })
    }
    return { sha256: hash, ref: "blobs/" + hash }
  }

  async function readBlob(id, ref) {
    if (!/^blobs\/[0-9a-f]{64}$/.test(ref)) throw new CaseError("invalid blob ref: " + ref, "INVALID_BLOB")
    return readFile(join(dirOf(id), ref))
  }

  return { root, casesDir, create, read, append, writeBlob, readBlob, listCaseIds, fileOf }
}