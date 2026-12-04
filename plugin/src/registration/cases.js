// The case service: the one place that turns a tool call or a command into a journal
// append and then reads the ledger back through the one projection.
import { join } from "node:path"
import { caseStore, sidecarHeadStore } from "../adapters/casestore.js"
import { assertOverrulable, assertRollbackTarget, assertWaivable } from "../core/ledger.js"
import { project } from "../core/projection.js"
import { evaluate } from "../core/policy.js"

export function caseService(deps) {
  const store = caseStore({
    casesDir: deps.casesDir,
    headStore: deps.headStore ?? sidecarHeadStore(deps.casesDir),
    now: deps.now,
    lock: deps.config?.lock,
  })
  const stamp = () => new Date(deps.now()).toISOString()

  function derive(loaded) {
    const projection = project(loaded.entries)
    const evaluation = evaluate(projection, { chainState: loaded.chain.state })
    return { loaded, projection, evaluation }
  }

  async function describe(id) {
    const loaded = await store.read(id)
    if (!loaded) return { state: "missing", caseId: id }
    return { state: "ok", ...derive(loaded) }
  }

  async function create(question) {
    const loaded = await store.create(question)
    return { state: "created", ...derive(loaded) }
  }

  async function mutate(id, owner, build, provenance) {
    const loaded = await store.mutate(id, owner, build)
    return { state: "ok", ...derive(loaded) }
  }

  async function rereview(id, provenance) {
    let waivedIds = []
    const loaded = await store.command(id, "rereview", (entries) => {
      waivedIds = project(entries).openUnverified.map((entry) => entry.id)
      return { waivedIds }
    }, provenance, stamp(), { allowMismatch: true })
    return { state: "ok", ...derive(loaded), waivedIds }
  }

  async function reanchor(id, provenance) {
    const loaded = await store.command(id, "reanchor", {}, provenance, stamp(), { allowMismatch: true })
    return { state: "ok", ...derive(loaded) }
  }

  async function waive(id, ids, provenance) {
    const loaded = await store.command(id, "waive", (entries) => {
      assertWaivable(entries, ids)
      return { waivedIds: ids }
    }, provenance, stamp())
    return { state: "ok", ...derive(loaded) }
  }

  async function overrule(id, reviewId, reason, provenance) {
    const loaded = await store.command(id, "overrule", (entries) => {
      assertOverrulable(entries, reviewId)
      return { reviewId, reason }
    }, provenance, stamp())
    return { state: "ok", ...derive(loaded) }
  }

  async function rollback(id, verdictId, provenance) {
    const loaded = await store.command(id, "rollback", (entries) => {
      assertRollbackTarget(entries, verdictId)
      return { verdictId }
    }, provenance, stamp())
    return { state: "ok", ...derive(loaded) }
  }

  async function budgetReset(id, provenance) {
    const loaded = await store.command(id, "budget", (entries) => ({ budgetKey: project(entries).K }), provenance, stamp())
    return { state: "ok", ...derive(loaded) }
  }

  async function act(id, action, token, provenance) {
    const loaded = await store.command(id, "act", { action, token }, provenance, stamp())
    return { state: "ok", ...derive(loaded) }
  }

  async function list(query = null) {
    const ids = await store.listCaseIds()
    const rows = []
    let legacy = 0
    for (const id of ids.slice().reverse()) {
      let described
      try { described = await describe(id) } catch (error) {
        if (error?.code === "CASE_LEGACY" || error?.code === "CASE_MALFORMED") { legacy += 1; continue }
        throw error
      }
      if (described.state !== "ok") continue
      const haystack = (described.loaded.header.question + " " + (described.projection.currentVerdict?.claim ?? "")).toLowerCase()
      if (query && !haystack.includes(String(query).toLowerCase())) continue
      rows.push({ id, question: described.loaded.header.question, evaluation: described.evaluation, entries: described.loaded.entries.length })
    }
    return { rows: rows.slice(0, deps.config?.ledgerLimit ?? 10), legacy, total: ids.length }
  }

  return {
    casesDir: deps.casesDir,
    store,
    fileOf: (id) => join(deps.casesDir, id + ".md"),
    listCaseIds: store.listCaseIds,
    describe,
    create,
    mutate,
    rereview,
    reanchor,
    waive,
    overrule,
    rollback,
    budgetReset,
    act,
    list,
  }
}
