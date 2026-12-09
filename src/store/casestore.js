// The case store: one directory per case, an append-only hashed journal, a per-case
// lock and a chain-head anchor kept outside the case file. Every append re-reads and
// verifies before it writes.
import { mkdir, open, readFile, rename, readdir, rm, stat, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { createHash, randomBytes } from "node:crypto"
import { execFile } from "node:child_process"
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

async function fsyncDir(dir) {
  try {
    const handle = await open(dir, "r")
    try { await handle.sync() } finally { await handle.close() }
  } catch { /* some platforms cannot fsync directories */ }
}

// One atomic publish path (tmp + fsync + rename + dir fsync) for the ledger,
// the sidecar anchor, and lock meta refreshes: a crash never leaves a torn file.
async function writeAtomic(path, content) {
  const tmp = path + ".tmp-" + process.pid + "-" + randomBytes(4).toString("hex")
  try {
    const handle = await open(tmp, "w", 0o600)
    try {
      await handle.writeFile(content)
      await handle.sync()
    } finally {
      await handle.close()
    }
    await rename(tmp, path)
  } catch (error) {
    await rm(tmp, { force: true }).catch(() => {})
    throw error
  }
  await fsyncDir(dirname(path))
}

export function caseStore({ root, now = () => Date.now(), lock = {}, headStore }) {
  const casesDir = join(root, "cases")
  const anchorsDir = join(root, "anchors")
  const heads = headStore ?? sidecarHeadStore(anchorsDir)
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

  async function ensureDirs() {
    await mkdir(casesDir, { recursive: true })
  }

  // The lock is a directory whose meta.json is written before it is published, so a
  // waiter never mistakes a half-created lock for a stale one.
  async function acquire(lockPath, owner) {
    const deadline = now() + lockOptions.waitMs
    while (true) {
      const pending = lockPath + ".tmp-" + process.pid + "-" + randomBytes(4).toString("hex")
      await mkdir(pending, { recursive: true })
      const token = randomBytes(8).toString("hex")
      const meta = { owner, pid: process.pid, token, leaseUntil: now() + lockOptions.leaseMs }
      await writeFile(join(pending, "meta.json"), JSON.stringify(meta), { mode: 0o600 })
      try {
        await rename(pending, lockPath)
        let released = false
        const heartbeatMs = Math.max(10, Math.floor(lockOptions.leaseMs / 3))
        const heartbeat = setInterval(() => {
          void (async () => {
            try {
              const current = JSON.parse(await readFile(join(lockPath, "meta.json"), "utf8"))
              if (current.token !== token) { clearInterval(heartbeat); return }
              await writeAtomic(join(lockPath, "meta.json"), JSON.stringify({ ...meta, leaseUntil: now() + lockOptions.leaseMs }))
            } catch { /* the holder may already have released */ }
          })()
        }, heartbeatMs)
        heartbeat.unref?.()
        return {
          release: async () => {
            if (released) return
            released = true
            clearInterval(heartbeat)
            try {
              const current = JSON.parse(await readFile(join(lockPath, "meta.json"), "utf8"))
              if (current.token !== token) return
            } catch { return }
            await rm(lockPath, { recursive: true, force: true }).catch(() => {})
          },
        }
      } catch (error) {
        await rm(pending, { recursive: true, force: true }).catch(() => {})
        if (error?.code !== "EEXIST" && error?.code !== "ENOTEMPTY" && error?.code !== "EPERM") throw error
        let holder = null
        try {
          holder = JSON.parse(await readFile(join(lockPath, "meta.json"), "utf8"))
        } catch { /* fall back to the directory age */ }
        let age = 0
        try {
          age = now() - (await stat(lockPath)).mtimeMs
        } catch { age = Infinity }
        const stale = holder
          ? now() > (holder.leaseUntil ?? 0) + lockOptions.pollMs
          : age > lockOptions.leaseMs
        if (stale) {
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
    const anchor = await heads.get(id)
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
    await writeAtomic(loaded.file, text)
    await heads.set(loaded.id, { head: loaded.chain.head, count: loaded.entries.length })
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
    // Atomic publish unconditionally: a partial file at the final path (from a
    // killed pre-atomic write) is repaired instead of trusted by existence.
    await writeAtomic(join(blobDir, hash), buffer)
    return { sha256: hash, ref: "blobs/" + hash }
  }

  async function readBlob(id, ref) {
    if (!/^blobs\/[0-9a-f]{64}$/.test(ref)) throw new CaseError("invalid blob ref: " + ref, "INVALID_BLOB")
    return readFile(join(dirOf(id), ref))
  }

  async function verifyBlobs(id) {
    const loaded = await read(id)
    if (!loaded) throw new CaseError("unknown case: " + id, "UNKNOWN_CASE")
    const problems = []
    for (const entry of loaded.entries) {
      if (entry.kind !== "observation" || !entry.blob) continue
      let buffer
      try {
        buffer = await readBlob(id, entry.blob)
      } catch {
        problems.push({ id: entry.id, ref: entry.blob, problem: "missing" })
        continue
      }
      const actual = createHash("sha256").update(buffer).digest("hex")
      if (actual !== entry.blob.slice("blobs/".length)) {
        problems.push({ id: entry.id, ref: entry.blob, problem: "corrupt" })
      }
    }
    return { ok: problems.length === 0, problems }
  }

  // Blobs are written before the append that references them, so a rejected or
  // crashed run can leave unreferenced files. They are harmless (content
  // addressed, never read unless referenced) but accumulate distinct outputs.
  async function listOrphanBlobs(id) {
    const loaded = await read(id)
    if (!loaded) throw new CaseError("unknown case: " + id, "UNKNOWN_CASE")
    const referenced = new Set(loaded.entries.filter((entry) => entry.blob).map((entry) => entry.blob.slice("blobs/".length)))
    let names
    try {
      names = await readdir(join(loaded.dir, "blobs"))
    } catch { return [] }
    return names.filter((name) => /^[0-9a-f]{64}$/.test(name) && !referenced.has(name)).map((name) => "blobs/" + name).sort()
  }

  async function pruneOrphanBlobs(id, { olderThanMs = 3_600_000 } = {}) {
    return withLock(id, "doctor:prune", async () => {
      const loaded = await read(id)
      if (!loaded) throw new CaseError("unknown case: " + id, "UNKNOWN_CASE")
      const orphans = await listOrphanBlobs(id)
      let pruned = 0
      for (const ref of orphans) {
        const path = join(loaded.dir, ref)
        const info = await stat(path).catch(() => null)
        if (info && now() - info.mtimeMs > olderThanMs) {
          await rm(path, { force: true })
          pruned += 1
        }
      }
      return { pruned, kept: orphans.length - pruned }
    })
  }

  return { root, casesDir, create, read, append, writeBlob, readBlob, verifyBlobs, listOrphanBlobs, pruneOrphanBlobs, listCaseIds, fileOf }
}
// The default anchor: a sidecar file next to the case directory, outside the case file.
export function sidecarHeadStore(anchorsDir) {
  return {
    kind: "sidecar",
    async get(id) {
      try {
        return JSON.parse(await readFile(join(anchorsDir, id + ".json"), "utf8"))
      } catch { return null }
    },
    async set(id, value) {
      await mkdir(anchorsDir, { recursive: true })
      await writeAtomic(join(anchorsDir, id + ".json"), JSON.stringify(value) + "\n")
    },
  }
}

// A stronger anchor: the head is a blob referenced by a git ref, so it lives in the
// repository object store and can be pushed to a remote with
//   git push origin 'refs/truth/anchors/*:refs/truth/anchors/*'
export function gitHeadStore({ repo, refPrefix = "refs/truth/anchors/" }) {
  const git = (args, input) => new Promise((resolve, reject) => {
    const child = execFile("git", ["-C", repo, ...args], (error, stdout, stderr) => {
      if (error) reject(new Error("git " + args[0] + ": " + (String(stderr).trim() || error.message)))
      else resolve(stdout)
    })
    if (input !== undefined) child.stdin.end(input)
  })
  return {
    kind: "git",
    async get(id) {
      let sha
      try {
        sha = (await git(["rev-parse", "--verify", "--quiet", refPrefix + id])).trim()
      } catch { return null }
      if (!sha) return null
      try {
        return JSON.parse(await git(["cat-file", "-p", sha]))
      } catch { return null }
    },
    async set(id, value) {
      const blob = (await git(["hash-object", "-w", "--stdin"], JSON.stringify(value) + "\n")).trim()
      await git(["update-ref", refPrefix + id, blob])
    },
  }
}
