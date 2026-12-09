import test from "node:test"
import { readdirSync, readFileSync } from "node:fs"
import assert from "node:assert/strict"
import { addClaim, addCommand, addObservation, addReview } from "../src/core/ledger.js"
import { project } from "../src/core/projection.js"
import { derive } from "../src/core/policy.js"
import { verifyChain, rowHash, genesisHash } from "../src/core/chain.js"
import { parseJournal, serializeJournal } from "../src/core/journal.js"

const at = "2026-12-06T00:00:00.000Z"
const check = (overrides = {}) => ({ id: "c1", type: "file-exists", path: "README.md", ...overrides })
const claimed = (checks = [check()]) => addClaim([], { claim: "README exists", checks, origin: "human" }, at)
const observed = (entries, ok = true, outputSha256 = "a".repeat(64), checkId = "c1") =>
  addObservation(entries, { checkId, ok, detail: "observed", outputSha256 }, at)
const status = (entries, options) => derive(project(entries), options).status

test("a claim alone is UNVERIFIED", () => {
  assert.equal(status(claimed()), "UNVERIFIED")
})

test("one run is PROBABLE; two matching runs are VERIFIED", () => {
  let entries = claimed()
  entries = observed(entries, true, "a".repeat(64))
  assert.equal(status(entries), "PROBABLE")
  entries = observed(entries, true, "a".repeat(64))
  assert.equal(status(entries), "VERIFIED")
})

test("a second run with a different output is not a replication", () => {
  let entries = claimed()
  entries = observed(entries, true, "a".repeat(64))
  entries = observed(entries, true, "b".repeat(64))
  assert.equal(status(entries), "PROBABLE")
})

test("a failed check is REFUTED", () => {
  const entries = observed(claimed(), false)
  assert.equal(status(entries), "REFUTED")
})

test("an adversarial check that unexpectedly passes is REFUTED", () => {
  const entries = claimed([check({ expect: "fail" })])
  const result = addObservation(entries, { checkId: "c1", ok: false, detail: "the file exists after all", outputSha256: "b".repeat(64) }, at)
  assert.equal(status(result), "REFUTED")
})

test("a challenge is CONTESTED until a human overrides it", () => {
  let entries = claimed()
  entries = observed(entries)
  entries = observed(entries)
  entries = addReview(entries, { reviewer: "skeptic", verdict: "challenge", note: "the path may be wrong" }, at)
  assert.equal(status(entries), "CONTESTED")
  entries = addCommand(entries, { command: "override", reviewId: "R1", reason: "the human checked the path" }, at)
  assert.equal(status(entries), "VERIFIED")
})

test("a review is bound to the current claim digest", () => {
  let entries = claimed()
  const stale = project(entries).claimDigest
  entries = addClaim(entries, { claim: "changed", checks: [check()], origin: "human" }, at)
  assert.throws(() => addReview(entries, { reviewer: "skeptic", verdict: "support", note: "x", claimDigest: stale }, at), /stale/)
})

test("a waived check is ignored but listed", () => {
  let entries = claimed()
  entries = observed(entries, true, "a".repeat(64))
  entries = observed(entries, true, "a".repeat(64))
  entries = addClaim(entries, { claim: "two checks", checks: [check({ id: "c1" }), check({ id: "c2", path: "package.json" })], origin: "human" }, at)
  entries = observed(entries, true, "a".repeat(64), "c1")
  const result = derive(project(entries))
  assert.equal(result.status, "UNVERIFIED")
  entries = addCommand(entries, { command: "waive", waivedIds: ["c2"], reason: "package.json is not part of this claim" }, at)
  const waived = derive(project(entries))
  assert.equal(waived.status, "PROBABLE")
  assert.match(waived.reasons.join(" "), /waived check/)
})

test("duplicate check ids, unknown types and empty check lists are rejected", () => {
  assert.throws(() => claimed([check(), check()]), /duplicate check id/)
  assert.throws(() => claimed([check({ type: "vibes" })]), /unknown type/)
  assert.throws(() => claimed([]), /at least one check/)
})

test("an observation must name a check of the latest claim", () => {
  const entries = claimed()
  assert.throws(() => observed(entries, true, "a".repeat(64), "c9"), /not part of the latest claim/)
})

test("an override only rules on a challenge", () => {
  let entries = claimed()
  entries = addReview(entries, { reviewer: "skeptic", verdict: "support", note: "looks right" }, at)
  assert.throws(() => addCommand(entries, { command: "override", reviewId: "R1", reason: "x" }, at), /only rules on a challenge/)
})

