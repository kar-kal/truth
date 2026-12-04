// One registry of entry shapes. Tools, the ledger, K, the renderer and the projector
// all read this file, so a field cannot exist in one layer and silently drift in another.
import {
  TRUTH_TYPES, PREDICTION_OUTCOMES, REVIEW_VERDICTS, CONSENT_DECISIONS,
  CALIBRATION_DECISIONS, STATUSES, FALSIFY_OUTCOMES, REPLICATION_OUTCOMES,
  COMMAND_NAMES, ENTRY_PREFIX, EVIDENCE_TIERS,
} from "./constants.js"
import { REVIEWER_IDS } from "./roles.js"
import { canonical, digest } from "./chain.js"

export class SchemaError extends Error {
  constructor(message) {
    super(message)
    this.name = "SchemaError"
    this.code = "LEDGER_INVALID"
  }
}

const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value)
const nonEmpty = (value) => typeof value === "string" && value.trim().length > 0

const s = {
  string: { kind: "string", test: nonEmpty, describe: "non-empty string" },
  number: { kind: "number", test: (value) => typeof value === "number" && Number.isFinite(value), describe: "finite number" },
  confidence: { kind: "number", test: (value) => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1, describe: "number in [0,1]" },
  boolean: { kind: "boolean", test: (value) => typeof value === "boolean", describe: "boolean" },
  strings: { kind: "strings", test: (value) => Array.isArray(value) && value.length > 0 && value.every(nonEmpty), describe: "non-empty array of non-empty strings" },
  oneOf: (values) => ({ kind: "enum", test: (value) => values.includes(value), describe: "one of " + values.join("|") }),
  object: (shape) => ({ kind: "object", test: (value) => objectTest(value, shape), describe: "object" }),
}

function objectTest(value, shape) {
  if (!isRecord(value)) return false
  const keys = Object.keys(value)
  if (keys.some((key) => !Object.hasOwn(shape, key))) return false
  return Object.entries(shape).every(([key, spec]) => {
    if (spec.optional && value[key] === undefined) return true
    return spec.test(value[key])
  })
}

const replicationShape = {
  call: s.string,
  outputRef: s.string,
  predicted: s.string,
  outcome: s.oneOf(REPLICATION_OUTCOMES),
  check: { ...s.oneOf(["declared", "verified", "unverified"]), optional: true },
}

const caseRefShape = {
  id: s.string,
  key: s.string,
  status: s.oneOf(STATUSES),
  at: { ...s.string, optional: true },
}

export const SPECS = Object.freeze({
  classification: {
    prefix: ENTRY_PREFIX.classification,
    label: "classification",
    required: { truthType: s.oneOf(TRUTH_TYPES), rationale: s.string },
    optional: {},
    k: "latest",
    content: ["truthType", "rationale"],
  },
  hypothesis: {
    prefix: ENTRY_PREFIX.hypothesis,
    label: "hypothesis",
    required: { hypothesis: s.string, prediction: s.string, testDesign: s.string },
    optional: { controls: s.string, uncertainty: s.string, alternatives: s.string },
    k: "latest",
    content: ["hypothesis", "prediction", "testDesign", "controls", "uncertainty", "alternatives"],
  },
  evidence: {
    prefix: ENTRY_PREFIX.evidence,
    label: "evidence",
    required: { source: s.string, ref: s.string, claim: s.string, tier: s.oneOf(EVIDENCE_TIERS) },
    optional: { accessedAt: s.string, version: s.string, caseRef: s.object(caseRefShape) },
    k: "all",
    content: ["source", "ref", "claim", "tier", "accessedAt", "version", "caseRef"],
  },
  falsify: {
    prefix: ENTRY_PREFIX.falsify,
    label: "counterexample",
    required: { counterexample: s.string, outcome: s.oneOf(FALSIFY_OUTCOMES) },
    optional: { resolves: s.string },
    k: "all",
    content: ["counterexample", "outcome", "resolves"],
  },
  replication: {
    prefix: ENTRY_PREFIX.replication,
    label: "replication",
    required: { method: s.string, result: s.string },
    optional: { independent: s.boolean, note: s.string, call: s.string, outputRef: s.string },
    k: null,
    content: [],
  },
  verdict: {
    prefix: ENTRY_PREFIX.verdict,
    label: "verdict",
    required: {
      claim: s.string,
      confidence: s.confidence,
      status: s.oneOf(STATUSES),
      falsificationTest: s.string,
      predictionOutcome: s.oneOf(PREDICTION_OUTCOMES),
    },
    optional: {},
    k: "current",
    content: ["claim", "confidence", "status", "falsificationTest", "predictionOutcome"],
  },
  review: {
    prefix: ENTRY_PREFIX.review,
    label: "peer review",
    required: {
      verdict: s.oneOf(REVIEW_VERDICTS),
      note: s.string,
      reviewedKey: s.string,
      reviewer: s.oneOf(REVIEWER_IDS),
    },
    optional: {
      partial: s.boolean,
      addresses: s.string,
      replication: s.object(replicationShape),
    },
    k: null,
    content: [],
  },
  calibration: {
    prefix: ENTRY_PREFIX.calibration,
    label: "calibration",
    required: { decision: s.oneOf(CALIBRATION_DECISIONS) },
    optional: { note: s.string, action: s.string },
    k: null,
    content: [],
  },
  consent: {
    prefix: ENTRY_PREFIX.consent,
    label: "consent",
    required: { action: s.string, token: s.string, decision: s.oneOf(CONSENT_DECISIONS) },
    optional: { note: s.string },
    k: null,
    content: [],
  },
  command: {
    prefix: ENTRY_PREFIX.command,
    label: "command",
    required: { command: s.oneOf(COMMAND_NAMES) },
    optional: {
      reason: s.string, waivedIds: s.strings, reviewId: s.string, verdictId: s.string,
      action: s.string, token: s.string, budgetKey: s.string, note: s.string,
    },
    k: null,
    content: [],
  },
})

