// Provenance comes from the tool context, never from tool input. A complete context
// (session, message, call) is verified at write time; anything less is unverified.
import { canonical, digest } from "../core/chain.js"

export function inputDigest(input) {
  return digest(canonical(input ?? {}))
}

export function provenanceFromCtx(context, toolName, input) {
  const sessionID = context?.sessionID
  const messageID = context?.messageID
  const callID = context?.id ?? context?.callID
  const model = context?.model
  const modelID = typeof model === "string" ? model : (model?.id ?? null)
  const complete = typeof sessionID === "string" && typeof messageID === "string" && typeof callID === "string"
  return {
    origin: "tool",
    sessionID: sessionID ?? null,
    messageID: messageID ?? null,
    callID: callID ?? null,
    model: modelID,
    toolName,
    inputDigest: inputDigest(input),
    check: complete ? "verified" : "unverified",
  }
}

export function commandProvenance(command, sessionID, payload) {
  return {
    origin: "command",
    sessionID: sessionID ?? null,
    command,
    inputDigest: inputDigest(payload ?? {}),
    check: "verified",
  }
}
