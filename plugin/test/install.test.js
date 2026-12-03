import test from "node:test"
import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { promisify } from "node:util"
import { fileURLToPath } from "node:url"

const run = promisify(execFile)
const installSh = fileURLToPath(new URL("../../install.sh", import.meta.url))

// Runs the real install.sh against a fake git that logs every clone and fails for SSH URLs,
// the way a machine without SSH keys would.
async function install(t, overrides = {}) {
  const root = await mkdtemp(join(tmpdir(), "truth-install-"))
  t.after(() => rm(root, { recursive: true, force: true }))
  const bin = join(root, "bin")
  const log = join(root, "git.log")
  const config = join(root, "config", "opencode.json")
  const dest = join(root, "dest")
  await mkdir(bin)
  await writeFile(
    join(bin, "git"),
    `#!/bin/sh\nprintf '%s\\n' "$*" >> "${log}"\ncase " $*" in *"git@"*) exit 128 ;; esac\nexit 0\n`,
    { mode: 0o755 },
  )
  await run("sh", [installSh], {
    env: { PATH: `${bin}:${process.env.PATH}`, TMPDIR: process.env.TMPDIR, TRUTH_HOME: dest, OPENCODE_CONFIG: config, ...overrides },
  })
  return {
    clones: (await readFile(log, "utf8")).trim().split("\n").map((line) => line.replace(dest, "<dest>")),
    config: JSON.parse(await readFile(config, "utf8")),
    dest,
  }
}

test("the HTTPS fallback follows TRUTH_REPO instead of silently installing upstream", async (t) => {
  const { clones, config, dest } = await install(t, { TRUTH_REPO: "git@github.com:someone/fork.git" })
  assert.deepEqual(clones, [
    "clone --depth 1 git@github.com:someone/fork.git <dest>",
    "clone --depth 1 https://github.com/someone/fork.git <dest>",
  ])
  assert.deepEqual(config.plugins, [join(dest, "plugin")])
})

test("without TRUTH_REPO the fallback is the upstream HTTPS URL", async (t) => {
  const { clones } = await install(t)
  assert.equal(clones[1], "clone --depth 1 https://github.com/kar-kal/truth.git <dest>")
})

test("an ssh:// URL gets an HTTPS fallback too", async (t) => {
  const { clones } = await install(t, { TRUTH_REPO: "ssh://git@github.com/someone/fork.git" })
  assert.equal(clones[1], "clone --depth 1 https://github.com/someone/fork.git <dest>")
})

test("TRUTH_REPO_HTTPS overrides the derived fallback", async (t) => {
  const { clones } = await install(t, { TRUTH_REPO_HTTPS: "https://example.invalid/mirror.git" })
  assert.equal(clones[1], "clone --depth 1 https://example.invalid/mirror.git <dest>")
})
