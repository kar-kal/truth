import test from "node:test"
import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { readFileSync } from "node:fs"
import { readdir, readFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { promisify } from "node:util"
import { fileURLToPath } from "node:url"

const run = promisify(execFile)
const root = fileURLToPath(new URL("../../", import.meta.url))

async function filesUnder(dir, keep) {
  const found = []
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) found.push(...(await filesUnder(path, keep)))
    else if (keep(path)) found.push(path)
  }
  return found
}
const relative = (path) => path.slice(root.length)

test("nothing names a developer's home directory", async () => {
  const home = ["/Us", "ers/"].join("") // assembled here so this file does not trip its own check
  const sources = [
    ...(await filesUnder(join(root, "plugin"), (path) => /\.(js|sh|py)$/.test(path) && !path.endsWith("lint.test.js"))),
    ...(await filesUnder(join(root, "scripts"), (path) => /\.(js|sh|py)$/.test(path))),
    join(root, "install.sh"),
    join(root, "uninstall.sh"),
  ]
  const offenders = []
  for (const path of sources) if ((await readFile(path, "utf8")).includes(home)) offenders.push(relative(path))
  assert.deepEqual(offenders, [])
})

test("every module is reachable from the entry point", async () => {
  const seen = new Set()
  const within = (path) => path.startsWith(join(root, "plugin/src"))
  async function visit(path) {
    if (seen.has(path) || !within(path)) return
    seen.add(path)
    const source = await readFile(path, "utf8")
    // The layered layout (AD-2) crosses directories: ./ siblings and ../core/ parents.
    for (const [, specifier] of source.matchAll(/from\s+["'](\.[^"']+)["']/g)) await visit(join(dirname(path), specifier))
  }
  await visit(join(root, "plugin/src/index.js"))
  const onDisk = (await readdir(join(root, "plugin/src"))).filter((name) => name.endsWith(".js"))
  const dirs = ["core", "adapters", "registration"]
  for (const dir of dirs) {
    for (const name of (await readdir(join(root, "plugin/src", dir))).filter((name) => name.endsWith(".js"))) {
      // migrate.js is the documented exception (A10/AD-1): the assembly must never call
      // the migration, so it is unreachable until the owner asks for it.
      if (dir === "adapters" && name === "migrate.js") continue
      if (!seen.has(join(root, "plugin/src", dir, name))) {
        assert.deepEqual([dir + "/" + name + " is an orphan"], [], "orphan modules help nobody")
      }
    }
  }
  assert.deepEqual(onDisk.filter((name) => !seen.has(join(root, "plugin/src", name))), [], "orphan modules help nobody")
})

test("the shipped JSON files parse", () => {
  for (const file of ["plugin/package.json", ".opencode/opencode.json"]) JSON.parse(readFileSync(join(root, file), "utf8"))
})

test("every shell entry point is valid sh, and the CI job is bounded in time", async () => {
  const scripts = (await readdir(join(root, "scripts"))).filter((name) => name.endsWith(".sh")).map((name) => join(root, "scripts", name))
  for (const script of [...scripts, join(root, "install.sh"), join(root, "uninstall.sh")]) await run("sh", ["-n", script])
  assert.match(await readFile(join(root, ".github/workflows/verify.yml"), "utf8"), /timeout-minutes:\s*\d+/)
})