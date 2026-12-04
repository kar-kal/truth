// adapters/caseFile.js — single-file case persistence (AD-1). One case, one file:
// canonical JSON between two marker lines is the machine truth; the readable view
// follows for humans. One atomic write per save (temp + rename). The chain head is
// verified on load through an injected headStore ({ get, set } — plugin storage in
// P3, a map for tests); mismatch or a missing head caps the derived status at
// PROBABLE until a human re-anchors (AD-6).
import { readFile, writeFile, rename, mkdir } from "node:fs/promises"
import { randomBytes } from "node:crypto"
import { join } from "node:path"
import { canonical, STATUS_RANK } from "../core/entries.js"
import { chainHeads, chainState } from "../core/chain.js"
import { derive } from "../core/derive.js"
import { renderCaseView } from "./render.js"

export const MARK_OPEN = "<!-- truth-case:v1"
export const MARK_CLOSE = "-->"

export function caseError(code, message) {
  const e = new Error(message ?? code)
  e.code = code
  return e
}

export function emptyCase(id, question, at) {
  return { schemaVersion: 1, id, question, entries: [], createdAt: at ?? new Date().toISOString() }
}

export function serializeCase(record) {
  return MARK_OPEN + "\n" + canonical(record) + "\n" + MARK_CLOSE + "\n\n" + renderCaseView(record)
}

export function parseCase(text) {
  if (!text.startsWith(MARK_OPEN + "\n")) throw caseError("CASE_FILE_MALFORMED", "case file does not open with the marker line")
  const close = text.indexOf("\n" + MARK_CLOSE)
  if (close < 0) throw caseError("CASE_FILE_MALFORMED", "case file has no closing marker")
  let record
  try {
    record = JSON.parse(text.slice(MARK_OPEN.length + 1, close))
  } catch {
    throw caseError("CASE_FILE_MALFORMED", "canonical JSON does not parse")
  }
  if (record.schemaVersion !== 1) throw caseError("CASE_FILE_MALFORMED", "unknown schemaVersion")
  if (!Array.isArray(record.entries)) throw caseError("CASE_FILE_MALFORMED", "entries must be an array")
  return record
}

export async function saveCase(casesDir, record) {
  await mkdir(casesDir, { recursive: true })
  const path = join(casesDir, record.id + ".md")
  const tmp = path + "." + randomBytes(4).toString("hex") + ".tmp"
  await writeFile(tmp, serializeCase(record))
  await rename(tmp, path)
  return path
}

function requestedStatusOf(record) {
  const verd = [...(record.entries ?? [])].reverse().find((e) => e.kind === "verdict")
  return verd?.status ?? "FOUND"
}

export async function loadCase(casesDir, caseId, { headStore } = {}) {
  let text
  try {
    text = await readFile(join(casesDir, caseId + ".md"), "utf8")
  } catch (e) {
    if (e.code === "ENOENT") return null
    throw e
  }
  const record = parseCase(text)
  const stored = headStore ? await headStore.get(caseId) : null
  const chain = chainState(caseId, record.entries, stored)
  const derived = derive(record.entries, requestedStatusOf(record))
  let status = derived.status
  const capped = chain.state !== "match" && STATUS_RANK[status] > STATUS_RANK.PROBABLE
  if (capped) {
    status = "PROBABLE"
    derived.trace.push({ requested: derived.status, derived: "PROBABLE", ladder: derived.ladder, missing: ["chain " + chain.state] })
  }
  return { record, chain, derived: { ...derived, status, cappedByChain: capped } }
}

// The re-anchor mechanism (the human /case rereview decision lands in P3): store the
// recomputed head for the case's current entries.
export async function reanchorCase(casesDir, caseId, headStore) {
  const text = await readFile(join(casesDir, caseId + ".md"), "utf8")
  const record = parseCase(text)
  const heads = chainHeads(caseId, record.entries)
  const stored = { head: heads[heads.length - 1], count: record.entries.length }
  await headStore.set(caseId, stored)
  return stored
}
