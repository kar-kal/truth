// core/chain.js — the ledger hash chain (AD-6, pure half). Genesis, per-entry chain,
// the three stored-head states, and the re-anchor policy: a per-entry diff is computable
// only for the append-type (prefix) mismatch; a non-prefix mismatch reports "anchored
// prefix not found" and needs the human pass (v7 amendment).
import { createHash } from "node:crypto"
import { canonical, digest } from "./entries.js"

// H_0 binds the chain to the case id, not to a constant.
export function genesis(caseId) {
  return createHash("sha256").update("truth-case:" + caseId).digest("hex")
}

export function nextHash(head, entry) {
  return createHash("sha256").update(head + "|" + canonical(entry)).digest("hex")
}

// heads[i] = chain head after the first i entries; heads[0] = genesis.
export function chainHeads(caseId, entries) {
  const heads = [genesis(caseId)]
  for (const entry of entries) heads.push(nextHash(heads[heads.length - 1], entry))
  return heads
}

// stored: { head, count } as persisted in plugin storage, or null when no record exists.
// The no-record state is not a tamper alarm — it reads as "no prior anchor, needs
// bootstrap" and caps the case at PROBABLE until a human re-anchors (AD-6).
export function chainState(caseId, entries, stored) {
  const heads = chainHeads(caseId, entries)
  const recomputed = { head: heads[heads.length - 1], count: entries.length }
  if (!stored) return { state: "no-record", recomputed, prefix: null, diff: null, reanchor: "bootstrap" }
  if (stored.head === recomputed.head && stored.count === recomputed.count) {
    return { state: "match", recomputed, prefix: null, diff: null, reanchor: "none" }
  }
  const prefixOk = Number.isInteger(stored.count) && stored.count >= 0 && stored.count <= entries.length && heads[stored.count] === stored.head
  return {
    state: "mismatch",
    recomputed,
    prefix: prefixOk ? "append" : "nonprefix",
    diff: prefixOk ? entries.slice(stored.count).map((e) => e.id ?? digest(e)) : null,
    reanchor: prefixOk ? "diff-computable" : "anchored-prefix-not-found",
  }
}