test("no entry ever carries a status field", () => {
  let entries = claimed()
  entries = observed(entries)
  entries = observed(entries)
  entries = addReview(entries, { reviewer: "skeptic", verdict: "support", note: "ok" }, at)
  for (const entry of entries) assert.equal(Object.hasOwn(entry, "status"), false)
})

test("chain verification pinpoints the edited row", () => {
  const header = { id: "case-20261206-abc123", question: "q", createdAt: at }
  const entries = claimed()
  const rows = []
  let previous = genesisHash(header)
  for (const entry of entries) {
    const hash = rowHash(entry, previous)
    rows.push({ e: entry, h: hash })
    previous = hash
  }
  assert.equal(verifyChain(header, rows).ok, true)
  const tampered = JSON.parse(JSON.stringify(rows))
  tampered[0].e.claim = "edited outside the write path"
  const result = verifyChain(header, tampered)
  assert.equal(result.ok, false)
  assert.equal(result.brokenAt, 1)
})

test("the journal round-trips and rejects another format", () => {
  const header = { id: "case-20261206-abc123", question: "q", createdAt: at }
  const entries = claimed()
  let previous = genesisHash(header)
  const rows = entries.map((entry) => {
    const hash = rowHash(entry, previous)
    previous = hash
    return { e: entry, h: hash }
  })
  const text = serializeJournal(header, rows)
  const parsed = parseJournal(text)
  assert.equal(parsed.chain.ok, true)
  assert.equal(parsed.entries.length, entries.length)
  assert.throws(() => parseJournal('{"truth":"v0","id":"x"}\n'), /legacy|unsupported/)
})
test("command consent is bound to the claim digest", () => {
  let entries = claimed()
  assert.equal(project(entries).commandConsent, false)
  entries = addCommand(entries, { command: "consent", reason: "run the command check" }, at)
  assert.equal(project(entries).commandConsent, true)
  entries = addClaim(entries, { claim: "changed", checks: [check()], origin: "human" }, at)
  assert.equal(project(entries).commandConsent, false)
})

test("a claim with a session needs an independent support review for VERIFIED", () => {
  let entries = addClaim([], { claim: "with session", checks: [check()], origin: "model", session: "ses_a" }, at)
  entries = observed(entries, true, "a".repeat(64))
  entries = observed(entries, true, "a".repeat(64))
  assert.equal(status(entries), "PROBABLE")
  entries = addReview(entries, { reviewer: "skeptic", verdict: "support", note: "same session", session: "ses_a" }, at)
  assert.equal(status(entries), "PROBABLE")
  entries = addReview(entries, { reviewer: "skeptic", verdict: "support", note: "other session", session: "ses_b" }, at)
  assert.equal(status(entries), "VERIFIED")
})

test("a waiver is bound to its claim and does not carry to the next claim", () => {
  let entries = claimed()
  entries = addCommand(entries, { command: "waive", waivedIds: ["c1"], reason: "not relevant now" }, at)
  assert.deepEqual([...project(entries).waivedIds], ["c1"])
  entries = addClaim(entries, { claim: "v2", checks: [check({ id: "c1", path: "package.json" }), check({ id: "c2", path: "tsconfig.json" })], origin: "human" }, at)
  const projection = project(entries)
  assert.deepEqual([...projection.waivedIds], [])
  assert.deepEqual(projection.waivedChecks, [])
})

test("a legacy waiver without a digest binds to the claim current when it was issued", () => {
  let entries = claimed()
  entries = [...entries, { id: "K1", kind: "command", at, command: "waive", waivedIds: ["c1"], reason: "legacy" }]
  assert.deepEqual([...project(entries).waivedIds], ["c1"])
  entries = addClaim(entries, { claim: "v2", checks: [check()], origin: "human" }, at)
  assert.deepEqual([...project(entries).waivedIds], [])
})

test("the journal rejects rows whose entries fail schema validation", () => {
  const header = { id: "case-20261206-abc123", question: "q", createdAt: at }
  const bad = { ...claimed()[0], claim: "" }
  assert.throws(() => parseJournal(serializeJournal(header, [{ e: bad, h: "0".repeat(64) }])), /row 1 is invalid/)
  const smuggled = { ...claimed()[0], status: "VERIFIED" }
  assert.throws(() => parseJournal(serializeJournal(header, [{ e: smuggled, h: "0".repeat(64) }])), /row 1 is invalid/)
})

