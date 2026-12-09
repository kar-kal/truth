// Entry shapes and the check language. Shape-only: state-dependent rules live in
// ledger.js, execution in exec/, presentation in cli/.
import { CHECK_TYPES, CHECK_EXPECTATIONS, ENTRY_PREFIX, REVIEW_VERDICTS, COMMAND_NAMES } from "./constants.js"
import { digest } from "./chain.js"

export class SchemaError extends Error {
  constructor(message) {
    super(message)
    this.name = "SchemaError"
    this.code = "LEDGER_INVALID"
  }
}

const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value)
const nonEmpty = (value) => typeof value === "string" && value.trim().length > 0
const isInt = (value) => Number.isInteger(value)
const isSha = (value) => typeof value === "string" && /^[0-9a-f]{64}$/.test(value)
const isUrl = (value) => typeof value === "string" && /^https?:\/\/\S+$/.test(value)

const CHECK_SPECS = {
  "file-exists": { required: { path: nonEmpty }, optional: {} },
  "file-sha256": { required: { path: nonEmpty, sha256: isSha }, optional: {} },
  "file-contains": { required: { path: nonEmpty, pattern: nonEmpty }, optional: {} },
  "command": { required: { command: nonEmpty }, optional: { expectedExit: isInt } },
  "http": { required: { url: isUrl }, optional: { expectedStatus: (value) => isInt(value) && value >= 100 && value <= 599 } },
}

export function validateCheck(check) {
  if (!isRecord(check)) throw new SchemaError("check must be an object")
  if (!nonEmpty(check.id)) throw new SchemaError("check id must be a non-empty string")
  if (!CHECK_TYPES.includes(check.type)) throw new SchemaError("check " + check.id + ": unknown type " + String(check.type))
  const spec = CHECK_SPECS[check.type]
  const allowed = new Set(["id", "type", "expect", "timeoutMs", "volatile", ...Object.keys(spec.required), ...Object.keys(spec.optional)])
  for (const key of Object.keys(check)) if (!allowed.has(key)) throw new SchemaError("check " + check.id + ": unknown field " + key)
  for (const [key, test] of Object.entries(spec.required)) {
    if (!Object.hasOwn(check, key)) throw new SchemaError("check " + check.id + ": missing " + key + " (" + check.type + " needs: " + Object.keys(spec.required).join(", ") + ")")
    if (!test(check[key])) throw new SchemaError("check " + check.id + ": invalid " + key)
  }
  for (const [key, test] of Object.entries(spec.optional)) {
    if (check[key] !== undefined && !test(check[key])) throw new SchemaError("check " + check.id + ": invalid " + key)
  }
  if (check.expect !== undefined && !CHECK_EXPECTATIONS.includes(check.expect)) {
    throw new SchemaError("check " + check.id + ": expect must be pass or fail")
  }
  if (check.timeoutMs !== undefined && (!isInt(check.timeoutMs) || check.timeoutMs <= 0)) {
    throw new SchemaError("check " + check.id + ": invalid timeoutMs")
  }
  if (check.volatile !== undefined && typeof check.volatile !== "boolean") {
    throw new SchemaError("check " + check.id + ": invalid volatile")
  }
  const normalized = { id: check.id, type: check.type, expect: check.expect ?? "pass" }
  if (check.timeoutMs !== undefined) normalized.timeoutMs = check.timeoutMs
  // Only true is stored: older checks have no volatile key, so their claim digest is unchanged.
  if (check.volatile === true) normalized.volatile = true
  for (const key of Object.keys(spec.required)) normalized[key] = check[key]
  for (const key of Object.keys(spec.optional)) if (check[key] !== undefined) normalized[key] = check[key]
  if (normalized.type === "command" && normalized.expectedExit === undefined) normalized.expectedExit = 0
  if (normalized.type === "http" && normalized.expectedStatus === undefined) normalized.expectedStatus = 200
  return normalized
}

