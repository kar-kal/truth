// State transitions over the append-only ledger. Entry shapes live in schema.js; this
// file owns the rules that depend on other entries: budgets, stale review keys,
// fabricated resolutions and unconsented actions. Every operation mints an id and
// returns a new array; nothing is edited or deleted.
import { SPECS, validateEntry } from "./schema.js"
import { project } from "./projection.js"
import { REVIEW_BUDGET } from "./constants.js"

export class LedgerError extends Error {
  constructor(message) {
    super(message)
    this.name = "LedgerError"
    this.code = "LEDGER_INVALID"
  }
}

const isReview = (entry) => entry?.kind === "review"

export function mintId(entries, kind) {
  const spec = SPECS[kind]
  if (!spec) throw new LedgerError("unknown entry kind: " + kind)
  let max = 0
  for (const entry of entries) {
    if (typeof entry.id !== "string" || !entry.id.startsWith(spec.prefix)) continue
    const suffix = entry.id.slice(spec.prefix.length)
    if (/^\d+$/.test(suffix)) max = Math.max(max, Number(suffix))
  }
  return spec.prefix + (max + 1)
}

export function append(entries, kind, fields, provenance, at) {
  const entry = { id: mintId(entries, kind), kind, at, ...fields, provenance }
  validateEntry(entry)
  return [...entries, entry]
}

const str = (value) => typeof value === "string" && value.trim().length > 0

export function addClassification(entries, input, provenance, at) {
  return append(entries, "classification", {
    truthType: input.truthType,
    rationale: input.rationale,
  }, provenance, at)
}

export function addHypothesis(entries, input, provenance, at) {
  if (!str(input.prediction) || !str(input.testDesign)) {
    throw new LedgerError("a hypothesis needs an IF-THEN prediction and a read-only test design")
  }
  return append(entries, "hypothesis", {
    hypothesis: input.hypothesis,
    prediction: input.prediction,
    testDesign: input.testDesign,
    ...(input.controls ? { controls: input.controls } : {}),
    ...(input.uncertainty ? { uncertainty: input.uncertainty } : {}),
    ...(input.alternatives ? { alternatives: input.alternatives } : {}),
  }, provenance, at)
}

export function addEvidence(entries, input, provenance, at) {
  return append(entries, "evidence", {
    source: input.source,
    ref: input.ref,
    claim: input.claim,
    tier: input.tier,
    ...(input.accessedAt ? { accessedAt: input.accessedAt } : {}),
    ...(input.version ? { version: input.version } : {}),
    ...(input.caseRef ? { caseRef: input.caseRef } : {}),
    ...(input.artifact ? { artifact: input.artifact } : {}),
  }, provenance, at)
}

export function addFalsify(entries, input, provenance, at) {
  if (input.outcome === "withstood") {
    if (!str(input.resolves)) throw new LedgerError("a withstood counterexample must name the survives entry it answers")
    const target = entries.find((entry) => entry.id === input.resolves)
    if (!target || target.kind !== "falsify") throw new LedgerError("resolves must name an existing counterexample")
    if (target.outcome !== "survives") throw new LedgerError("resolves must name a counterexample with outcome survives")
  }
  if (input.outcome === "survives" && input.resolves) {
    throw new LedgerError("a survives counterexample cannot resolve another; record a withstood entry instead")
  }
  return append(entries, "falsify", {
    counterexample: input.counterexample,
    outcome: input.outcome,
    ...(input.resolves ? { resolves: input.resolves } : {}),
  }, provenance, at)
}

export function addReplication(entries, input, provenance, at) {
  return append(entries, "replication", {
    method: input.method,
    result: input.result,
    ...(typeof input.independent === "boolean" ? { independent: input.independent } : {}),
    ...(input.note ? { note: input.note } : {}),
    ...(input.call ? { call: input.call } : {}),
    ...(input.outputRef ? { outputRef: input.outputRef } : {}),
  }, provenance, at)
}

export function addVerdict(entries, input, provenance, at) {
  if (!str(input.falsificationTest)) throw new LedgerError("a verdict must say how it could be falsified")
  if (!str(input.predictionOutcome)) throw new LedgerError("a verdict must record predictionOutcome (confirmed|refuted|revised)")
  return append(entries, "verdict", {
    claim: input.claim,
    confidence: input.confidence,
    status: input.status,
    falsificationTest: input.falsificationTest,
    predictionOutcome: input.predictionOutcome,
  }, provenance, at)
}

const CHECKABLE = /https?:\/\/|\/|#[0-9]+|\b[0-9a-f]{7,40}\b|truth_[a-z_]+\b|\b(?:src|plugin|scripts|references|test)\/[A-Za-z0-9_.\/-]+/