test("explicit optional check fields survive normalization as numbers", () => {
  const entries = addClaim([], {
    claim: "explicit optionals",
    checks: [
      { id: "c1", type: "command", command: "exit 3", expectedExit: 3 },
      { id: "c2", type: "http", url: "http://127.0.0.1:9/", expectedStatus: 201 },
    ],
    origin: "human",
  }, at)
  const [command, http] = entries[0].checks
  assert.equal(command.expectedExit, 3)
  assert.equal(http.expectedStatus, 201)
})

test("every non-volatile check must be replicated for VERIFIED", () => {
  let entries = claimed([check({ id: "c1" }), check({ id: "c2", path: "package.json" })])
  entries = observed(entries, true, "a".repeat(64), "c1")
  entries = observed(entries, true, "a".repeat(64), "c1")
  entries = observed(entries, true, "b".repeat(64), "c2")
  const result = derive(project(entries))
  assert.equal(result.status, "PROBABLE")
  assert.match(result.reasons.join(" "), /unreplicated check\(s\): c2/)
  entries = observed(entries, true, "b".repeat(64), "c2")
  assert.equal(status(entries), "VERIFIED")
})

test("a volatile check need not replicate, but one check still must", () => {
  let entries = claimed([check({ id: "c1" }), check({ id: "c2", path: "package.json", volatile: true })])
  entries = observed(entries, true, "a".repeat(64), "c1")
  entries = observed(entries, true, "a".repeat(64), "c1")
  entries = observed(entries, true, "b".repeat(64), "c2")
  const result = derive(project(entries))
  assert.equal(result.status, "VERIFIED")
  assert.match(result.reasons.join(" "), /volatile check\(s\) not replicated: c2/)

  let allVolatile = claimed([check({ volatile: true })])
  allVolatile = observed(allVolatile, true, "a".repeat(64))
  assert.equal(status(allVolatile), "PROBABLE")
  allVolatile = observed(allVolatile, true, "a".repeat(64))
  assert.equal(status(allVolatile), "VERIFIED")
})

test("only the last two runs can replicate", () => {
  let entries = claimed()
  entries = observed(entries, true, "a".repeat(64))
  entries = observed(entries, true, "b".repeat(64))
  entries = observed(entries, true, "a".repeat(64))
  assert.equal(status(entries), "PROBABLE")
  entries = observed(entries, true, "a".repeat(64))
  assert.equal(status(entries), "VERIFIED")
})

test("volatile is validated and legacy checks carry no volatile key", () => {
  assert.throws(() => claimed([check({ volatile: "yes" })]), /invalid volatile/)
  const legacy = claimed()[0].checks[0]
  assert.equal(Object.hasOwn(legacy, "volatile"), false)
  const marked = claimed([check({ volatile: true })])[0].checks[0]
  assert.equal(marked.volatile, true)
})

test("recorded acceptance ledgers still verify under the current rules", () => {
  const dir = new URL("../docs/acceptance/", import.meta.url)
  const files = readdirSync(dir).filter((name) => name.endsWith(".jsonl")).sort()
  assert.ok(files.length >= 2)
  for (const name of files) {
    const parsed = parseJournal(readFileSync(new URL(name, dir), "utf8"))
    assert.equal(parsed.chain.ok, true, name)
    assert.equal(derive(project(parsed.entries)).status, "VERIFIED", name)
  }
})

test("an observation can require the claim digest it was executed against", () => {
  const first = claimed()
  const digest = project(first).claimDigest
  const ok = addObservation(first, { checkId: "c1", ok: true, detail: "x", outputSha256: "a".repeat(64), expectedClaimDigest: digest }, at)
  assert.equal(ok.length, 2)
  const changed = addClaim(first, { claim: "changed", checks: [check()], origin: "human" }, at)
  assert.throws(
    () => addObservation(changed, { checkId: "c1", ok: true, detail: "x", expectedClaimDigest: digest }, at),
    /claim changed while its checks were running/,
  )
})

test("an active challenge is CONTESTED even before checks are observed", () => {
  let entries = claimed()
  entries = addReview(entries, { reviewer: "skeptic", verdict: "challenge", note: "not convinced yet" }, at)
  const result = derive(project(entries))
  assert.equal(result.status, "CONTESTED")
  assert.match(result.reasons.join(" "), /active challenge/)
})

test("a review records its model when supplied and omits it otherwise", () => {
  const withModel = addReview(claimed(), { reviewer: "skeptic", verdict: "support", note: "checked", model: "prov/model#slow" }, at)
  assert.equal(withModel.at(-1).model, "prov/model#slow")
  const without = addReview(claimed(), { reviewer: "skeptic", verdict: "support", note: "checked" }, at)
  assert.equal(Object.hasOwn(without.at(-1), "model"), false)
})
