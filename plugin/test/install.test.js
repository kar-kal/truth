import test from "node:test"
import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { existsSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { promisify } from "node:util"
import { fileURLToPath } from "node:url"

const run = promisify(execFile)
const installSh = fileURLToPath(new URL("../../install.sh", import.meta.url))
const uninstallSh = fileURLToPath(new URL("../../uninstall.sh", import.meta.url))

// Runs the real install.sh against a fake git that logs every clone and fails for SSH URLs,
// the way a machine without SSH keys would. preConfig (a string, or a function of the dest and
// the config path) is written to the config before the install runs.
async function install(t, overrides = {}, preConfig) {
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
  if (preConfig !== undefined) {
    const text = typeof preConfig === "function" ? preConfig(dest, config) : preConfig
    await mkdir(join(config, ".."), { recursive: true })
    await writeFile(config, text)
  }
  await run("sh", [installSh], {
    env: { PATH: `${bin}:${process.env.PATH}`, TMPDIR: process.env.TMPDIR, TRUTH_HOME: dest, OPENCODE_CONFIG: config, ...overrides },
  })
  const rawConfig = await readFile(config, "utf8")
  let parsed = null
  try {
    parsed = JSON.parse(rawConfig)
  } catch {
    // JSONC configs do not parse strictly; rawConfig is the contract here.
  }
  return {
    clones: (await readFile(log, "utf8")).trim().split("\n").map((line) => line.replace(dest, "<dest>")),
    config: parsed,
    rawConfig,
    configPath: config,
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

test("TRUTH_REF pins the checkout", async (t) => {
  const { clones } = await install(t, { TRUTH_REF: "v1.2.3" })
  assert.ok(clones.some((c) => c.includes("fetch --depth 1 origin v1.2.3")))
  assert.ok(clones.some((c) => c.includes("checkout -q --detach v1.2.3")))
})

test("without TRUTH_REF no checkout happens", async (t) => {
  const { clones } = await install(t)
  assert.ok(!clones.some((c) => c.includes("checkout")))
})

test("a JSONC config keeps its comments and gains the plugin; the original is backed up", async (t) => {
  const original = [
    "{",
    "  // my comments matter",
    '  "model": "x",',
    '  "plugins": [',
    '    "/elsewhere/other",',
    "  ],",
    "}",
  ].join("\n")
  const { rawConfig, configPath, dest } = await install(t, {}, original)
  assert.match(rawConfig, /my comments matter/)
  assert.ok(rawConfig.includes('"' + join(dest, "plugin") + '",'))
  assert.match(rawConfig, /"\/elsewhere\/other",/)
  const stripped = rawConfig.replace(/\/\/[^\n]*/g, "").replace(/,(\s*[}\]])/g, "$1")
  assert.doesNotThrow(() => JSON.parse(stripped))
  assert.equal(await readFile(configPath + ".truth-backup", "utf8"), original)
})

test("a config without a plugins key gains one and keeps its comment", async (t) => {
  const original = '{\n  // just a model\n  "model": "x"\n}'
  const { rawConfig, dest } = await install(t, {}, original)
  assert.match(rawConfig, /"plugins": \[/)
  assert.ok(rawConfig.includes('"' + join(dest, "plugin") + '"'))
  assert.match(rawConfig, /just a model/)
})

test("an already-registered config is left untouched with no backup", async (t) => {
  const { rawConfig, configPath, dest } = await install(t, {}, (d) => '{ "plugins": ["' + join(d, "plugin") + '"] }')
  assert.ok(rawConfig.includes('"' + join(dest, "plugin") + '"'))
  assert.equal(existsSync(configPath + ".truth-backup"), false)
})

test("uninstall removes the entry surgically and keeps the comment", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "truth-uninstall-"))
  t.after(() => rm(root, { recursive: true, force: true }))
  const config = join(root, "config", "opencode.json")
  const dest = join(root, "this")
  const original = [
    "{",
    "  // my comments matter",
    '  "plugins": [',
    '    "/elsewhere/other",',
    '    "' + join(dest, "plugin") + '",',
    "  ],",
    "}",
  ].join("\n")
  await mkdir(join(config, ".."), { recursive: true })
  await writeFile(config, original)
  await run("sh", [uninstallSh], { env: { PATH: process.env.PATH, TMPDIR: process.env.TMPDIR, TRUTH_HOME: dest, OPENCODE_CONFIG: config } })
  const raw = await readFile(config, "utf8")
  assert.match(raw, /my comments matter/)
  assert.match(raw, /"\/elsewhere\/other",/)
  assert.ok(!raw.includes("/this/is/truth/plugin"))
  assert.equal(await readFile(config + ".truth-backup", "utf8"), original)
})

test("the documented stdin install (curl | sh) registers the plugin", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "truth-stdin-"))
  t.after(() => rm(root, { recursive: true, force: true }))
  const config = join(root, "config", "opencode.json")
  const dest = join(root, "dest")
  const repoRoot = fileURLToPath(new URL("../../", import.meta.url))
  await run("sh", ["-c", 'sh -s < "$1"', "sh", installSh], {
    env: { PATH: process.env.PATH, TMPDIR: process.env.TMPDIR, HOME: root, TRUTH_REPO: repoRoot, TRUTH_HOME: dest, OPENCODE_CONFIG: config },
  })
  const raw = await readFile(config, "utf8")
  assert.ok(raw.includes(JSON.stringify(join(dest, "plugin"))), raw)
  assert.equal(existsSync(join(dest, "scripts", "config_edit.py")), true)
})

test("the documented stdin uninstall removes the entry and keeps comments", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "truth-stdin-un-"))
  t.after(() => rm(root, { recursive: true, force: true }))
  const config = join(root, "config", "opencode.json")
  const dest = join(root, "dest")
  await mkdir(join(dest, "scripts"), { recursive: true })
  await writeFile(join(dest, "scripts", "config_edit.py"), await readFile(fileURLToPath(new URL("../../scripts/config_edit.py", import.meta.url)), "utf8"))
  const original = ['{', '  // my comments matter', '  "plugins": [', '    "' + join(dest, "plugin") + '",', '  ],', '}'].join("\n")
  await mkdir(join(config, ".."), { recursive: true })
  await writeFile(config, original)
  await run("sh", ["-c", 'sh -s < "$1"', "sh", uninstallSh], {
    env: { PATH: process.env.PATH, TMPDIR: process.env.TMPDIR, HOME: root, TRUTH_HOME: dest, OPENCODE_CONFIG: config },
  })
  const raw = await readFile(config, "utf8")
  assert.match(raw, /my comments matter/)
  assert.ok(!raw.includes(join(dest, "plugin")))
})
