// core/entries.js — pure primitives for the ledger model: canonical serialization,
// content digests, status ranking. No I/O, no platform access. Import rule: node:
// builtins and sibling core modules only (enforced by plugin/test/core-imports.test.js).
import { createHash } from "node:crypto"

export const STATUSES = ["INSUFFICIENT", "CONTESTED", "PROBABLE", "FOUND"]

// The derivation ladder order. A requested status is an upper bound: the final status
// is the minimum of the ladder outcome and the request under this rank.
export const STATUS_RANK = { INSUFFICIENT: 0, CONTESTED: 1, PROBABLE: 2, FOUND: 3 }

// Canonical serialization: object keys sorted recursively, arrays kept in order.
// Equivalent ledgers (same content, different key insertion order) serialize identically,
// so their digests — and the content key K — match.
export function canonical(value) {
  if (Array.isArray(value)) return "[" + value.map((v) => canonical(v)).join(",") + "]"
  if (value !== null && typeof value === "object") {
    // undefined-valued keys are omitted (standard JSON shape), so a serialize/parse
    // round-trip is the identity on records that use optional fields.
    return "{" + Object.keys(value).filter((k) => value[k] !== undefined).sort().map((k) => JSON.stringify(k) + ":" + canonical(value[k])).join(",") + "}"
  }
  const s = JSON.stringify(value)
  return s === undefined ? "null" : s
}

export function digest(value) {
  return createHash("sha256").update(canonical(value)).digest("hex")
}

// Content digests feed the key K: they deliberately exclude the minted id, the
// timestamp and the provenance block, so a rollback that re-appends identical content
// lands back on the same K (the K1-K2-K1 case). The chain head digests full entries —
// integrity needs every byte, the content key needs only the basis.
const CONTENT_FIELDS = {
  evidence: ["kind", "source", "ref", "claim", "accessedAt", "version"],
  falsify: ["kind", "counterexample", "outcome", "resolves"],
  hypothesis: ["kind", "hypothesis", "prediction", "testDesign", "controls", "uncertainty", "alternatives"],
  verdict: ["kind", "claim", "confidence", "status", "falsificationTest"],
}

export function contentDigest(entry) {
  const fields = CONTENT_FIELDS[entry.kind]
  if (!fields) return digest(entry)
  const view = {}
  for (const f of fields) view[f] = entry[f] ?? null
  return digest(view)
}
