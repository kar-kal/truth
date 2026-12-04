// core/ledger.js — pure, append-only ledger operations over an entries array (AD-4).
// Ids are minted here and never accepted as input. Entries are immutable once appended:
// corrections are new entries referencing old ones, waivers and budget resets are
// append-only command entries, and in-place edits are caught by the chain head.
// Provenance is written from the tool context, never from tool input (v7; P0 probe on
// case-20261204-lb196 confirmed the context shape). No I/O.
import { digest } from "./entries.js"

export function ledgerError(message) {
  const e = new Error(message)
  e.code = "LEDGER_INVALID"
  return e
}

const PREFIX = { evidence: "E", falsify: "X", hypothesis: "H", verdict: "V", review: "R", command: "C", classification: "L", consent: "N", calibration: "T", replication: "P" }

// The id prefixes are shared with the migration (A10), which mints ids for entries it
// constructs from legacy records.
export const ID_PREFIX = PREFIX

export function mintId(entries, prefix) {
  const max = entries.reduce((m, e) => String(e.id).startsWith(prefix) ? Math.max(m, Number.parseInt(String(e.id).slice(prefix.length), 10) || 0) : m, 0)
  return prefix + (max + 1)
}

function mint(entries, kind) {
  return mintId(entries, PREFIX[kind])
}
const CHECKS = ["verified", "unverified", "legacy"]

const str = (v) => typeof v === "string" && v.trim().length > 0
const at = (t) => t ?? new Date().toISOString()

function append(entries, entry) {
  return [...entries, entry]
}

export function addEvidence(entries, input, provenance, at2) {
  if (!str(input.source) || !str(input.ref) || !str(input.claim)) throw ledgerError("evidence needs non-empty source, ref and claim")
  if (!CHECKS.includes(provenance?.check)) throw ledgerError("provenance.check must be verified | unverified | legacy")
  const entry = { id: mint(entries, "evidence"), kind: "evidence", source: input.source, ref: input.ref, claim: input.claim, at: at(at2), provenance }
  if (str(input.accessedAt)) entry.accessedAt = input.accessedAt
  if (str(input.version)) entry.version = input.version
  return append(entries, entry)
}

export function addFalsify(entries, input, provenance, at2) {
  if (!str(input.counterexample)) throw ledgerError("falsify needs a counterexample")
  if (!["survives", "withstood"].includes(input.outcome)) throw ledgerError("outcome must be survives | withstood")
  if (input.resolves) {
    const target = entries.find((e) => e.kind === "falsify" && e.id === input.resolves)
    if (!target) throw ledgerError("resolves must name an existing falsify entry")
    if (target.outcome !== "survives") throw ledgerError("resolves must name a survives counterexample")
    if (input.outcome !== "withstood") throw ledgerError("a resolving entry must itself be withstood")
  }
  const entry = { id: mint(entries, "falsify"), kind: "falsify", counterexample: input.counterexample, outcome: input.outcome, at: at(at2), provenance }
  if (input.resolves) entry.resolves = input.resolves
  return append(entries, entry)
}

export function addHypothesis(entries, input, provenance, at2) {
  if (!str(input.hypothesis) || !str(input.prediction)) throw ledgerError("hypothesis needs hypothesis and prediction")
  const entry = { id: mint(entries, "hypothesis"), kind: "hypothesis", hypothesis: input.hypothesis, prediction: input.prediction, at: at(at2), provenance }
  for (const f of ["testDesign", "controls", "uncertainty", "alternatives"]) {
    if (str(input[f])) entry[f] = input[f]
  }
  return append(entries, entry)
}

export function addVerdict(entries, input, provenance, at2) {
  if (!str(input.claim)) throw ledgerError("verdict needs a claim")
  if (typeof input.confidence !== "number" || !(input.confidence >= 0 && input.confidence <= 1)) throw ledgerError("confidence must be within [0,1]")
  if (!["INSUFFICIENT", "CONTESTED", "PROBABLE", "FOUND"].includes(input.status)) throw ledgerError("unknown requested status")
  const entry = { id: mint(entries, "verdict"), kind: "verdict", claim: input.claim, confidence: input.confidence, status: input.status, at: at(at2), provenance }
  if (str(input.falsificationTest)) entry.falsificationTest = input.falsificationTest
  return append(entries, entry)
}

// A partial review is superseded by a later non-partial review of the same role that
// names it; the supersession consumes no budget slot (AD-4).
export function supersededPartialIds(entries) {
  const s = new Set()
  entries.forEach((r, i) => {
    if (r.kind === "review" && r.partial !== true && r.addresses) {
      const t = entries.find((x) => x.kind === "review" && x.id === r.addresses)
      if (t && t.partial === true && t.reviewer === r.reviewer && entries.indexOf(t) < i) s.add(t.id)
    }
  })
  return s
}

function lastRereviewIndex(entries) {
  let last = -1
  entries.forEach((e, i) => { if (e.kind === "command" && e.command === "rereview") last = i })
  return last
}

