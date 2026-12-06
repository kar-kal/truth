import test from "node:test"
import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { fileURLToPath } from "node:url"

const bin = fileURLToPath(new URL("../bin/truth.js", import.meta.url))

function cli(dir) {
  return (args) => new Promise((resolve) => {
    execFile(process.execPath, [bin, ...args], {
      cwd: dir,
      env: { ...process.env, TRUTH_DIR: join(dir, ".truth") },
    }, (error, stdout, stderr) => {
      resolve({ code: error ? error.code : 0, stdout, stderr })
    })
  })
}

test("init, claim, two runs: PROBABLE then VERIFIED", async () => {
  const dir = await mkdtemp(join(tmpdir(), "truth-cli-"))
  try {
    await writeFile(join(dir, "target.txt"), "content")
    const run = cli(dir)
    const init = await run(["init", "does target.txt exist?"])
    assert.equal(init.code, 0, init.stderr)
    const id = init.stdout.trim()
    const claim = await run(["claim", id, "target.txt exists", "--check", JSON.stringify({ id: "c1", type: "file-exists", path: "target.txt" })])
    assert.equal(claim.code, 0, claim.stderr)
    const first = await run(["run", id])
    assert.match(first.stdout, /status: PROBABLE/)
    const second = await run(["run", id])
    assert.match(second.stdout, /status: VERIFIED/)
    const show = await run(["show", id])
    assert.match(show.stdout, /status: VERIFIED/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test("command checks only run with --allow-command", async () => {
  const dir = await mkdtemp(join(tmpdir(), "truth-cli-"))
  try {
    const run = cli(dir)
    const init = await run(["init", "does exit 0 succeed?"])
    const id = init.stdout.trim()
    await run(["claim", id, "exit 0 succeeds", "--check", JSON.stringify({ id: "c1", type: "command", command: "exit 0" })])
    const skipped = await run(["run", id])
    assert.match(skipped.stdout, /skipped command check c1/)
    const allowed = await run(["run", id, "--allow-command"])
    assert.match(allowed.stdout, /status: PROBABLE/)
    const replicated = await run(["run", id, "--allow-command"])
    assert.match(replicated.stdout, /status: VERIFIED/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test("there is no command that records an observation directly", async () => {
  const dir = await mkdtemp(join(tmpdir(), "truth-cli-"))
  try {
    const run = cli(dir)
    const init = await run(["init", "no direct observation"])
    const id = init.stdout.trim()
    const result = await run(["observe", id, "c1"])
    assert.equal(result.code, 2)
    assert.match(result.stderr, /unknown command/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})