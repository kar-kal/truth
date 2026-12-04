// adapters/lock.js — the AD-8 advisory lock, node:fs only (P0 probe S8 on
// case-20261204-lb196 confirmed the primitives). Semantics:
//   - creation-by-link: the lease is written to a unique temp file and hard-linked
//     into place, so there is no window where the lock path does not exist. On a
//     filesystem without hard links the claim falls back to exclusive create
//     (open "wx"); that fallback is documented but not covered by tests here.
//   - the expired-claim dance: rename the stale lease to a unique name, re-read it
//     to confirm it is still the lease we saw, then link ours into place. On mismatch
//     the displaced lease is linked back; if that hits EEXIST the displaced holder
//     renewed in the gap, this contender reports a spurious busy once, and the
//     superseded file is unlinked (an orphan remains only on a crash mid-dance;
//     collectOrphans reaps those).
//   - re-entry: a same-owner acquire returns the held lease from a per-process
//     registry (refcounted).
//   - the commit check: re-read owner+generation and require at least
//     commitBudgetMs of remaining lease, renewing first when short. A failed check
//     is an explicit LedgerBusy — the caller must not persist. This retires the old
//     defect of running on without the lock after a timeout.
// No platform access beyond node:fs.
import { readFile, writeFile, rename, unlink, link, open, stat, readdir } from "node:fs/promises"
import { randomBytes } from "node:crypto"
import { join, dirname, basename } from "node:path"

const suffix = () => randomBytes(6).toString("hex")
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

export function lockError(code, message) {
  const e = new Error(message ?? code)
  e.code = code
  return e
}

async function readLease(path) {
  try {
    return JSON.parse(await readFile(path, "utf8"))
  } catch {
    return null
  }
}

const validLease = (l) => !!l && typeof l.owner === "string" && Number.isFinite(l.until) && Number.isFinite(l.generation)
const NO_LINK_CODES = ["EPERM", "EOPNOTSUPP", "ENOSYS", "EXDEV", "EMLINK"]

async function claimPath(lockPath, content) {
  const temp = lockPath + "." + suffix() + ".tmp"
  await writeFile(temp, content)
  try {
    await link(temp, lockPath)
    await unlink(temp).catch(() => {})
    return { claimed: true }
  } catch (e) {
    if (e.code === "EEXIST") {
      await unlink(temp).catch(() => {})
      return { claimed: false }
    }
    if (NO_LINK_CODES.includes(e.code)) {
      try {
        const fh = await open(lockPath, "wx")
        try { await fh.writeFile(content) } finally { await fh.close() }
        await unlink(temp).catch(() => {})
        return { claimed: true }
      } catch (e2) {
        await unlink(temp).catch(() => {})
        if (e2.code === "EEXIST") return { claimed: false }
        throw e2
      }
    }
    await unlink(temp).catch(() => {})
    throw e
  }
}

// hooks is a test-only seam: beforeRename fires between the read and the rename,
// afterRename fires between the rename and the confirmation re-read.
async function claimExpired(lockPath, seen, content, opts) {
  if (!seen) return claimPath(lockPath, content)
  const stale = lockPath + ".stale." + suffix()
  try {
    await rename(lockPath, stale)
  } catch (e) {
    if (e.code === "ENOENT") return { claimed: false, retry: true }
    throw e
  }
  await opts?.hooks?.afterRename?.()
  const moved = await readLease(stale)
  const same = moved && moved.owner === seen.owner && moved.generation === seen.generation && moved.until === seen.until
  if (!same) {
    // We displaced a lease we did not see — put it back.
    try {
      await link(stale, lockPath)
      await unlink(stale).catch(() => {})
      return { claimed: false, retry: true }
    } catch (e) {
      await unlink(stale).catch(() => {})
      if (e.code === "EEXIST") return { claimed: false, displaced: true }
      throw e
    }
  }
  const r = await claimPath(lockPath, content)
  await unlink(stale).catch(() => {})
  return r
}

const registered = new Map()

