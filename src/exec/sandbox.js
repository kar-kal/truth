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

export function runCommand({ command, cwd, timeoutMs = 30_000, env = process.env }) {
  return new Promise((resolve) => {
    let output = ""
    let timedOut = false
    const child = spawn("sh", ["-c", command], { cwd, env: cleanEnv(env), stdio: ["ignore", "pipe", "pipe"] })
    const timer = setTimeout(() => {
      timedOut = true
      child.kill("SIGKILL")
    }, timeoutMs)
    child.stdout.on("data", (chunk) => { output += chunk })
    child.stderr.on("data", (chunk) => { output += chunk })
    child.on("error", (error) => {
      clearTimeout(timer)
      resolve({ exitCode: null, signal: null, output: output + String(error), timedOut })
    })
    child.on("close", (exitCode, signal) => {
      clearTimeout(timer)
      resolve({ exitCode, signal, output, timedOut })
    })
  })
}