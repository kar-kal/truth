import test from "node:test"
import assert from "node:assert/strict"
import { DEFAULTS, MIN_REVIEWER_STEPS, ConfigError, resolveConfig } from "../src/config.js"

const rejects = (options, pattern) => {
  assert.throws(() => resolveConfig(options), (error) => error instanceof ConfigError && pattern.test(error.message))
}

test("by default the reviewers inherit the platform step budget", () => {
  const config = resolveConfig()
  assert.equal(config.reviewerSteps, null)
  assert.ok(Object.isFrozen(config))
  assert.ok(Object.isFrozen(config.lock))
  assert.deepEqual({ ...config.lock }, { ...DEFAULTS.lock })
})

test("a misspelled option is rejected instead of ignored", () => {
  rejects({ reviewerStep: 20 }, /unknown option\(s\): reviewerStep\. Known options: reviewerSteps, lock, casesDir, ledgerLimit, approvalBytes/)
  rejects({ lock: { leeseMs: 1000 } }, /unknown lock option\(s\): leeseMs\. Known options: leaseMs, waitMs, pollMs/)
  rejects(null, /options must be an object, got null/)
  rejects({ lock: 5 }, /lock must be an object, got 5/)
})

test("a configured reviewer budget must leave room to read, check and record", () => {
  assert.equal(resolveConfig({ reviewerSteps: MIN_REVIEWER_STEPS }).reviewerSteps, MIN_REVIEWER_STEPS)
  rejects({ reviewerSteps: MIN_REVIEWER_STEPS - 1 }, /reviewerSteps must be between 4 and 1000, got 3/)
  rejects({ reviewerSteps: 6.5 }, /reviewerSteps must be an integer, got 6\.5/)
  assert.equal(resolveConfig({ reviewerSteps: null }).reviewerSteps, null)
})

test("lock timings are bounded and consistent with each other", () => {
  const { lock } = resolveConfig({ lock: { leaseMs: 2000, waitMs: 3000, pollMs: 100 } })
  assert.deepEqual({ ...lock }, { leaseMs: 2000, waitMs: 3000, pollMs: 100 })
  rejects({ lock: { pollMs: 0 } }, /lock\.pollMs must be between 5 and 1000, got 0/)
  rejects({ lock: { leaseMs: 100, pollMs: 50 } }, /lock\.leaseMs must be at least 4 x lock\.pollMs/)
  rejects({ lock: { waitMs: 10 } }, /lock\.waitMs must be at least lock\.pollMs/)
})

test("casesDir, ledgerLimit and approvalBytes are validated", () => {
  assert.equal(resolveConfig({ casesDir: "/tmp/truth-cases" }).casesDir, "/tmp/truth-cases")
  rejects({ casesDir: "   " }, /casesDir must be a non-empty path or null/)
  assert.equal(resolveConfig({ ledgerLimit: 1 }).ledgerLimit, 1)
  rejects({ ledgerLimit: 0 }, /ledgerLimit must be between 1 and 1000, got 0/)
  rejects({ approvalBytes: 4 }, /approvalBytes must be between 16 and 256, got 4/)
})
