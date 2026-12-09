import test from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { createHash } from "node:crypto"
import { createServer } from "node:http"
import { runCheck } from "../src/exec/checks.js"
import { runCommand } from "../src/exec/sandbox.js"
import { planRun } from "../src/exec/runplan.js"

async function withDir(fn) {
  const dir = await mkdtemp(join(tmpdir(), "truth-exec-"))
  try {
    return await fn(dir)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

test("file checks observe the filesystem", () => withDir(async (dir) => {
  const content = "hello world\n"
  await writeFile(join(dir, "a.txt"), content)
  const hash = createHash("sha256").update(content).digest("hex")

  const exists = await runCheck({ id: "c1", type: "file-exists", path: "a.txt", expect: "pass" }, { cwd: dir })
  assert.equal(exists.ok, true)
  assert.equal(exists.actual, "pass")

  const missing = await runCheck({ id: "c2", type: "file-exists", path: "b.txt", expect: "pass" }, { cwd: dir })
  assert.equal(missing.ok, false)

  const sha = await runCheck({ id: "c3", type: "file-sha256", path: "a.txt", sha256: hash, expect: "pass" }, { cwd: dir })
  assert.equal(sha.ok, true)

  const wrongSha = await runCheck({ id: "c4", type: "file-sha256", path: "a.txt", sha256: "0".repeat(64), expect: "pass" }, { cwd: dir })
  assert.equal(wrongSha.ok, false)

  const contains = await runCheck({ id: "c5", type: "file-contains", path: "a.txt", pattern: "hello", expect: "pass" }, { cwd: dir })
  assert.equal(contains.ok, true)

  const absent = await runCheck({ id: "c6", type: "file-contains", path: "a.txt", pattern: "goodbye", expect: "pass" }, { cwd: dir })
  assert.equal(absent.ok, false)
}))

test("a deterministic check hashes the same output on both runs", () => withDir(async (dir) => {
  await writeFile(join(dir, "a.txt"), "stable")
  const check = { id: "c1", type: "file-contains", path: "a.txt", pattern: "stable", expect: "pass" }
  const first = await runCheck(check, { cwd: dir })
  const second = await runCheck(check, { cwd: dir })
  assert.equal(first.outputSha256, second.outputSha256)
}))

test("command checks observe the exit code, and a timeout kills the child", async () => {
  const cwd = process.cwd()
  const pass = await runCheck({ id: "c1", type: "command", command: "exit 0", expectedExit: 0, expect: "pass" }, { cwd })
  assert.equal(pass.ok, true)

  const fail = await runCheck({ id: "c2", type: "command", command: "exit 3", expectedExit: 0, expect: "pass" }, { cwd })
  assert.equal(fail.ok, false)

  const slow = await runCheck({ id: "c3", type: "command", command: "sleep 5", expectedExit: 0, expect: "pass", timeoutMs: 200 }, { cwd })
  assert.equal(slow.ok, false)
  assert.match(slow.detail, /timed out/)
})
test("an aborted signal kills a running command", async () => {
  const controller = new AbortController()
  const started = Date.now()
  setTimeout(() => controller.abort(), 100)
  const result = await runCommand({ command: "sleep 5", cwd: process.cwd(), signal: controller.signal })
  assert.equal(result.aborted, true)
  assert.ok(Date.now() - started < 2000)
})

test("command output is capped and marked as truncated", async () => {
  const result = await runCommand({ command: "yes x | head -c 300000", cwd: process.cwd() })
  assert.equal(result.truncated, true)
  assert.equal(result.outputBytes, 300000)
  assert.ok(result.output.length < 200000)
  assert.match(result.output, /output truncated: 300000 bytes total/)
})

test("replication hashes bind the observed evidence, not only pass or fail", () => withDir(async (dir) => {
  await writeFile(join(dir, "a.txt"), "stable pattern v1")
  const contains = { id: "c1", type: "file-contains", path: "a.txt", pattern: "pattern", expect: "pass" }
  const first = await runCheck(contains, { cwd: dir })
  await writeFile(join(dir, "a.txt"), "a completely different body, same pattern")
  const changed = await runCheck(contains, { cwd: dir })
  assert.equal(first.ok, true)
  assert.equal(changed.ok, true)
  assert.notEqual(first.outputSha256, changed.outputSha256)
  const again = await runCheck(contains, { cwd: dir })
  assert.equal(changed.outputSha256, again.outputSha256)

  const exists = { id: "c2", type: "file-exists", path: "a.txt", expect: "pass" }
  const before = await runCheck(exists, { cwd: dir })
  await writeFile(join(dir, "a.txt"), "a completely different body, same pattern, now longer")
  const after = await runCheck(exists, { cwd: dir })
  assert.notEqual(before.outputSha256, after.outputSha256)
}))

test("http response bodies are capped", async () => {
  const server = createServer((request, response) => {
    response.writeHead(200, { "content-type": "text/plain" })
    response.end("x".repeat(2 * 1024 * 1024))
  })
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
  try {
    const result = await runCheck(
      { id: "h1", type: "http", url: "http://127.0.0.1:" + server.address().port + "/", expectedStatus: 200, expect: "pass" },
      { cwd: process.cwd() },
    )
    assert.equal(result.ok, true)
    assert.ok(result.output.length <= 1024 * 1024 + 100, "output capped near 1 MiB, got " + result.output.length)
    assert.match(result.detail, /body truncated to 1 MiB/)
  } finally {
    server.closeAllConnections?.()
    await new Promise((resolve) => server.close(resolve))
  }
})

test("a timeout kills grandchildren, not only the shell", { skip: process.platform === "win32" }, () => withDir(async (dir) => {
  const result = await runCommand({ command: "sleep 30 & echo $! > gc.pid; wait", cwd: dir, timeoutMs: 300 })
  assert.equal(result.timedOut, true)
  const pid = Number(await readFile(join(dir, "gc.pid"), "utf8"))
  assert.ok(pid > 1)
  let alive = true
  try { process.kill(pid, 0) } catch { alive = false }
  if (alive) { try { process.kill(pid, "SIGKILL") } catch { /* cleaned up */ } }
  assert.equal(alive, false)
}))

test("http checks observe the redirect response itself", async () => {
  const server = createServer((request, response) => {
    if (request.url === "/redir") {
      response.writeHead(302, { location: "/target" })
      response.end("elsewhere")
    } else {
      response.writeHead(200)
      response.end("target")
    }
  })
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
  try {
    const url = "http://127.0.0.1:" + server.address().port + "/redir"
    const followed = await runCheck({ id: "h1", type: "http", url, expectedStatus: 200, expect: "pass" }, { cwd: process.cwd() })
    assert.equal(followed.ok, false)
    assert.match(followed.detail, /HTTP 302/)
    const explicit = await runCheck({ id: "h1", type: "http", url, expectedStatus: 302, expect: "pass" }, { cwd: process.cwd() })
    assert.equal(explicit.ok, true)
  } finally {
    server.closeAllConnections?.()
    await new Promise((resolve) => server.close(resolve))
  }
})

test("planRun decides eligibility once for every surface", () => {
  const claim = { checks: [
    { id: "f1", type: "file-exists" },
    { id: "c1", type: "command" },
    { id: "h1", type: "http" },
  ] }
  const withoutConsent = { latestClaim: claim, commandConsent: false }
  let plan = planRun(withoutConsent)
  assert.deepEqual(plan.eligible.map((c) => c.id), ["f1"])
  assert.deepEqual(plan.skipped.map((s) => s.check.id + ":" + s.reason), ["c1:allow-command", "h1:consent"])
  plan = planRun(withoutConsent, { allowCommand: true })
  assert.deepEqual(plan.eligible.map((c) => c.id), ["f1"])
  assert.deepEqual(plan.skipped.map((s) => s.check.id + ":" + s.reason), ["c1:consent", "h1:consent"])
  const withConsent = { latestClaim: claim, commandConsent: true }
  plan = planRun(withConsent, { allowCommand: true })
  assert.deepEqual(plan.eligible.map((c) => c.id), ["f1", "c1", "h1"])
  assert.deepEqual(plan.skipped, [])
  assert.deepEqual(planRun({ latestClaim: null, commandConsent: false }), { eligible: [], skipped: [] })
})
