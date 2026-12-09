// State transitions over the append-only ledger. Shape validation lives in schema.js;
// every operation returns a new array and nothing is edited or deleted.
import { validateCheck, validateEntry } from "./schema.js"
import { ENTRY_PREFIX, COMMAND_NAMES, REVIEW_VERDICTS } from "./constants.js"
import { project } from "./projection.js"

export class LedgerError extends Error {
  constructor(message) {
    super(message)
    this.name = "LedgerError"
    this.code = "LEDGER_INVALID"
  }
}

const nonEmpty = (value) => typeof value === "string" && value.trim().length > 0

export function mintId(entries, kind) {
  const prefix = ENTRY_PREFIX[kind]
  if (!prefix) throw new LedgerError("unknown entry kind: " + kind)
  let max = 0
  for (const entry of entries) {
    if (typeof entry.id !== "string" || !entry.id.startsWith(prefix)) continue
    const suffix = entry.id.slice(prefix.length)
    if (/^\d+$/.test(suffix)) max = Math.max(max, Number(suffix))
  }
  return prefix + (max + 1)
}

function make(entries, kind, at, fields) {
  const entry = { id: mintId(entries, kind), kind, at, ...fields }
  validateEntry(entry)
  return entry
}

export function addClaim(entries, input, at) {
  if (!nonEmpty(input.claim)) throw new LedgerError("a claim needs a non-empty statement")
  if (!Array.isArray(input.checks) || input.checks.length === 0) throw new LedgerError("a claim needs at least one check")
  const origin = input.origin ?? "model"
  if (origin !== "model" && origin !== "human") throw new LedgerError("origin must be model or human")
  const checks = input.checks.map((check) => validateCheck(check))
  const seen = new Set()
  for (const check of checks) {
    if (seen.has(check.id)) throw new LedgerError("duplicate check id: " + check.id)
    seen.add(check.id)
  }
  return [...entries, make(entries, "claim", at, { claim: input.claim, origin, checks, ...(nonEmpty(input.session) ? { session: input.session } : {}) })]
}

export function addObservation(entries, input, at) {
  const projection = project(entries)
  const claim = projection.latestClaim
  if (!claim) throw new LedgerError("no claim to observe; record a claim first")
  if (input.expectedClaimDigest && input.expectedClaimDigest !== projection.claimDigest) {
    throw new LedgerError("the claim changed while its checks were running; nothing was recorded - run again")
  }
  const check = claim.checks.find((candidate) => candidate.id === input.checkId)
  if (!check) throw new LedgerError("check " + input.checkId + " is not part of the latest claim " + claim.id)
  if (typeof input.ok !== "boolean") throw new LedgerError("an observation needs the boolean ok (whether the expectation was met)")
  if (!nonEmpty(input.detail)) throw new LedgerError("an observation needs a detail")
  const run = (projection.byCheck.get(check.id)?.length ?? 0) + 1
  return [...entries, make(entries, "observation", at, {
    claimId: claim.id,
    checkId: check.id,
    expect: check.expect,
    ok: input.ok,
    detail: input.detail,
    run,
    ...(input.outputSha256 ? { outputSha256: input.outputSha256 } : {}),
    ...(input.blob ? { blob: input.blob } : {}),
    ...(typeof input.durationMs === "number" ? { durationMs: input.durationMs } : {}),
  })]
}

export function addReview(entries, input, at) {
  const projection = project(entries)
  if (!projection.latestClaim) throw new LedgerError("no claim to review")
  if (!REVIEW_VERDICTS.includes(input.verdict)) throw new LedgerError("review verdict must be support or challenge")
  if (!nonEmpty(input.note)) throw new LedgerError("a review needs a note")
  if (!nonEmpty(input.reviewer)) throw new LedgerError("a review needs a reviewer")
  if (input.claimDigest && input.claimDigest !== projection.claimDigest) {
    throw new LedgerError("the review is stale: the claim changed; reread and bind to " + projection.claimDigest)
  }
  return [...entries, make(entries, "review", at, {
    reviewer: input.reviewer,
    verdict: input.verdict,
    note: input.note,
    claimDigest: projection.claimDigest,
    ...(nonEmpty(input.session) ? { session: input.session } : {}),
    ...(nonEmpty(input.model) ? { model: input.model } : {}),
  })]
}

export function addCommand(entries, input, at) {
  const projection = project(entries)
  if (!COMMAND_NAMES.includes(input.command)) throw new LedgerError("unknown command: " + String(input.command))
  if (!nonEmpty(input.reason)) throw new LedgerError("a command needs a reason")
  if (input.command === "waive") {
    if (!Array.isArray(input.waivedIds) || input.waivedIds.length === 0) throw new LedgerError("waive needs waivedIds")
    const claim = projection.latestClaim
    for (const id of input.waivedIds) {
      if (!claim || !claim.checks.some((check) => check.id === id)) {
        throw new LedgerError("waive target is not a check of the latest claim: " + id)
      }
    }
  }
  if (input.command === "consent" && !projection.latestClaim) {
    throw new LedgerError("consent needs a claim to consent to")
  }
  if (input.command === "override") {
    if (!nonEmpty(input.reviewId)) throw new LedgerError("override needs reviewId")
    const target = projection.byId.get(input.reviewId)
    if (!target || target.kind !== "review") throw new LedgerError("override target is not a review: " + input.reviewId)
    if (target.verdict !== "challenge") throw new LedgerError("override only rules on a challenge review")
  }
  return [...entries, make(entries, "command", at, {
    command: input.command,
    reason: input.reason,
    ...(input.waivedIds ? { waivedIds: [...input.waivedIds] } : {}),
    ...(input.reviewId ? { reviewId: input.reviewId } : {}),
    ...((input.command === "consent" || input.command === "waive") ? { claimDigest: projection.claimDigest } : {}),
  })]
}