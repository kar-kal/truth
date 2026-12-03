// Operational parameters of the engine. Any value that changes runtime behavior lives here with a
// default, a bound and a reason; other modules must not embed such values. The defaults reproduce
// the behavior of the unconfigured plugin exactly.

// A reviewer must still be able to read the case, check one reference and record its review.
export const MIN_REVIEWER_STEPS = 4

export const DEFAULTS = Object.freeze({
  // Step budget of the two reviewer subagents. null leaves it unset, so they inherit the platform
  // default exactly like the built-in subagents. (A hard-coded 6 once cut both reviewers off
  // before either could record a review.)
  reviewerSteps: null,
  lock: Object.freeze({
    leaseMs: 5000, // how long a holder's claim stays valid without renewal
    waitMs: 5000, // how long a contender keeps trying before it gives up on the lock
    pollMs: 50, // how often a contender re-checks the lock file
  }),
  // Where case files live. null = <location directory>/.opencode/cases
  casesDir: null,
  // How many of the most recent cases `/case ledger` lists.
  ledgerLimit: 10,
  // Random bytes behind a consent token (shown to the human as hex).
  approvalBytes: 32,
})

export class ConfigError extends Error {
  constructor(message) {
    super(`truth config: ${message}`)
    this.name = "ConfigError"
  }
}

const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value)

function integer(value, name, min, max) {
  if (!Number.isInteger(value)) throw new ConfigError(`${name} must be an integer, got ${JSON.stringify(value)}`)
  if (value < min || value > max) throw new ConfigError(`${name} must be between ${min} and ${max}, got ${value}`)
  return value
}

function pick(known, given, where) {
  if (given === undefined) return {}
  if (!isRecord(given)) throw new ConfigError(`${where || "options"} must be an object, got ${JSON.stringify(given)}`)
  const unknown = Object.keys(given).filter((key) => !(key in known))
  if (unknown.length) {
    throw new ConfigError(
      `unknown ${where ? "lock " : ""}option(s): ${unknown.join(", ")}. Known options: ${Object.keys(known).join(", ")}`,
    )
  }
  return { ...given }
}

export function resolveConfig(options) {
  const given = pick(DEFAULTS, options, "")
  const lock = pick(DEFAULTS.lock, given.lock, "lock")
  const config = {
    reviewerSteps: given.reviewerSteps === undefined ? DEFAULTS.reviewerSteps : given.reviewerSteps,
    lock: { ...DEFAULTS.lock, ...lock },
    casesDir: given.casesDir === undefined ? DEFAULTS.casesDir : given.casesDir,
    ledgerLimit: given.ledgerLimit === undefined ? DEFAULTS.ledgerLimit : given.ledgerLimit,
    approvalBytes: given.approvalBytes === undefined ? DEFAULTS.approvalBytes : given.approvalBytes,
  }

  if (config.reviewerSteps !== null) integer(config.reviewerSteps, "reviewerSteps", MIN_REVIEWER_STEPS, 1000)
  integer(config.lock.leaseMs, "lock.leaseMs", 100, 3_600_000)
  integer(config.lock.waitMs, "lock.waitMs", 1, 3_600_000)
  integer(config.lock.pollMs, "lock.pollMs", 5, 1000)
  // A holder renews every half lease; the lease must outlast several polls or a live lock looks stale.
  if (config.lock.leaseMs < 4 * config.lock.pollMs) {
    throw new ConfigError(
      `lock.leaseMs must be at least 4 x lock.pollMs, got ${config.lock.leaseMs} with pollMs ${config.lock.pollMs}`,
    )
  }
  if (config.lock.waitMs < config.lock.pollMs) {
    throw new ConfigError(`lock.waitMs must be at least lock.pollMs, got ${config.lock.waitMs} with pollMs ${config.lock.pollMs}`)
  }
  if (config.casesDir !== null && (typeof config.casesDir !== "string" || !config.casesDir.trim())) {
    throw new ConfigError(`casesDir must be a non-empty path or null, got ${JSON.stringify(config.casesDir)}`)
  }
  integer(config.ledgerLimit, "ledgerLimit", 1, 1000)
  integer(config.approvalBytes, "approvalBytes", 16, 256)

  return Object.freeze({ ...config, lock: Object.freeze(config.lock) })
}
