// Operational parameters of the engine. Any value that changes runtime behavior lives here with a
// default, a bound and a reason; other modules must not embed such values. The defaults are
// documented in README.md.

// Floor for a configured reviewer budget. Derived from the reviewer's own instructions, not measured:
// read the case file (1), check one reference (1), record the review (1), plus one step of slack.
export const MIN_REVIEWER_STEPS = 4

export const DEFAULTS = Object.freeze({
  // Step budget of the two reviewer subagents. null leaves it unset, so they get whatever the platform
  // gives a subagent that declares no budget, as the built-in subagents do. (A fixed budget proved too
  // small for real cases.)
  reviewerSteps: null,
  lock: Object.freeze({
    leaseMs: 5000, // how long a holder's claim stays valid without renewal
    waitMs: 5000, // how long a contender keeps trying before it gives up on the lock
    pollMs: 50, // how often a contender re-checks the lock file
  }),
  // Where case files live. null = <location directory>/.opencode/cases. A relative path is taken
  // relative to the location directory, never to the process working directory.
  casesDir: null,
  // How many of the most recent cases `/case ledger` lists.
  ledgerLimit: 10,
  // Random bytes behind a consent token (shown to the human as hex).
  approvalBytes: 32,
  // How much lease must remain before a commit; a commit renews first when short (AD-8).
  commitBudgetMs: 5000,
  // Pending external actions expire after this long; a stale consent question must not
  // sit forever (AD-5).
  pendingActionTtlMs: 900000,
})

// Bounds. Each has a reason; do not change a bound without changing its reason.
const BOUNDS = Object.freeze({
  reviewerSteps: [MIN_REVIEWER_STEPS, 1000], // the ceiling only catches typos such as 300 for 30
  "lock.leaseMs": [100, 3_600_000], // below 100 ms a lease can lapse between two polls on a loaded machine; no write of this engine takes an hour
  "lock.waitMs": [1, 3_600_000], // 1 ms is a deliberate fail-fast: try once, then give up; past an hour a stuck lock is a fault to inspect, not to wait out
  "lock.pollMs": [5, 1000], // below 5 ms the lock file is re-read faster than most filesystems update it; a second between polls is the slowest useful
  ledgerLimit: [1, 1000], // 0 would print nothing; nobody reads more than a thousand ledger lines at once
  approvalBytes: [16, 256], // 16 bytes = 128 bits, the floor for a token nobody can guess; past 256 bytes it only gets harder to copy by hand
  commitBudgetMs: [500, 60000], // below 500 ms even a fast save can outrun the remaining lease; past a minute the budget is a second lease in disguise
  pendingActionTtlMs: [60000, 86400000], // a consent question older than a day is stale; a minute is no time to answer at all
})

export class ConfigError extends Error {
  constructor(message) {
    super(`truth config: ${message}`)
    this.name = "ConfigError"
  }
}

const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value)

function integer(value, name) {
  const [min, max] = BOUNDS[name]
  if (!Number.isInteger(value)) throw new ConfigError(`${name} must be an integer, got ${JSON.stringify(value)}`)
  if (value < min || value > max) throw new ConfigError(`${name} must be between ${min} and ${max}, got ${value}`)
  return value
}

function pick(known, given, where) {
  if (given === undefined) return {}
  if (!isRecord(given)) throw new ConfigError(`${where || "options"} must be an object, got ${JSON.stringify(given)}`)
  // Own properties only: a key that merely exists on Object.prototype (toString, constructor) is still unknown.
  const unknown = Object.keys(given).filter((key) => !Object.hasOwn(known, key))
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
    commitBudgetMs: given.commitBudgetMs === undefined ? DEFAULTS.commitBudgetMs : given.commitBudgetMs,
    pendingActionTtlMs: given.pendingActionTtlMs === undefined ? DEFAULTS.pendingActionTtlMs : given.pendingActionTtlMs,
  }

  if (config.reviewerSteps !== null) integer(config.reviewerSteps, "reviewerSteps")
  integer(config.lock.leaseMs, "lock.leaseMs")
  integer(config.lock.waitMs, "lock.waitMs")
  integer(config.lock.pollMs, "lock.pollMs")
  // A holder renews every half lease; the lease must outlast several polls or a live lock looks stale.
  if (config.lock.leaseMs < 4 * config.lock.pollMs) {
    throw new ConfigError(
      `lock.leaseMs must be at least 4 x lock.pollMs, got ${config.lock.leaseMs} with pollMs ${config.lock.pollMs}`,
    )
  }
  if (config.casesDir !== null && (typeof config.casesDir !== "string" || !config.casesDir.trim())) {
    throw new ConfigError(`casesDir must be a non-empty path or null, got ${JSON.stringify(config.casesDir)}`)
  }
  integer(config.ledgerLimit, "ledgerLimit")
  integer(config.approvalBytes, "approvalBytes")
  integer(config.commitBudgetMs, "commitBudgetMs")
  integer(config.pendingActionTtlMs, "pendingActionTtlMs")

  return Object.freeze({ ...config, lock: Object.freeze(config.lock) })
}