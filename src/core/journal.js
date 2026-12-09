// The case file format: one header line, then one hashed row per entry.
import { verifyChain } from "./chain.js"
import { validateEntry } from "./schema.js"

export class JournalError extends Error {
  constructor(message, code = "CASE_MALFORMED") {
    super(message)
    this.name = "JournalError"
    this.code = code
  }
}

export function serializeJournal(header, rows) {
  const head = { truth: "v1", id: header.id, question: header.question, createdAt: header.createdAt }
  return [JSON.stringify(head), ...rows.map((row) => JSON.stringify(row))].join("\n") + "\n"
}

export function parseJournal(text) {
  const lines = String(text).split("\n").filter((line) => line.trim().length > 0)
  if (lines.length === 0) throw new JournalError("empty journal")
  let head
  try {
    head = JSON.parse(lines[0])
  } catch {
    throw new JournalError("header is not JSON")
  }
  if (head.truth !== "v1") throw new JournalError("unsupported journal format: " + String(head.truth), "CASE_LEGACY")
  if (typeof head.id !== "string" || typeof head.question !== "string" || typeof head.createdAt !== "string") {
    throw new JournalError("header is incomplete")
  }
  const header = { id: head.id, question: head.question, createdAt: head.createdAt }
  const rows = lines.slice(1).map((line, index) => {
    try {
      return JSON.parse(line)
    } catch {
      throw new JournalError("row " + (index + 1) + " is not JSON")
    }
  })
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index]
    if (!row || typeof row !== "object" || Array.isArray(row) || !row.e || typeof row.h !== "string") {
      throw new JournalError("row " + (index + 1) + " is malformed")
    }
    try {
      validateEntry(row.e)
    } catch (error) {
      throw new JournalError("row " + (index + 1) + " is invalid: " + error.message)
    }
  }
  const chain = verifyChain(header, rows)
  return { header, rows, entries: rows.map((row) => row.e), chain }
}