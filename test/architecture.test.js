import test from "node:test"
import assert from "node:assert/strict"
import { readdir, readFile } from "node:fs/promises"
import { join, dirname } from "node:path"
import { fileURLToPath } from "node:url"

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const srcDir = join(root, "src")

async function sources() {
  const names = (await readdir(srcDir, { recursive: true })).filter((name) => name.endsWith(".js"))
  const map = {}
  for (const name of names) map[name] = await readFile(join(srcDir, name), "utf8")
  return map
}

test("the status has one computation point", async () => {
  const files = await sources()
  const users = Object.entries(files).filter(([name, text]) => name !== "core/constants.js" && text.includes("STATUS_RANK"))
  assert.deepEqual(users.map(([name]) => name), ["core/policy.js"])
})

test("observations are produced by the executor and written only by the CLI run path", async () => {
  const files = await sources()
  const writers = Object.entries(files).filter(([, text]) => text.includes("addObservation("))
  assert.deepEqual(writers.map(([name]) => name).sort(), ["cli/main.js", "core/ledger.js", "opencode/adapter.js"])
})

test("the platform adapter stays SDK-free and presentation has one home", async () => {
  const files = await sources()
  assert.ok(files["opencode/adapter.js"])
  assert.doesNotMatch(files["opencode/adapter.js"], /from "@opencode\/plugin"/)
  assert.match(files["opencode/plugin.js"], /from "@opencode\/plugin"/)
  const renderers = Object.entries(files).filter(([, text]) => text.includes("export function renderCase"))
  assert.deepEqual(renderers.map(([name]) => name), ["render/case.js"])
})

test("dependencies point inward", async () => {
  const files = await sources()
  for (const [name, text] of Object.entries(files)) {
    if (name.startsWith("core/")) {
      assert.doesNotMatch(text, /from "\.\.\/(adapters|registration|store|exec|cli)\//, name + " imports outward")
    }
    if (name.startsWith("exec/")) {
      assert.doesNotMatch(text, /from "\.\.\/(store|cli)\//, name + " imports outward")
    }
  }
})