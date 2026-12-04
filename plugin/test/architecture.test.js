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

const count = (text, token) => text.split(token).length - 1

test("K and status each have one mechanical bearer", async () => {
  const files = await sources()
  const statusUsers = Object.entries(files).filter(([name, text]) => name !== "core/constants.js" && text.includes("STATUS_RANK"))
  assert.deepEqual(statusUsers.map(([name]) => name), ["core/policy.js"])
  const keyUsers = Object.entries(files).filter(([name, text]) => name !== "core/schema.js" && text.includes("contentKey("))
  assert.deepEqual(keyUsers.map(([name]) => name), ["core/projection.js"])
})

test("the command vocabulary is defined once and derived everywhere", async () => {
  const files = await sources()
  const definitions = Object.entries(files).filter(([, text]) => text.includes("export const COMMANDS"))
  assert.deepEqual(definitions.map(([name]) => name), ["core/commands.js"])
  assert.match(files["core/constants.js"], /import \{ LEDGER_COMMANDS \} from "\.\/commands\.js"/)
  assert.match(files["core/grammar.js"], /import \{ COMMANDS \} from "\.\/commands\.js"/)
  assert.doesNotMatch(files["core/grammar.js"], /const VERBS/)
  assert.match(files["core/schema.js"], /COMMAND_NAMES/)
})

test("dependencies point inward", async () => {
  const files = await sources()
  for (const [name, text] of Object.entries(files)) {
    if (name.startsWith("core/")) {
      assert.doesNotMatch(text, /from "\.\.\/(adapters|registration)\//, name + " imports outward")
    }
    if (name.startsWith("adapters/")) {
      assert.doesNotMatch(text, /from "\.\.\/registration\//, name + " imports outward")
    }
  }
})

test("presentation stays out of the core", async () => {
  const files = await sources()
  assert.doesNotMatch(files["core/schema.js"], /summaryOf|renderCase/)
  assert.match(files["adapters/render.js"], /function summaryOf/)
})

test("the installer ships runtime only", async () => {
  const install = await readFile(join(root, "..", "install.sh"), "utf8")
  assert.match(install, /rm -rf "\$DEST\/plugin\/test"/)
  assert.match(install, /find "\$DEST\/scripts" -type f ! -name config_edit.py -delete/)
})
