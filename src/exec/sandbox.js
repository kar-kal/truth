// Process execution for command checks. v1 runs with the user's permissions; the
// environment is reduced to the variables a normal build needs, and a timeout always
// kills the child.
import { spawn } from "node:child_process"

const KEEP = ["PATH", "HOME", "LANG", "LC_ALL", "TMPDIR", "SHELL", "TERM"]

export function cleanEnv(env = process.env) {
  const out = {}
  for (const key of KEEP) if (typeof env[key] === "string") out[key] = env[key]
  return out
}

export function runCommand({ command, cwd, timeoutMs = 30_000, env = process.env, signal }) {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve({ exitCode: null, signal: null, output: "", timedOut: false, aborted: true })
      return
    }
    let output = ""
    let timedOut = false
    let aborted = false
    const child = spawn("sh", ["-c", command], { cwd, env: cleanEnv(env), stdio: ["ignore", "pipe", "pipe"] })
    const onAbort = () => {
      aborted = true
      child.kill("SIGKILL")
    }
    signal?.addEventListener("abort", onAbort, { once: true })
    const timer = setTimeout(() => {
      timedOut = true
      child.kill("SIGKILL")
    }, timeoutMs)
    const finish = (result) => {
      clearTimeout(timer)
      signal?.removeEventListener("abort", onAbort)
      resolve(result)
    }
    child.stdout.on("data", (chunk) => { output += chunk })
    child.stderr.on("data", (chunk) => { output += chunk })
    child.on("error", (error) => finish({ exitCode: null, signal: null, output: output + String(error), timedOut, aborted }))
    child.on("close", (exitCode, sig) => finish({ exitCode, signal: sig, output, timedOut, aborted }))
  })
}