export async function acquireAdvisory(lockPath, opts) {
  const now = opts.now ?? (() => Date.now())
  const key = lockPath + "\n" + opts.owner
  const held = registered.get(key)
  if (held && held.until > now()) {
    held.refs += 1
    return held
  }
  const deadline = now() + (opts.waitMs ?? 0)
  for (;;) {
    const existing = await readLease(lockPath)
    if (!validLease(existing)) {
      let young = false
      try {
        const st = await stat(lockPath)
        young = now() - st.mtimeMs < opts.leaseMs
      } catch {
        young = false
      }
      if (!young) {
        // garbage or an ancient unparseable file: drop it and claim plain
        await unlink(lockPath).catch(() => {})
        const content = JSON.stringify({ owner: opts.owner, generation: 1, until: now() + opts.leaseMs })
        const r = await claimPath(lockPath, content)
        if (r.claimed) return makeLease(lockPath, opts, now, 1)
      }
    } else if (existing.until <= now()) {
      const content = JSON.stringify({ owner: opts.owner, generation: existing.generation + 1, until: now() + opts.leaseMs })
      const r = await claimExpired(lockPath, existing, content, opts)
      if (r.claimed) return makeLease(lockPath, opts, now, existing.generation + 1)
    }
    if (now() >= deadline) return { busy: true, owner: opts.owner }
    await sleep(opts.pollMs ?? 20)
  }
}

function makeLease(lockPath, opts, now, generation) {
  const key = lockPath + "\n" + opts.owner
  const lease = { owner: opts.owner, generation, until: now() + opts.leaseMs, lockPath, refs: 1 }
  let tail = Promise.resolve()
  const serialize = (fn) => {
    const p = tail.then(fn, fn)
    tail = p.catch(() => {})
    return p
  }
  // Renewal is serialized with release in-process; each renewal bumps the generation
  // so a contender mid-dance mismatches on confirmation.
  lease.renew = () => serialize(async () => {
    lease.generation += 1
    lease.until = now() + opts.leaseMs
    const temp = lockPath + "." + suffix() + ".renew"
    await writeFile(temp, JSON.stringify({ owner: opts.owner, generation: lease.generation, until: lease.until }))
    await rename(temp, lockPath)
    await unlink(temp).catch(() => {})
    return lease.until
  })
  lease.checkCommit = async (commitBudgetMs) => {
    const cur = await readLease(lockPath)
    if (!cur || cur.owner !== opts.owner || cur.generation !== lease.generation) return { ok: false, reason: "displaced" }
    if (cur.until - now() < commitBudgetMs) await lease.renew()
    return { ok: true, until: lease.until }
  }
  lease.commit = async (commitBudgetMs, save) => {
    const c = await lease.checkCommit(commitBudgetMs)
    if (!c.ok) throw lockError("LedgerBusy", "the lock was displaced before commit; nothing was saved")
    await save()
  }
  lease.release = () => serialize(async () => {
    lease.refs -= 1
    if (lease.refs > 0) return
    registered.delete(key)
    const cur = await readLease(lockPath)
    if (cur && cur.owner === opts.owner && cur.generation === lease.generation) {
      const gone = lockPath + "." + suffix() + ".gone"
      await rename(lockPath, gone).catch(() => {})
      const check = await readLease(gone)
      if (check && check.owner === opts.owner && check.generation === lease.generation) {
        await unlink(gone).catch(() => {})
      } else {
        // someone claimed in the gap: restore theirs, drop ours
        await link(gone, lockPath).catch(() => {})
        await unlink(gone).catch(() => {})
      }
    }
  })
  registered.set(key, lease)
  return lease
}

export async function withLock(lockPath, opts, fn) {
  const lease = await acquireAdvisory(lockPath, opts)
  if (!lease || lease.busy) return { ok: false, busy: true, error: "LedgerBusy" }
  const budget = opts.commitBudgetMs ?? Math.max(50, Math.floor(opts.leaseMs / 2))
  try {
    const pre = await lease.checkCommit(budget)
    if (!pre.ok) return { ok: false, busy: true, error: "LedgerBusy" }
    const value = await fn(lease)
    const post = await lease.checkCommit(budget)
    if (!post.ok) return { ok: false, busy: true, error: "LedgerBusy", discarded: true }
    return { ok: true, value }
  } finally {
    await lease.release()
  }
}

// Orphan reaping: stale/temp/gone/renew droppings older than olderThanMs.
export async function collectOrphans(lockPath, olderThanMs = 60000) {
  const dir = dirname(lockPath)
  const base = basename(lockPath)
  let names
  try {
    names = await readdir(dir)
  } catch {
    return 0
  }
  let n = 0
  for (const name of names) {
    const mine = name.startsWith(base + ".stale.") || name.startsWith(base + ".") && (name.endsWith(".tmp") || name.endsWith(".gone") || name.endsWith(".renew"))
    if (!mine) continue
    try {
      const st = await stat(join(dir, name))
      if (Date.now() - st.mtimeMs >= olderThanMs) {
        await unlink(join(dir, name))
        n += 1
      }
    } catch {}
  }
  return n
}
