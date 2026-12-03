import { mkdir, open, readFile, rename, unlink, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { tmpdir } from "node:os"
import { createHash, randomBytes } from "node:crypto"
import { existsSync } from "node:fs"
import { renderCase } from "./render.js"
import { CASE_STATUS, PLUGIN_ID, UNKNOWN_TRUTH_TYPE } from "./constants.js"
import { CASE_ID } from "./grammar.js"
import { DEFAULTS } from "./config.js"

export const STATE_VERSION = 1
// Cross-instance lock files live in the OS temp dir, one directory per plugin id.
const LOCK_DIR = join(tmpdir(), `${PLUGIN_ID}-locks`)
// Where the advisory lock of a storage key lives. One definition; the tests read it too.
export const lockPathFor = (key) => join(LOCK_DIR, `${createHash("sha256").update(key).digest("hex")}.lock`)
// Random bytes in a lock holder's id: enough that two holders never share one.
const LOCK_OWNER_BYTES = 8
// A holder renews halfway through its lease, so even a slow tick lands before the lease runs out.
const renewalEveryMs = (leaseMs) => Math.floor(leaseMs / 2)
// Random suffix length of a case id (case-YYYYMMDD-xxxxx): short because people cite ids by hand.
// The id shape is defined once in grammar.js (CASE_ID); newId builds to match it.
const ID_RANDOM_LENGTH = 5

export function initialState() {
  return { schemaVersion: STATE_VERSION, cases: {}, streak: 0, badges: [], lastEvent: null }
}

export function migrate(value) {
  if (!value || typeof value !== "object") return initialState()
  const state = { ...initialState(), ...value, schemaVersion: STATE_VERSION }
  state.cases = state.cases && typeof state.cases === "object" ? state.cases : {}
  state.streak = Number.isFinite(state.streak) ? state.streak : 0
  state.badges = Array.isArray(state.badges) ? state.badges : []
  for (const [id, raw] of Object.entries(state.cases)) {
    const c = raw && typeof raw === "object" ? raw : {}
    state.cases[id] = {
      id,
      question: typeof c.question === "string" ? c.question : "(empty case)",
      truthType: c.truthType ?? UNKNOWN_TRUTH_TYPE,
      classification: c.classification ?? null,
      scientific: c.scientific ?? null,
      status: c.status ?? CASE_STATUS.OPEN,
      createdAt: c.createdAt ?? new Date().toISOString(),
      evidence: Array.isArray(c.evidence) ? c.evidence : [],
      verdict: c.verdict ?? null,
      falsifications: Array.isArray(c.falsifications) ? c.falsifications : [],
      replications: Array.isArray(c.replications) ? c.replications : [],
      peerReviews: Array.isArray(c.peerReviews) ? c.peerReviews : [],
      consents: Array.isArray(c.consents) ? c.consents : [],
      pendingActions: Array.isArray(c.pendingActions) ? c.pendingActions : [],
      calibration: c.calibration ?? null,
    }
  }
  return state
}

export function makeDeps(ctx, key, config = DEFAULTS) {
  const { leaseMs, waitMs, pollMs } = config.lock
  let queue = Promise.resolve()
  const load = async () => migrate(await ctx.storage.get(key))
  const save = async (state) => ctx.storage.set(key, { ...state, schemaVersion: STATE_VERSION })
  const lockPath = lockPathFor(key)

  // Cross-instance advisory lock: atomic exclusive create, lease expiry, owner-checked release.
  const acquireAdvisory = async () => {
    const owner = `${process.pid}-${randomBytes(LOCK_OWNER_BYTES).toString("hex")}`
    const unavailable = { owner, path: lockPath, acquired: false }
    try {
      await mkdir(LOCK_DIR, { recursive: true })
    } catch {
      return unavailable
    }
    const deadline = Date.now() + waitMs
    while (true) {
      const payload = JSON.stringify({ owner, until: Date.now() + leaseMs })
      try {
        const handle = await open(lockPath, "wx")
        try {
          await handle.writeFile(payload, "utf8")
        } finally {
          await handle.close()
        }
        return { owner, path: lockPath, acquired: true }
      } catch (error) {
        if (error?.code !== "EEXIST") return unavailable
        let stale = true
        try {
          const raw = JSON.parse(await readFile(lockPath, "utf8"))
          stale = !Number.isFinite(raw.until) || raw.until < Date.now()
        } catch {
          stale = true
        }
        if (stale) {
          try { await unlink(lockPath) } catch { /* another owner may have removed it */ }
          continue
        }
        if (Date.now() > deadline) return unavailable
        await new Promise((resolve) => setTimeout(resolve, pollMs))
      }
    }
  }

  const releaseAdvisory = async (lock) => {
    if (!lock?.acquired) return
    try {
      const raw = JSON.parse(await readFile(lock.path, "utf8"))
      if (raw.owner === lock.owner) await unlink(lock.path)
    } catch {
      // best effort: never mask the tool result
    }
  }

  // Lease renewal keeps a long operation from losing the lock mid-write.
  const renewLease = (lock) => {
    const timer = setInterval(async () => {
      try {
        const raw = JSON.parse(await readFile(lock.path, "utf8"))
        if (lock.released || raw.owner !== lock.owner) return
        const temp = `${lock.path}.${lock.owner}.tmp`
        await writeFile(temp, JSON.stringify({ owner: lock.owner, until: Date.now() + leaseMs }), "utf8")
        await rename(temp, lock.path)
      } catch {
        // best effort: the lease expires naturally if renewal fails
      }
    }, renewalEveryMs(leaseMs))
    timer.unref?.()
    return timer
  }

  const withLock = (fn) => {
    const run = queue.then(async () => {
      const lock = await acquireAdvisory()
      const renewer = lock.acquired ? renewLease(lock) : null
      try {
        return await fn()
      } finally {
        if (renewer) clearInterval(renewer)
        lock.released = true
        try { await releaseAdvisory(lock) } catch { /* best effort */ }
      }
    })
    queue = run.then(() => undefined, () => undefined)
    return run
  }

  // Case files live in one directory, built here and nowhere else. A relative casesDir is taken
  // relative to the location, never to the process working directory.
  const casesDir = () => config.casesDir === null
    ? join(ctx.location.directory, ".opencode", "cases")
    : resolve(ctx.location.directory, config.casesDir)
  const caseFile = (id) => join(casesDir(), `${id}.md`)

  const writeCase = async (id, record) => {
    try {
      const dir = casesDir()
      await mkdir(dir, { recursive: true })
      const target = caseFile(id)
      const temp = join(dir, `.${id}.${process.pid}.${Date.now()}.tmp`)
      await writeFile(temp, renderCase(record), "utf8")
      await rename(temp, target)
      return null
    } catch (error) {
      return `case file write failed for ${id}: ${error?.message ?? String(error)}`
    }
  }

  const newId = (state) => {
    const d = new Date()
    const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`
    let id
    do {
      id = `case-${stamp}-${Math.random().toString(36).slice(2, 2 + ID_RANDOM_LENGTH)}`
    } while (state.cases[id] || existsSync(caseFile(id)))
    return id
  }

  // Only a well-formed id that names the ledger's own record is a case: "constructor" is not one.
  const findCase = (state, caseId) =>
    typeof caseId === "string" && CASE_ID.test(caseId) && Object.hasOwn(state.cases, caseId) ? state.cases[caseId] : undefined

  return { key, load, save, withLock, writeCase, caseFile, newId, findCase }
}