const BASE = Object.freeze(["id", "kind", "at", "provenance"])

export function validateEntry(entry) {
  if (!isRecord(entry)) throw new SchemaError("entry must be an object")
  const spec = SPECS[entry.kind]
  if (!spec) throw new SchemaError("unknown entry kind: " + String(entry.kind))
  if (!nonEmpty(entry.id)) throw new SchemaError(spec.label + ": id must be a non-empty string")
  if (!nonEmpty(entry.at)) throw new SchemaError(spec.label + ": at must be a non-empty ISO timestamp")
  if (!isRecord(entry.provenance)) throw new SchemaError(spec.label + ": provenance is required")
  const allowed = new Set([...BASE, ...Object.keys(spec.required), ...Object.keys(spec.optional)])
  for (const key of Object.keys(entry)) {
    if (!allowed.has(key)) throw new SchemaError(spec.label + ": unknown field " + key)
  }
  for (const [key, field] of Object.entries(spec.required)) {
    if (!Object.hasOwn(entry, key)) throw new SchemaError(spec.label + ": missing " + key)
    if (!field.test(entry[key])) throw new SchemaError(spec.label + ": " + key + " must be " + field.describe)
  }
  for (const [key, field] of Object.entries(spec.optional)) {
    if (Object.hasOwn(entry, key) && entry[key] !== undefined && !field.test(entry[key])) {
      throw new SchemaError(spec.label + ": " + key + " must be " + field.describe)
    }
  }
  if (entry.kind === "command") validateCommand(entry)
  if (entry.kind === "review" && entry.addresses && !nonEmpty(entry.addresses)) {
    throw new SchemaError("peer review: addresses must name a review id")
  }
  return entry
}

function validateCommand(entry) {
  const need = (key) => {
    if (!nonEmpty(entry[key])) throw new SchemaError("command " + entry.command + ": missing " + key)
  }
  switch (entry.command) {
    case "waive": need("waivedIds"); break
    case "rereview": if (entry.waivedIds === undefined) entry.waivedIds = []; break
    case "overrule": need("reviewId"); need("reason"); break
    case "rollback": need("verdictId"); break
    case "act": need("action"); need("token"); break
    default: break
  }
}

export function contentOf(entry) {
  const spec = SPECS[entry.kind]
  if (!spec || !spec.k) return null
  const picked = { kind: entry.kind }
  for (const key of spec.content) if (entry[key] !== undefined) picked[key] = entry[key]
  return picked
}

export function contentDigest(entry) {
  const content = contentOf(entry)
  return content ? digest(content) : null
}

export function contentKey(parts) {
  return digest(canonical(parts))
}

export function summaryOf(entry) {
  switch (entry.kind) {
    case "classification": return entry.truthType + " — " + entry.rationale
    case "hypothesis": return entry.hypothesis
    case "evidence": return (entry.tier ?? "?") + " " + entry.source + " · " + entry.ref + " — " + entry.claim
    case "falsify": return entry.outcome + (entry.resolves ? " resolves " + entry.resolves : "") + " — " + entry.counterexample
    case "replication": return entry.method + " — " + entry.result
    case "verdict": return entry.status + " " + entry.confidence + " — " + entry.claim
    case "review": return entry.reviewer + " " + entry.verdict
      + (entry.provenance?.model ? " · " + entry.provenance.model : "")
      + (entry.replication ? " (replication " + entry.replication.outcome + ")" : "")
    case "calibration": return entry.decision + (entry.note ? " — " + entry.note : "")
    case "consent": return entry.decision + " — " + entry.action
    case "command": return entry.command + (entry.reason ? " — " + entry.reason : "")
    default: return String(entry.kind)
  }
}

export { nonEmpty, isRecord }
