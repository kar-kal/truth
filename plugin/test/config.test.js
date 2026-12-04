import test from "node:test"
import assert from "node:assert/strict"
import { DEFAULTS, MIN_REVIEWER_STEPS, ConfigError, resolveConfig } from "../src/core/config.js"

const rejects = (options, pattern) => {
  assert.throws(() => resolveConfig(options), (error) => error instanceof ConfigError && pattern.test(error.message))
}

test("by default the reviewers carry no step budget and the documented defaults hold", () => {
  const config = resolveConfig()
  assert.equal(config.reviewerSteps, null)
  assert.deepEqual({ ...config.lock }, { leaseMs: 5000, waitMs: 5000, pollMs: 50 })
  assert.equal(config.casesDir, null)
  assert.equal(config.ledgerLimit, 10)
  assert.equal(config.approvalBytes, 32)
  assert.ok(Object.isFrozen(config))
  assert.ok(Object.isFrozen(config.lock))
  assert.deepEqual({ ...resolveConfig({}).lock }, { ...DEFAULTS.lock })
})

test("a misspelled option is rejected instead of ignored", () => {
  rejects({ reviewerStep: 20 }, /unknown option\(s\): reviewerStep\. Known options: reviewerSteps, lock, casesDir, ledgerLimit, approvalBytes/)
  rejects({ lock: { leeseMs: 1000 } }, /unknown lock option\(s\): leeseMs\. Known options: leaseMs, waitMs, pollMs/)
  // A name that merely exists on Object.prototype is not an option.
  rejects({ toString: "x" }, /unknown option\(s\): toString/)
  rejects({ lock: { constructor: 1 } }, /unknown lock option\(s\): constructor/)
  rejects(null, /options must be an object, got null/)
  rejects({ lock: 5 }, /lock must be an object, got 5/)
})

test("a configured reviewer budget must leave room to read, check and record", () => {
  assert.equal(resolveConfig({ reviewerSteps: MIN_REVIEWER_STEPS }).reviewerSteps, MIN_REVIEWER_STEPS)
  rejects({ reviewerSteps: MIN_REVIEWER_STEPS - 1 }, /reviewerSteps must be between 4 and 1000, got 3/)
  rejects({ reviewerSteps: 6.5 }, /reviewerSteps must be an integer, got 6\.5/)
  assert.equal(resolveConfig({ reviewerSteps: null }).reviewerSteps, null)
})

test("lock timings are bounded and the lease outlasts several polls", () => {
  const { lock } = resolveConfig({ lock: { leaseMs: 2000, waitMs: 3000, pollMs: 100 } })
  assert.deepEqual({ ...lock }, { leaseMs: 2000, waitMs: 3000, pollMs: 100 })
  // A fail-fast contender is a legitimate configuration.
  assert.deepEqual({ ...resolveConfig({ lock: { waitMs: 1 } }).lock }, { leaseMs: 5000, waitMs: 1, pollMs: 50 })
  rejects({ lock: { pollMs: 4 } }, /lock\.pollMs must be between 5 and 1000, got 4/)
  rejects({ lock: { leaseMs: 99 } }, /lock\.leaseMs must be between 100 and 3600000, got 99/)
  rejects({ lock: { leaseMs: 100, pollMs: 50 } }, /lock\.leaseMs must be at least 4 x lock\.pollMs/)
})

test("casesDir, ledgerLimit and approvalBytes are validated", () => {
  assert.equal(resolveConfig({ casesDir: "cases" }).casesDir, "cases")
  rejects({ casesDir: "   " }, /casesDir must be a non-empty path or null/)
  assert.equal(resolveConfig({ ledgerLimit: 1 }).ledgerLimit, 1)
  rejects({ ledgerLimit: 0 }, /ledgerLimit must be between 1 and 1000, got 0/)
  rejects({ approvalBytes: 15 }, /approvalBytes must be between 16 and 256, got 15/)
})

test("the ceilings are real bounds, not decoration", () => {
  rejects({ reviewerSteps: 1001 }, /reviewerSteps must be between 4 and 1000, got 1001/)
  rejects({ ledgerLimit: 1001 }, /ledgerLimit must be between 1 and 1000, got 1001/)
  rejects({ approvalBytes: 257 }, /approvalBytes must be between 16 and 256, got 257/)
  rejects({ lock: { leaseMs: 3_600_001 } }, /lock\.leaseMs must be between 100 and 3600000, got 3600001/)
  rejects({ lock: { pollMs: 1001 } }, /lock\.pollMs must be between 5 and 1000, got 1001/)
})