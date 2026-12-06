// The engine's vocabulary. Every value is spelled here and nowhere else.
export const VERSION = "0.1.0"

export const STATUSES = Object.freeze(["UNVERIFIED", "PROBABLE", "CONTESTED", "VERIFIED", "REFUTED"])
export const STATUS_RANK = Object.freeze({ UNVERIFIED: 0, PROBABLE: 1, CONTESTED: 2, VERIFIED: 3, REFUTED: 4 })

export const CHECK_TYPES = Object.freeze(["file-exists", "file-sha256", "file-contains", "command", "http"])
export const CHECK_EXPECTATIONS = Object.freeze(["pass", "fail"])

export const REVIEW_VERDICTS = Object.freeze(["support", "challenge"])
export const COMMAND_NAMES = Object.freeze(["waive", "override", "reanchor", "consent"])

export const ENTRY_PREFIX = Object.freeze({ claim: "C", observation: "O", review: "R", command: "K" })
export const ENTRY_KINDS = Object.freeze(Object.keys(ENTRY_PREFIX))

export const DEFAULT_TIMEOUT_MS = 30_000