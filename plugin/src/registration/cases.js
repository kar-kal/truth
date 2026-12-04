// registration/cases.js — the case service: create, mutate, rereview, list. Every
// mutation goes through the per-case advisory lock; the chain head must match before
// a mutation is applied (a mismatch needs the human /case rereview), and the head is
// re-anchored atomically with each successful save. Case creation anchors a fresh
// chain (H_0 + zero entries).
import { readdir, rename, mkdir } from "node:fs/promises"
import { randomBytes } from "node:crypto"
import { join } from "node:path"
import { emptyCase, saveCase, loadCase, reanchorCase } from "../adapters/caseFile.js"
import { withLock } from "../adapters/lock.js"
import { currentK, derive } from "../core/derive.js"
import { recordRereview } from "../core/ledger.js"
import { inputDigest } from "./provenance.js"

export function caseService(deps) {
  const casesDir = deps.casesDir
  const lockOpts = () => ({
    leaseMs: deps.config.lock.leaseMs,
    waitMs: deps.config.lock.waitMs,
    pollMs: deps.config.lock.pollMs,
    commitBudgetMs: deps.config.commitBudgetMs,
    now: deps.now,
  })
  const requestedOf = (entries) => {
    const verd = [...entries].reverse().find((e) => e.kind === "verdict")
    return verd?.status ?? "FOUND"
  }
  const freshDerived = (entries) => derive(entries, requestedOf(entries))

  async function listCaseIds() {
    let names
    try {
      names = await readdir(casesDir)
    } catch {
      return []
    }
    return names.filter((n) => n.endsWith(".md")).map((n) => n.slice(0, -3)).sort()
  }

  async function newCaseId() {
    const d = new Date(deps.now())
    const pad = (n) => String(n).padStart(2, "0")
    const prefix = "case-" + d.getUTCFullYear() + pad(d.getUTCMonth() + 1) + pad(d.getUTCDate()) + "-"
    const existing = new Set(await listCaseIds())
    for (let i = 0; i < 8; i++) {
      const id = prefix + randomBytes(3).toString("hex")
      if (!existing.has(id)) return id
    }
    throw new Error("could not mint a fresh case id")
  }

  const ensureDir = async () => { await mkdir(casesDir, { recursive: true }).catch(() => {}) }

  async function create(question) {
    await ensureDir()
    const r = await withLock(join(casesDir, ".create.lock"), { ...lockOpts(), owner: "create" }, async () => {
      const id = await newCaseId()
      const record = emptyCase(id, question, new Date(deps.now()).toISOString())
      await saveCase(casesDir, record)
      await reanchorCase(casesDir, id, deps.headStore)
      return id
    })
    return r.ok ? { ok: true, id: r.value } : { ok: false, kind: "busy" }
  }

  async function mutate(caseId, owner, buildEntries, extra) {
    await ensureDir()
    let r
    try {
      r = await withLock(join(casesDir, caseId + ".lock"), { ...lockOpts(), owner }, async (lease) => {
        const loaded = await loadCase(casesDir, caseId, { headStore: deps.headStore })
        if (!loaded) throw Object.assign(new Error("Unknown case: " + caseId), { code: "UNKNOWN_CASE" })
        if (loaded.chain.state !== "match") {
          throw Object.assign(new Error("the case ledger changed outside the write path (" + loaded.chain.state + "); a human /case rereview must re-anchor it"), { code: "CHAIN_MISMATCH", chain: loaded.chain })
        }
        const entries = await buildEntries(loaded.record, loaded.record.entries, extra)
        const record = { ...loaded.record, entries }
        await lease.commit(deps.config.commitBudgetMs, async () => {
          await saveCase(casesDir, record)
          await reanchorCase(casesDir, caseId, deps.headStore)
        })
        return { derived: freshDerived(record.entries), K: currentK(record.entries) }
      })
    } catch (e) {
      r = { ok: false, error: e }
    }
    if (r.ok) return { ok: true, derived: r.value.derived, K: r.value.K }
    const err = r.error
    if (err?.code === "UNKNOWN_CASE") return { ok: false, kind: "unknown", caseId }
    if (err?.code === "CHAIN_MISMATCH") return { ok: false, kind: "chain", message: err.message }
    if (err?.code === "LEDGER_INVALID") return { ok: false, kind: "invalid", message: err.message }
    if (err?.code === "LedgerBusy" || r.error === "LedgerBusy") return { ok: false, kind: "busy" }
    return { ok: false, kind: "error", message: err?.message ?? "write failed" }
  }

  // The human healing path (v7 AD-4/AD-6): waive open unverified/legacy entries, reset
  // the review budget for later keys, and re-anchor the chain unconditionally — the
  // human decision is what legitimizes the current state.
  async function rereview(caseId, sessionId) {
    await ensureDir()
    let r
    try {
      r = await withLock(join(casesDir, caseId + ".lock"), { ...lockOpts(), owner: "rereview" }, async (lease) => {
        const loaded = await loadCase(casesDir, caseId, { headStore: deps.headStore })
        if (!loaded) throw Object.assign(new Error("Unknown case: " + caseId), { code: "UNKNOWN_CASE" })
        const waived = new Set(loaded.record.entries.filter((e) => e.kind === "command" && e.command === "rereview").flatMap((e) => e.waivedIds ?? []))
        const waivedIds = loaded.record.entries
          .filter((e) => !waived.has(e.id) && (e.provenance?.check === "unverified" || e.provenance?.check === "legacy"))
          .map((e) => e.id)
        const entries = recordRereview(loaded.record.entries, { waivedIds }, { origin: "command", sessionID: sessionId, commandDigest: inputDigest({ command: "rereview", caseId }) }, new Date(deps.now()).toISOString())
        const record = { ...loaded.record, entries }
        await lease.commit(deps.config.commitBudgetMs, async () => {
          await saveCase(casesDir, record)
          await reanchorCase(casesDir, caseId, deps.headStore)
        })
        return { waivedIds }
      })
    } catch (e) {
      r = { ok: false, error: e }
    }
    if (r.ok) return { ok: true, waivedIds: r.value.waivedIds }
    const err = r.error
    if (err?.code === "UNKNOWN_CASE") return { ok: false, kind: "unknown", caseId }
    if (err?.code === "LedgerBusy" || r.error === "LedgerBusy") return { ok: false, kind: "busy" }
    return { ok: false, kind: "error", message: err?.message ?? "rereview failed" }
  }

  return {
    casesDir,
    listCaseIds,
    create,
    mutate,
    rereview,
    kOf: async (caseId) => {
      let loaded
      try {
        loaded = await loadCase(casesDir, caseId, { headStore: deps.headStore })
      } catch (e) {
        if (e.code === "CASE_FILE_MALFORMED") return { state: "legacy" }
        throw e
      }
      if (!loaded) return { state: "missing" }
      return { state: "ok", k: currentK(loaded.record.entries) }
    },
  }
}

export async function renameAtomic(from, to) {
  await rename(from, to)
}
