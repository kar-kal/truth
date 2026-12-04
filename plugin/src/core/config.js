// Operational parameters, with defaults and bounds. A misspelled or out-of-range
// option fails the load loudly instead of being ignored.
export const DEFAULTS = Object.freeze({
  // The reviewer subagents' step budget. null leaves the platform default in place.
  reviewerSteps: null,
  // Case files live here; null means <location>/.opencode/cases at registration time.
  casesDir: null,
  // How many recent cases `/case ledger` lists.
  ledgerLimit: 10,
  // Random bytes behind a consent token.
  approvalBytes: 32,
  // Pending actions expire after this long.
  pendingActionTtlMs: 900000,
  lock: Object.freeze({
    leaseMs: 5000,
    waitMs: 5000,
    pollMs: 50,
    // The remaining-lease floor a commit must see; shorter renews first.
    commitBudgetMs: 5000,
  }),
})

const BOUNDS = Object.freeze({
  reviewerSteps: [4, 1000],
  "lock.leaseMs": [100, 3_600_000],
  "lock.waitMs": [1, 3_600_000],
  "lock.pollMs": [5, 1000],
  "lock.commitBudgetMs": [500, 60000],
  ledgerLimit: [1, 1000],
  approvalBytes: [16, 256],
  pendingActionTtlMs: [60000, 86400000],
})

export class ConfigError extends Error {
  constructor(message) {
    super("truth config: " + message)
    this.name = "ConfigError"
  }
}

const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value)

function integer(value, name) {
  const [min, max] = BOUNDS[name]
  if (!Number.isInteger(value)) throw new ConfigError(name + " must be an integer, got " + JSON.stringify(value))
  if (value < min || value > max) throw new ConfigError(name + " must be between " + min + " and " + max + ", got " + value)
  return value
}

function pick(known, given, where) {
  if (given === undefined) return {}
  if (!isRecord(given)) throw new ConfigError((where || "options") + " must be an object")
  const unknown = Object.keys(given).filter((key) => !Object.hasOwn(known, key))
  if (unknown.length) throw new ConfigError("unknown " + (where ? where + " " : "") + "option(s): " + unknown.join(", ") + ". Known options: " + Object.keys(known).join(", "))
  return { ...given }
}

export function resolveConfig(options) {
  const given = pick(DEFAULTS, options, "")
  const lock = pick(DEFAULTS.lock, given.lock, "lock")
  const config = {
    reviewerSteps: given.reviewerSteps === undefined ? DEFAULTS.reviewerSteps : given.reviewerSteps,
    casesDir: given.casesDir === undefined ? DEFAULTS.casesDir : given.casesDir,
    ledgerLimit: given.ledgerLimit === undefined ? DEFAULTS.ledgerLimit : given.ledgerLimit,
    approvalBytes: given.approvalBytes === undefined ? DEFAULTS.approvalBytes : given.approvalBytes,
    pendingActionTtlMs: given.pendingActionTtlMs === undefined ? DEFAULTS.pendingActionTtlMs : given.pendingActionTtlMs,
    lock: { ...DEFAULTS.lock, ...lock },
  }
  if (config.reviewerSteps !== null) integer(config.reviewerSteps, "reviewerSteps")
  integer(config.ledgerLimit, "ledgerLimit")
  integer(config.approvalBytes, "approvalBytes")
  integer(config.pendingActionTtlMs, "pendingActionTtlMs")
  integer(config.lock.leaseMs, "lock.leaseMs")
  integer(config.lock.waitMs, "lock.waitMs")
  integer(config.lock.pollMs, "lock.pollMs")
  integer(config.lock.commitBudgetMs, "lock.commitBudgetMs")
  if (config.lock.leaseMs < 4 * config.lock.pollMs) throw new ConfigError("lock.leaseMs must be at least 4 x lock.pollMs")
  if (config.lock.commitBudgetMs > config.lock.leaseMs) throw new ConfigError("lock.commitBudgetMs must not exceed lock.leaseMs")
  if (config.casesDir !== null && (typeof config.casesDir !== "string" || !config.casesDir.trim())) throw new ConfigError("casesDir must be a non-empty path or null")
  return Object.freeze({ ...config, lock: Object.freeze(config.lock) })
}
