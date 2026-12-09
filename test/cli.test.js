import test from "node:test"
import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { mkdtemp, readdir, rm, utimes, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { fileURLToPath } from "node:url"

const bin = fileURLToPath(new URL("../bin/truth.js", import.meta.url))

function cli(dir, extraEnv = {}) {
  return (args) => new Promise((resolve) => {
    execFile(process.execPath, [bin, ...args], {
      cwd: dir,
      env: { ...process.env, TRUTH_DIR: join(dir, ".truth"), ...extraEnv },
    }, (error, stdout, stderr) => {
      resolve({ code: error ? error.code : 0, stdout, stderr })
    })
  })
}

const git = (dir, ...args) => new Promise((resolve, reject) => {
  execFile("git", ["-C", dir, ...args], (error, stdout) => (error ? reject(error) : resolve(stdout)))
})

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
    const noConsent = await run(["run", id, "--allow-command"])
    assert.match(noConsent.stdout, /must consent/)
    const consent = await run(["consent", id, "--reason", "test the command gate"])
    assert.match(consent.stdout, /consenting to: c1 command/)
    const allowed = await run(["run", id, "--allow-command"])
    assert.match(allowed.stdout, /status: PROBABLE/)
    const replicated = await run(["run", id, "--allow-command"])
    assert.match(replicated.stdout, /status: VERIFIED/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test("http checks are gated by consent as well", async () => {
  const dir = await mkdtemp(join(tmpdir(), "truth-cli-"))
  try {
    const run = cli(dir)
    const id = (await run(["init", "http gate"])).stdout.trim()
    await run(["claim", id, "the local server answers", "--check", JSON.stringify({ id: "h1", type: "http", url: "http://127.0.0.1:1/" })])
    const skipped = await run(["run", id])
    assert.match(skipped.stdout, /skipped http check h1 \(a human must consent/)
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
test("the review packet is blind and the doctor reports every anchor", async () => {
  const dir = await mkdtemp(join(tmpdir(), "truth-cli-"))
  try {
    await writeFile(join(dir, "target.txt"), "content")
    const run = cli(dir)
    const id = (await run(["init", "blind packet"])).stdout.trim()
    await run(["claim", id, "target.txt exists", "--check", JSON.stringify({ id: "c1", type: "file-exists", path: "target.txt" })])
    await run(["run", id])
    const packet = await run(["packet", id])
    assert.match(packet.stdout, /BLIND REVIEW PACKET/)
    assert.match(packet.stdout, /claim: target.txt exists/)
    assert.doesNotMatch(packet.stdout, /\((model|human)\)|reviews:|commands:|status:/)
    const doctor = await run(["doctor"])
    assert.equal(doctor.code, 0)
    assert.match(doctor.stdout, /ok 1/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test("TRUTH_ANCHOR=git stores the anchor in a git ref", async () => {
  const dir = await mkdtemp(join(tmpdir(), "truth-cli-"))
  try {
    await git(dir, "init", "-q")
    await writeFile(join(dir, "target.txt"), "content")
    const run = cli(dir, { TRUTH_ANCHOR: "git" })
    const id = (await run(["init", "git anchored"])).stdout.trim()
    await run(["claim", id, "target.txt exists", "--check", JSON.stringify({ id: "c1", type: "file-exists", path: "target.txt" })])
    const ref = (await git(dir, "rev-parse", "refs/truth/anchors/" + id)).trim()
    assert.match(ref, /^[0-9a-f]{40,64}$/)
    const doctor = await run(["doctor"])
    assert.equal(doctor.code, 0)
    assert.match(doctor.stdout, /ok 1/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test("consent names the full command and doctor verifies evidence blobs", async () => {
  const dir = await mkdtemp(join(tmpdir(), "truth-cli-"))
  try {
    const run = cli(dir)
    const init = await run(["init", "does the command print evidence?"])
    const id = init.stdout.trim()
    await run(["claim", id, "prints evidence", "--check", JSON.stringify({ id: "c1", type: "command", command: "printf evidence" })])
    const consent = await run(["consent", id, "--reason", "run it"])
    assert.match(consent.stdout, /command="printf evidence"/)
    const ran = await run(["run", id, "--allow-command"])
    assert.match(ran.stdout, /run 1 ok/)
    const healthy = await run(["doctor"])
    assert.equal(healthy.code, 0, healthy.stdout + healthy.stderr)
    const blobsDir = join(dir, ".truth", "cases", id, "blobs")
    const [blobName] = await readdir(blobsDir)
    await writeFile(join(blobsDir, blobName), "tampered")
    const sick = await run(["doctor"])
    assert.equal(sick.code, 1)
    assert.match(sick.stdout, /unreadable.*blob O1 corrupt/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test("doctor reports orphan blobs and prunes aged ones", async () => {
  const dir = await mkdtemp(join(tmpdir(), "truth-cli-"))
  try {
    const run = cli(dir)
    const id = (await run(["init", "orphan report"])).stdout.trim()
    await run(["claim", id, "prints evidence", "--check", JSON.stringify({ id: "c1", type: "command", command: "printf evidence" })])
    await run(["consent", id, "--reason", "run it"])
    await run(["run", id, "--allow-command"])
    const blobsDir = join(dir, ".truth", "cases", id, "blobs")
    const orphanName = "e".repeat(64)
    await writeFile(join(blobsDir, orphanName), "orphan")
    const before = await run(["doctor"])
    assert.equal(before.code, 0, before.stdout + before.stderr)
    assert.match(before.stdout, /orphans 1/)
    const old = new Date(Date.now() - 7_200_000)
    await utimes(join(blobsDir, orphanName), old, old)
    const pruned = await run(["doctor", "--prune"])
    assert.equal(pruned.code, 0, pruned.stdout + pruned.stderr)
    assert.match(pruned.stdout, /pruned 1/)
    assert.equal((await readdir(blobsDir)).includes(orphanName), false)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test("cli exit codes distinguish usage errors from nothing-ran, and doctor counts empty cases", async () => {
  const dir = await mkdtemp(join(tmpdir(), "truth-cli-"))
  try {
    const run = cli(dir)
    const id = (await run(["init", "exit code demo"])).stdout.trim()
    const doctor = await run(["doctor"])
    assert.equal(doctor.code, 0, doctor.stdout + doctor.stderr)
    assert.match(doctor.stdout, /empty 1/)
    const badClaim = await run(["claim", id, "bad check", "--check", JSON.stringify({ id: "c1", type: "file-contains", path: "target.txt" })])
    assert.equal(badClaim.code, 2)
    assert.match(badClaim.stderr, /file-contains needs: path, pattern/)
    await run(["claim", id, "needs consent", "--check", JSON.stringify({ id: "c1", type: "command", command: "exit 0" })])
    const nothing = await run(["run", id, "--allow-command"])
    assert.equal(nothing.code, 1)
    assert.match(nothing.stdout, /nothing was run/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test("cli review can record the reviewer model", async () => {
  const dir = await mkdtemp(join(tmpdir(), "truth-cli-"))
  try {
    const run = cli(dir)
    const id = (await run(["init", "model record"])).stdout.trim()
    await run(["claim", id, "a claim", "--check", JSON.stringify({ id: "c1", type: "file-exists", path: "target.txt" })])
    await writeFile(join(dir, "target.txt"), "x")
    const reviewed = await run(["review", id, "--reviewer", "human", "--verdict", "support", "--note", "looked", "--model", "prov/model#slow"])
    assert.equal(reviewed.code, 0, reviewed.stderr)
    assert.match(reviewed.stdout, /prov\/model#slow/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
