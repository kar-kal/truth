import test from "node:test"
import assert from "node:assert/strict"
import { addClaim, addCommand, addObservation, addReview } from "../src/core/ledger.js"
import { project } from "../src/core/projection.js"
import { derive } from "../src/core/policy.js"
import { STATUSES } from "../src/core/constants.js"
import { genesisHash, rowHash, verifyChain } from "../src/core/chain.js"

const at = "2026-12-06T00:00:00.000Z"

function rng(seed) {
  return () => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const pick = (random, list) => list[Math.floor(random() * list.length)]
const CHECKS = [
  { id: "c1", type: "file-exists", path: "a.txt" },
  { id: "c2", type: "file-contains", path: "a.txt", pattern: "x" },
  { id: "c3", type: "command", command: "exit 0" },
]
const HASHES = ["a".repeat(64), "b".repeat(64), "c".repeat(64)]

test("random operation sequences preserve the chain and the derivation invariants", () => {
  for (let seed = 1; seed <= 25; seed += 1) {
    const random = rng(seed)
    const header = { id: "case-20261206-abcdef", question: "property", createdAt: at }
    let entries = addClaim([], { claim: "base", checks: CHECKS, origin: "human" }, at)
    for (let step = 0; step < 40; step += 1) {
      const previous = entries
      const op = random()
      try {
        if (op < 0.5) {
          entries = addObservation(entries, {
            checkId: pick(random, CHECKS).id,
            ok: random() < 0.75,
            detail: "observed",
            outputSha256: pick(random, HASHES),
          }, at)
        } else if (op < 0.7) {
          entries = addReview(entries, { reviewer: "skeptic", verdict: pick(random, ["support", "challenge"]), note: "note" }, at)
        } else if (op < 0.85) {
          entries = addCommand(entries, { command: "waive", waivedIds: [pick(random, CHECKS).id], reason: "property" }, at)
        } else if (op < 0.95) {
          const challenge = project(entries).reviews.find((review) => review.verdict === "challenge" && !project(entries).overriddenReviewIds.has(review.id))
          if (challenge) entries = addCommand(entries, { command: "override", reviewId: challenge.id, reason: "property" }, at)
        } else {
          entries = addClaim(entries, { claim: "next " + step, checks: CHECKS, origin: "model" }, at)
        }
      } catch (error) {
        assert.equal(error.code, "LEDGER_INVALID", error.message)
        continue
      }
      assert.deepEqual(entries.slice(0, previous.length), previous)
      let hash = genesisHash(header)
      const rows = entries.map((entry) => {
        const row = { e: entry, h: rowHash(entry, hash) }
        hash = row.h
        return row
      })
      assert.equal(verifyChain(header, rows).ok, true)
      const projection = project(entries)
      const result = derive(projection)
      assert.ok(STATUSES.includes(result.status), result.status)
      if (result.status === "VERIFIED") {
        for (const check of projection.latestClaim.checks) {
          if (projection.waivedIds.has(check.id)) continue
          assert.equal(projection.latestObs(check.id)?.ok, true)
          if (!check.volatile) assert.ok(projection.replicatedIds.has(check.id), check.id + " replicated")
        }
        assert.equal(projection.activeChallenges.length, 0)
      }
      const violated = projection.latestClaim.checks.some((check) => {
        if (projection.waivedIds.has(check.id)) return false
        const observation = projection.latestObs(check.id)
        return observation && !observation.ok
      })
      if (violated) assert.equal(result.status, "REFUTED")
    }
  }
})