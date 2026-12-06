// The check executor. It is the only producer of observations: it runs one check,
// reports the actual outcome and a deterministic output hash for replication.
import { readFile, stat } from "node:fs/promises"
import { createHash } from "node:crypto"
import { isAbsolute, join } from "node:path"
import { digest } from "../core/chain.js"
import { runCommand } from "./sandbox.js"

const sha256 = (buffer) => createHash("sha256").update(buffer).digest("hex")
const resolve = (cwd, path) => (isAbsolute(path) ? path : join(cwd, path))

export async function runCheck(check, { cwd, timeoutMs = 30_000, signal } = {}) {
  const started = Date.now()
  let actual = "fail"
  let detail = ""
  let output = ""
  let outputSha256 = ""

  switch (check.type) {
    case "file-exists": {
      const target = resolve(cwd, check.path)
      try {
        const info = await stat(target)
        actual = "pass"
        detail = "exists at " + target + " (" + (info.isDirectory() ? "directory" : info.size + " bytes") + ")"
      } catch {
        detail = "missing at " + target
      }
      outputSha256 = digest({ type: check.type, path: check.path, actual })
      break
    }
    case "file-sha256": {
      try {
        const content = await readFile(resolve(cwd, check.path))
        const hash = sha256(content)
        actual = hash === check.sha256 ? "pass" : "fail"
        detail = "sha256 " + hash + (actual === "pass" ? " matches" : " != " + check.sha256)
      } catch (error) {
        detail = "unreadable: " + error.message
      }
      outputSha256 = digest({ type: check.type, path: check.path, actual })
      break
    }
    case "file-contains": {
      try {
        const content = await readFile(resolve(cwd, check.path), "utf8")
        const index = content.indexOf(check.pattern)
        actual = index >= 0 ? "pass" : "fail"
        detail = index >= 0 ? "pattern found at offset " + index : "pattern not found"
      } catch (error) {
        detail = "unreadable: " + error.message
      }
      outputSha256 = digest({ type: check.type, path: check.path, actual })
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
        const response = await fetch(check.url, { signal: controller.signal })
        const body = Buffer.from(await response.arrayBuffer())
        output = body.toString("utf8")
        actual = response.status === check.expectedStatus ? "pass" : "fail"
        detail = "HTTP " + response.status + ", expected " + check.expectedStatus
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