export function addReview(entries, input, provenance, options) {
  const { reviewer, reviewerIds, at } = options
  if (!Array.isArray(reviewerIds) || !reviewerIds.includes(reviewer)) {
    throw new LedgerError("unknown reviewer role: " + String(reviewer))
  }
  const projection = project(entries)
  if (!str(input.reviewedKey)) throw new LedgerError("review needs reviewedKey (the current content key K)")
  if (input.reviewedKey !== projection.K) {
    throw new LedgerError("reviewedKey is stale: the current content key is " + projection.K + "; reread the case and bind the review to K")
  }
  if (projection.budget.remaining(reviewer) <= 0) {
    throw new LedgerError("review budget exhausted for " + reviewer + " on this content key (" + REVIEW_BUDGET + "); a human /case budget reset or a content change is required")
  }
  const partial = input.partial === true
  if (!partial && !CHECKABLE.test(input.note ?? "")) {
    throw new LedgerError("a full review note needs at least one checkable reference (URL, path, issue number, commit or tool call)")
  }
  if (input.addresses) {
    const target = entries.find((entry) => entry.id === input.addresses)
    if (!isReview(target)) throw new LedgerError("addresses must name an existing peer review")
    if (target.reviewer !== reviewer) throw new LedgerError("only the same role may address its own review")
    if (partial) throw new LedgerError("a superseding or lifting review must be non-partial")
    if (target.partial === true) {
      if (input.reviewedKey !== target.reviewedKey) throw new LedgerError("a supersession must target the same content key")
      if (input.verdict !== "support" && input.verdict !== "neutral") throw new LedgerError("a superseding review must be support or neutral")
    } else if (target.verdict === "challenge") {
      if (input.reviewedKey === target.reviewedKey) throw new LedgerError("a lift is only valid after the content key changes; on the same key the challenge stands until overruled")
      if (input.verdict !== "support") throw new LedgerError("a lift must be a support review")
    } else {
      throw new LedgerError("addresses must name the role's own partial review or challenge")
    }
  }
  if (input.replication?.replay?.matched === true && !str(input.replication.replay.outputSha256)) {
    throw new LedgerError("a matched replay needs outputSha256 (the hash of the observed output)")
  }
  const replication = input.replication
    ? {
        ...input.replication,
        check: input.replication.replay
          ? (input.replication.replay.matched === true ? "replayed" : "unverified")
          : "declared",
      }
    : undefined
  return append(entries, "review", {
    verdict: input.verdict,
    note: input.note,
    reviewedKey: input.reviewedKey,
    reviewer,
    ...(partial ? { partial: true } : {}),
    ...(input.addresses ? { addresses: input.addresses } : {}),
    ...(replication ? { replication } : {}),
  }, provenance, at)
}

export function addCalibration(entries, input, provenance, at) {
  return append(entries, "calibration", {
    decision: input.decision,
    ...(input.note ? { note: input.note } : {}),
    ...(input.action ? { action: input.action } : {}),
  }, provenance, at)
}

export function addConsent(entries, input, provenance, at, options = {}) {
  const projection = project(entries)
  const pending = projection.commands.filter((entry) => entry.command === "act"
    && entry.token === input.token && entry.action === input.action)
  if (pending.length === 0) throw new LedgerError("no matching pending action for this token and action; run /case act first")
  const act = pending[pending.length - 1]
  const consumed = projection.consents.some((entry) => entry.token === input.token)
  if (consumed) throw new LedgerError("this consent token was already recorded")
  const nowMs = typeof options.nowMs === "number" ? options.nowMs : Date.parse(at)
  const ttlMs = typeof options.ttlMs === "number" ? options.ttlMs : Infinity
  if (Number.isFinite(nowMs) && Number.isFinite(Date.parse(act.at)) && nowMs - Date.parse(act.at) > ttlMs) {
    throw new LedgerError("the pending action has expired; run /case act again")
  }
  return append(entries, "consent", {
    action: input.action,
    token: input.token,
    decision: input.decision,
    ...(input.note ? { note: input.note } : {}),
  }, provenance, at)
}

export function addCommand(entries, command, fields, provenance, at) {
  return append(entries, "command", { command, ...fields }, provenance, at)
}

export function assertWaivable(entries, ids) {
  const projection = project(entries)
  const missing = ids.filter((id) => !projection.byId.has(id))
  if (missing.length) throw new LedgerError("waive target missing: " + missing.join(", "))
  const notWaivable = ids.filter((id) => {
    const entry = projection.byId.get(id)
    return entry.provenance?.check !== "unverified" && entry.provenance?.check !== "legacy"
  })
  if (notWaivable.length) throw new LedgerError("only unverified or legacy entries can be waived: " + notWaivable.join(", "))
  return ids
}

export function assertOverrulable(entries, reviewId) {
  const target = project(entries).byId.get(reviewId)
  if (!target || target.kind !== "review") throw new LedgerError("overrule target must be a peer review: " + reviewId)
  return target
}

export function assertRollbackTarget(entries, verdictId) {
  const target = project(entries).byId.get(verdictId)
  if (!target || target.kind !== "verdict") throw new LedgerError("rollback target must be a verdict: " + verdictId)
  return target
}

