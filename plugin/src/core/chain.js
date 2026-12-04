// Hashing and the append-only chain. A row's hash covers its entry and the previous
// hash, so an edit is detectable at the exact row that changed.
import { createHash } from "node:crypto"

export function canonical(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value)
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]"
  const keys = Object.keys(value).sort()
  return "{" + keys.map((key) => JSON.stringify(key) + ":" + canonical(value[key])).join(",") + "}"
}

export function digest(value) {
  return createHash("sha256").update(canonical(value)).digest("hex")
}

export function genesisHash(header) {
  return digest({ v: 2, id: header.id, question: header.question, createdAt: header.createdAt })
}

export function rowHash(entry, previousHash) {
  return digest({ previousHash, entry })
}

// rows: [{ e: entry, h: hash }]. Returns the first broken row (1-based data row).
export function verifyChain(header, rows) {
  let previous = genesisHash(header)
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index]
    if (!row || typeof row !== "object" || !row.e || typeof row.h !== "string") {
      return { ok: false, brokenAt: index + 1, head: previous }
    }
    const expected = rowHash(row.e, previous)
    if (row.h !== expected) return { ok: false, brokenAt: index + 1, head: previous, expected, found: row.h }
    previous = row.h
  }
  return { ok: true, brokenAt: null, head: previous }
}
