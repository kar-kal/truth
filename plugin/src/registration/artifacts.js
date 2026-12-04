// Artifact integrity at write time. The engine hashes local files and replay outputs;
// it does not execute arbitrary scripts. External URLs stay `external` until a reviewer
// re-fetches them.
import { readFile } from "node:fs/promises"
import { createHash } from "node:crypto"
import { isAbsolute, resolve } from "node:path"
import { LedgerError } from "../core/ledger.js"

const SHA = /^[0-9a-f]{64}$/

export async function hashFile(path) {
  const data = await readFile(path)
  return createHash("sha256").update(data).digest("hex")
}

const localPath = (locator, baseDir) => (isAbsolute(locator) ? locator : resolve(baseDir, locator))

export async function verifyEvidenceArtifact(artifact, baseDir) {
  if (!artifact) return undefined
  if (artifact.sha256 && !SHA.test(artifact.sha256)) {
    throw new LedgerError("artifact sha256 must be 64 lowercase hex characters")
  }
  if (artifact.kind === "file" || artifact.kind === "script") {
    if (!artifact.sha256) throw new LedgerError("a file or script artifact needs sha256")
    const path = localPath(artifact.locator, baseDir)
    let actual
    try { actual = await hashFile(path) } catch {
      throw new LedgerError("artifact not found or unreadable: " + artifact.locator)
    }
    if (actual !== artifact.sha256) throw new LedgerError("artifact hash mismatch for " + artifact.locator)
    return { ...artifact, check: "verified" }
  }
  return { ...artifact, check: "external" }
}

export async function verifyReplay(replay, baseDir) {
  if (!replay) return undefined
  if (replay.outputSha256 && !SHA.test(replay.outputSha256)) {
    throw new LedgerError("replay outputSha256 must be 64 lowercase hex characters")
  }
  if (replay.outputRef) {
    const path = localPath(replay.outputRef, baseDir)
    let actual
    try { actual = await hashFile(path) } catch {
      throw new LedgerError("replay output not found or unreadable: " + replay.outputRef)
    }
    if (replay.outputSha256 && actual !== replay.outputSha256) {
      throw new LedgerError("replay output hash mismatch for " + replay.outputRef)
    }
    return { ...replay, outputSha256: replay.outputSha256 ?? actual }
  }
  if (replay.matched === true && !replay.outputSha256) {
    throw new LedgerError("a matched replay needs outputSha256 or outputRef")
  }
  return replay
}