const ENTRY_SPECS = {
  claim: {
    required: {
      claim: nonEmpty,
      origin: (value) => value === "model" || value === "human",
      checks: (value) => Array.isArray(value) && value.length > 0,
    },
    optional: { session: nonEmpty },
  },
  observation: {
    required: {
      claimId: nonEmpty,
      checkId: nonEmpty,
      expect: (value) => CHECK_EXPECTATIONS.includes(value),
      ok: (value) => typeof value === "boolean",
      detail: nonEmpty,
      run: (value) => isInt(value) && value >= 1,
    },
    optional: {
      outputSha256: isSha,
      blob: nonEmpty,
      durationMs: (value) => isInt(value) && value >= 0,
    },
  },
  review: {
    required: {
      reviewer: nonEmpty,
      verdict: (value) => REVIEW_VERDICTS.includes(value),
      note: nonEmpty,
      claimDigest: isSha,
    },
    optional: { session: nonEmpty, model: nonEmpty },
  },
  command: {
    required: {
      command: (value) => COMMAND_NAMES.includes(value),
      reason: nonEmpty,
    },
    optional: {
      waivedIds: (value) => Array.isArray(value) && value.length > 0 && value.every(nonEmpty),
      reviewId: nonEmpty,
      claimDigest: isSha,
    },
  },
}

export function validateEntry(entry) {
  if (!isRecord(entry)) throw new SchemaError("entry must be an object")
  const spec = ENTRY_SPECS[entry.kind]
  if (!spec) throw new SchemaError("unknown entry kind: " + String(entry.kind))
  if (!nonEmpty(entry.id)) throw new SchemaError(entry.kind + ": id must be a non-empty string")
  if (!nonEmpty(entry.at)) throw new SchemaError(entry.kind + ": at must be a non-empty ISO timestamp")
  const allowed = new Set(["id", "kind", "at", ...Object.keys(spec.required), ...Object.keys(spec.optional)])
  for (const key of Object.keys(entry)) if (!allowed.has(key)) throw new SchemaError(entry.kind + ": unknown field " + key)
  for (const [key, test] of Object.entries(spec.required)) {
    if (!Object.hasOwn(entry, key)) throw new SchemaError(entry.kind + ": missing " + key)
    if (!test(entry[key])) throw new SchemaError(entry.kind + ": invalid " + key)
  }
  for (const [key, test] of Object.entries(spec.optional)) {
    if (entry[key] !== undefined && !test(entry[key])) throw new SchemaError(entry.kind + ": invalid " + key)
  }
  if (entry.kind === "claim") for (const check of entry.checks) validateCheck(check)
  if (entry.kind === "command") validateCommand(entry)
  return entry
}

function validateCommand(entry) {
  if (entry.command === "waive" && !entry.waivedIds) throw new SchemaError("command waive: missing waivedIds")
  if (entry.command === "override" && !entry.reviewId) throw new SchemaError("command override: missing reviewId")
  if (entry.command === "waive" && entry.reviewId) throw new SchemaError("command waive: reviewId is not allowed")
  if (entry.command === "override" && entry.waivedIds) throw new SchemaError("command override: waivedIds is not allowed")
  if (entry.command === "consent" && !entry.claimDigest) throw new SchemaError("command consent: missing claimDigest")
  if ((entry.command === "override" || entry.command === "reanchor") && entry.claimDigest) throw new SchemaError("command " + entry.command + ": claimDigest is not allowed")
  if (entry.command === "consent" && (entry.waivedIds || entry.reviewId)) throw new SchemaError("command consent: waivedIds/reviewId are not allowed")
  if (entry.command === "reanchor" && (entry.waivedIds || entry.reviewId)) throw new SchemaError("command reanchor: waivedIds/reviewId are not allowed")
}

export function claimDigest(claim) {
  return digest({ kind: "claim", claim: claim.claim, checks: claim.checks })
}