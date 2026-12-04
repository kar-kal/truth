// The v2 case file: one header line, then one JSON row per entry. Parsing is strict;
// a file that is not v2 is reported as legacy so the caller can skip it honestly.
import { verifyChain } from "./chain.js"

export const HEADER_VERSION = 2
export class JournalError extends Error {
  constructor(message, code) {
    super(message)
    this.name = "JournalError"
    this.code = code ?? "JOURNAL_INVALID"
  }
}

export function serializeJournal(header, rows) {
  const lines = [JSON.stringify({ truth: "v2", ...header })]
  for (const row of rows) lines.push(JSON.stringify(row))
  return lines.join("\n") + "\n"
}

export function parseJournal(text) {
  const lines = String(text).split(/\r?\n/).filter((line) => line.trim().length > 0)
  if (lines.length === 0) throw new JournalError("empty case file")
  let head
  try {
    head = JSON.parse(lines[0])
  } catch {
    throw new JournalError("case file is not JSON (legacy format)", "CASE_LEGACY")
  }
  if (head.truth !== "v2") throw new JournalError("case file is not a v2 journal (legacy format)", "CASE_LEGACY")
  for (const key of ["id", "question", "createdAt"]) {
    if (typeof head[key] !== "string" || !head[key].trim()) throw new JournalError("journal header is missing " + key)
  }
  const rows = []
  for (let index = 1; index < lines.length; index += 1) {
    let row
    try {
      row = JSON.parse(lines[index])
    } catch {
      throw new JournalError("case file line " + (index + 1) + " is not JSON", "CASE_MALFORMED")
    }
    if (!row || typeof row !== "object" || !row.e || typeof row.h !== "string") {
      throw new JournalError("case file line " + (index + 1) + " is not a journal row", "CASE_MALFORMED")
    }
    rows.push(row)
  }
  const chain = verifyChain(head, rows)
  return { header: head, rows, entries: rows.map((row) => row.e), chain }
}
