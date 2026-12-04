// registration/provenance.js — write-time provenance from the tool context. The P0
// probe (S2, case-20261204-lb196) established that the handler receives sessionID,
// messageID and the call id directly; all three present means the entry is verifiable
// at write time. Anything less is recorded unverified — fail closed, D10-routed.
import { canonical, digest } from "../core/entries.js"

export function inputDigest(input) {
  return digest(canonical(input ?? {}))
}

export function provenanceFromCtx(context, toolName, input) {
  const sessionID = context?.sessionID
  const messageID = context?.messageID
  const callID = context?.id ?? context?.callID
  const complete = typeof sessionID === "string" && typeof messageID === "string" && typeof callID === "string"
  return {
    origin: "tool",
    sessionID: sessionID ?? null,
    messageID: messageID ?? null,
    callID: callID ?? null,
    toolName,
    inputDigest: inputDigest(input),
    check: complete ? "verified" : "unverified",
  }
}