// Recorded reviews per (role, content key) since the last rereview; a superseded partial
// does not count.
export function reviewBudgetUsed(entries, reviewer, k) {
  const superseded = supersededPartialIds(entries)
  const last = lastRereviewIndex(entries)
  return entries.filter((e, i) =>
    i > last && e.kind === "review" && e.reviewer === reviewer && e.reviewedKey === k && !superseded.has(e.id)
  ).length
}

export function addReview(entries, input, provenance, opts) {
  const reviewerIds = opts?.reviewerIds
  const at2 = opts?.at
  if (!Array.isArray(reviewerIds) || !reviewerIds.includes(input.reviewer)) throw ledgerError("unknown reviewer role")
  if (!["support", "challenge", "neutral"].includes(input.verdict)) throw ledgerError("verdict must be support | challenge | neutral")
  if (!str(input.reviewedKey)) throw ledgerError("review needs reviewedKey")
  const partial = input.partial === true
  const addresses = input.addresses
  let isSupersession = false
  if (addresses) {
    const t = entries.find((x) => x.kind === "review" && x.id === addresses)
    if (!t) throw ledgerError("addresses must name an existing review")
    if (t.reviewer !== input.reviewer) throw ledgerError("only the same role may address its own review")
    if (partial) throw ledgerError("a superseding or lifting review must be non-partial")
    if (t.partial === true) {
      // superseding own partial: the full review takes its place, any verdict
      if (input.reviewedKey !== t.reviewedKey) throw ledgerError("a supersession must target the same content key")
      isSupersession = true
    } else if (t.verdict === "challenge") {
      if (input.verdict !== "support") throw ledgerError("lifting a challenge requires a support")
      if (t.reviewedKey === input.reviewedKey) throw ledgerError("a lift is only valid after a content change (the content key must differ)")
    } else {
      throw ledgerError("addresses must name the role's own challenge or own partial review")
    }
  }
  const used = reviewBudgetUsed(entries, input.reviewer, input.reviewedKey)
  if (used >= 2 && !isSupersession) throw ledgerError("review budget exhausted for this role and content key (max 2; /case rereview resets it)")
  const entry = {
    id: mint(entries, "review"), kind: "review",
    reviewer: input.reviewer, verdict: input.verdict, note: input.note ?? "",
    partial, reviewedKey: input.reviewedKey,
    at: at(at2), provenance,
  }
  if (addresses) entry.addresses = addresses
  if (input.replication) entry.replication = input.replication
  return append(entries, entry)
}

// /case rereview's ledger half: an append-only command entry that waives unverified or
// legacy entries (they never count afterwards, and no longer depress the status) and
// resets the review budget for keys recorded afterwards.
export function recordRereview(entries, input, provenance, at2) {
  if (provenance?.origin !== "command") throw ledgerError("rereview may only be recorded as a human command")
  const waivedIds = input.waivedIds ?? []
  for (const id of waivedIds) {
    const e = entries.find((x) => x.id === id)
    if (!e) throw ledgerError("waive target missing: " + id)
    const c = e.provenance?.check
    if (c !== "unverified" && c !== "legacy") throw ledgerError("only unverified or legacy entries can be waived: " + id)
  }
  return append(entries, { id: mint(entries, "command"), kind: "command", command: "rereview", waivedIds, at: at(at2), provenance })
}

export function digestEntry(entry) {
  return digest(entry)
}

export function addClassification(entries, input, provenance, at2) {
  if (!str(input.truthType) || !str(input.rationale)) throw ledgerError("classification needs a truthType and a rationale")
  return append(entries, { id: mint(entries, "classification"), kind: "classification", truthType: input.truthType, rationale: input.rationale, at: at(at2), provenance })
}

// The investigator's own second-path verification. It is a record, not an AD-4
// replication: the replication that satisfies FOUND is a reviewer-entry field.
export function addReplication(entries, input, provenance, at2) {
  if (!str(input.method) || !str(input.result)) throw ledgerError("replication needs method and result")
  const entry = { id: mint(entries, "replication"), kind: "replication", method: input.method, result: input.result, at: at(at2), provenance }
  if (input.independent !== undefined) entry.independent = input.independent
  if (str(input.note)) entry.note = input.note
  return append(entries, entry)
}

// Consent and calibration are model-mediated in the default flow (AD-5): the engine
// marks them itself and never accepts a human-origin marker as input. A4 pins this.
export function addConsent(entries, input, at2) {
  if (!str(input.action) || !str(input.token) || !str(input.decision)) throw ledgerError("consent needs an action, a token and a decision")
  return append(entries, { id: mint(entries, "consent"), kind: "consent", action: input.action, token: input.token, decision: input.decision, flow: "model-mediated", at: at(at2) })
}

export function addCalibrate(entries, input, at2) {
  if (!str(input.decision)) throw ledgerError("calibration needs a decision")
  if (!entries.some((e) => e.kind === "verdict")) throw ledgerError("cannot calibrate a case without a verdict")
  const entry = { id: mint(entries, "calibration"), kind: "calibration", decision: input.decision, flow: "model-mediated", at: at(at2) }
  if (str(input.note)) entry.note = input.note
  return append(entries, entry)
}
