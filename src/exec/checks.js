// The check executor. It is the only producer of observations: it runs one check,
// reports the actual outcome and a deterministic output hash for replication.
import { createReadStream } from "node:fs"
import { stat } from "node:fs/promises"
import { createHash } from "node:crypto"
import { isAbsolute, join } from "node:path"
import { digest } from "../core/chain.js"
import { DEFAULT_TIMEOUT_MS } from "../core/constants.js"
import { runCommand } from "./sandbox.js"

const sha256 = (buffer) => createHash("sha256").update(buffer).digest("hex")
const resolve = (cwd, path) => (isAbsolute(path) ? path : join(cwd, path))

// Replication hashes bind the observed evidence, not only the pass/fail outcome:
// file checks hash file content or metadata, so a file that changed while still
// satisfying the check does not replicate. The hashV field separates this formula
// from pre-v2 output hashes; old observations keep their recorded hashes and stay
// valid chain entries, they just cannot replicate against post-upgrade runs.
const FILE_HASH_V = 2
const MAX_HTTP_BYTES = 1024 * 1024

async function hashFile(target) {
  const hash = createHash("sha256")
  for await (const chunk of createReadStream(target)) hash.update(chunk)
  return hash.digest("hex")
}

// Streams the file once, hashing the bytes and searching for the pattern across
// chunk boundaries (needle bytes in utf8; the reported offset is a byte offset).
async function hashAndFind(target, pattern) {
  const needle = Buffer.from(pattern, "utf8")
  const hash = createHash("sha256")
  let tail = Buffer.alloc(0)
  let consumed = 0 // bytes read before the current chunk
  let found = -1
  for await (const chunk of createReadStream(target)) {
    hash.update(chunk)
    if (found === -1) {
      const buf = tail.length ? Buffer.concat([tail, chunk]) : chunk
      const at = buf.indexOf(needle)
      if (at >= 0) found = consumed - tail.length + at
      tail = needle.length > 1 ? buf.subarray(Math.max(0, buf.length - (needle.length - 1))) : Buffer.alloc(0)
    }
    consumed += chunk.length
  }
  return { contentSha256: hash.digest("hex"), offset: found }
}

export async function runCheck(check, { cwd, timeoutMs = DEFAULT_TIMEOUT_MS, signal } = {}) {
  const started = Date.now()
  let actual = "fail"
  let detail = ""
  let output = ""
  let outputSha256 = ""

  switch (check.type) {
    case "file-exists": {
      const target = resolve(cwd, check.path)
      let evidence = null
      try {
        const info = await stat(target)
        actual = "pass"
        evidence = info.isDirectory() ? "directory" : info.size
        detail = "exists at " + target + " (" + (info.isDirectory() ? "directory" : info.size + " bytes") + ")"
      } catch {
        detail = "missing at " + target
      }
      outputSha256 = digest({ hashV: FILE_HASH_V, type: check.type, path: check.path, actual, evidence })
      break
    }
    case "file-sha256": {
      let contentSha256 = null
      try {
        contentSha256 = await hashFile(resolve(cwd, check.path))
        actual = contentSha256 === check.sha256 ? "pass" : "fail"
        detail = "sha256 " + contentSha256 + (actual === "pass" ? " matches" : " != " + check.sha256)
      } catch (error) {
        detail = "unreadable: " + error.message
      }
      outputSha256 = digest({ hashV: FILE_HASH_V, type: check.type, path: check.path, actual, contentSha256 })
      break
    }
    case "file-contains": {
      let contentSha256 = null
      let offset = -1
      try {
        const found = await hashAndFind(resolve(cwd, check.path), check.pattern)
        contentSha256 = found.contentSha256
        offset = found.offset
        actual = offset >= 0 ? "pass" : "fail"
        detail = offset >= 0 ? "pattern found at byte offset " + offset : "pattern not found"
      } catch (error) {
        detail = "unreadable: " + error.message
      }
      outputSha256 = digest({ hashV: FILE_HASH_V, type: check.type, path: check.path, actual, contentSha256, offset })
      break
    }
    case "command": {
      const result = await runCommand({ command: check.command, cwd, timeoutMs: check.timeoutMs ?? timeoutMs, signal })
      output = result.output
      actual = !result.timedOut && !result.aborted && result.exitCode === check.expectedExit ? "pass" : "fail"
      detail = "exit " + result.exitCode + (result.timedOut ? " (timed out)" : "") + (result.aborted ? " (aborted)" : "")
        + (result.truncated ? " (output truncated to 128 KiB)" : "") + ", expected " + check.expectedExit
      outputSha256 = digest({ type: check.type, command: check.command, exitCode: result.exitCode, output: sha256(Buffer.from(result.output)) })
      break
    }
    case "http": {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(new Error("timeout")), check.timeoutMs ?? timeoutMs)
      const onAbort = () => controller.abort(signal?.reason)
      if (signal) {
        if (signal.aborted) controller.abort(signal.reason)
        else signal.addEventListener("abort", onAbort, { once: true })
      }
      try {
        // Manual redirects: a check observes the declared URL's own response. To
        // verify a redirect target, claim that URL directly (and consent to it).
        const response = await fetch(check.url, { signal: controller.signal, redirect: "manual" })
        const chunks = []
        let captured = 0
        let truncated = false
        if (response.body) {
          const reader = response.body.getReader()
          while (true) {
            const { done, value } = await reader.read()
            if (done) break
            if (captured >= MAX_HTTP_BYTES) { truncated = true; await reader.cancel().catch(() => {}); break }
            const take = value.subarray(0, MAX_HTTP_BYTES - captured)
            chunks.push(Buffer.from(take))
            captured += take.length
            if (take.length < value.length) truncated = true
          }
        } else {
          const body = Buffer.from(await response.arrayBuffer())
          chunks.push(body.subarray(0, MAX_HTTP_BYTES))
          truncated = body.length > MAX_HTTP_BYTES
        }
        const body = Buffer.concat(chunks)
        output = body.toString("utf8")
        actual = response.status === check.expectedStatus ? "pass" : "fail"
        detail = "HTTP " + response.status + ", expected " + check.expectedStatus + (truncated ? " (body truncated to 1 MiB)" : "")
        outputSha256 = digest({ type: check.type, url: check.url, status: response.status, body: sha256(body) })
      } catch (error) {
        detail = "request failed: " + error.message
        outputSha256 = digest({ type: check.type, url: check.url, error: String(error.message) })
      } finally {
        clearTimeout(timer)
        signal?.removeEventListener("abort", onAbort)
      }
      break
    }
    default:
      throw new Error("unknown check type: " + check.type)
  }

  return { actual, ok: actual === check.expect, detail, output, outputSha256, durationMs: Date.now() - started }
}