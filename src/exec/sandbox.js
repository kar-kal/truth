// Process execution for command checks. v1 runs with the user's permissions; the
// environment is reduced to the variables a normal build needs, and a timeout always
// kills the child.
import { spawn } from "node:child_process"
import { DEFAULT_TIMEOUT_MS } from "../core/constants.js"

const KEEP = ["PATH", "HOME", "LANG", "LC_ALL", "TMPDIR", "SHELL", "TERM"]

export function cleanEnv(env = process.env) {
  const out = {}
  for (const key of KEEP) if (typeof env[key] === "string") out[key] = env[key]
  return out
}

const MAX_OUTPUT_BYTES = 128 * 1024

// Kill the whole process group, not only the shell: a timed-out command's
// grandchildren (background jobs, servers it spawned) must not outlive it.
function killTree(child) {
  if (!child.pid) {
    try { child.kill("SIGKILL") } catch { /* already gone */ }
    return
  }
  if (process.platform === "win32") {
    try {
      const killer = spawn("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" })
      killer.unref?.()
    } catch { /* already gone */ }
    return
  }
  try {
    process.kill(-child.pid, "SIGKILL")
  } catch {
    try { child.kill("SIGKILL") } catch { /* already gone */ }
  }
}

export function runCommand({ command, cwd, timeoutMs = DEFAULT_TIMEOUT_MS, env = process.env, signal }) {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve({ exitCode: null, signal: null, output: "", timedOut: false, aborted: true, truncated: false, outputBytes: 0 })
      return
    }
    const chunks = []
    let captured = 0
    let total = 0
    let truncated = false
    let timedOut = false
    let aborted = false
    const push = (chunk) => {
      total += chunk.length
      if (captured >= MAX_OUTPUT_BYTES) {
        truncated = true
        return
      }
      const take = chunk.subarray(0, MAX_OUTPUT_BYTES - captured)
      chunks.push(take)
      captured += take.length
      if (take.length < chunk.length) truncated = true
    }
    const child = spawn("sh", ["-c", command], { cwd, env: cleanEnv(env), stdio: ["ignore", "pipe", "pipe"], detached: process.platform !== "win32" })
    const onAbort = () => {
      aborted = true
      killTree(child)
    }
    signal?.addEventListener("abort", onAbort, { once: true })
    const timer = setTimeout(() => {
      timedOut = true
      killTree(child)
    }, timeoutMs)
    const finish = (result) => {
      clearTimeout(timer)
      signal?.removeEventListener("abort", onAbort)
      const body = Buffer.concat(chunks).toString("utf8")
      resolve({
        ...result,
        output: truncated ? body + "\n[output truncated: " + total + " bytes total]" : body,
        truncated,
        outputBytes: total,
      })
    }
    child.stdout.on("data", push)
    child.stderr.on("data", push)
    child.on("error", (error) => finish({ exitCode: null, signal: null, timedOut, aborted }))
    child.on("close", (exitCode, sig) => finish({ exitCode, signal: sig, timedOut, aborted }))
  })
}
