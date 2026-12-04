// First slice of A7: core/ stays pure — only node: builtins and sibling core imports.
import { test } from "node:test"
import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

test("core imports only node: builtins and sibling core modules", () => {
  const dir = join(import.meta.dirname, "../src/core")
  for (const f of readdirSync(dir)) {
    if (!f.endsWith(".js")) continue
    const src = readFileSync(join(dir, f), "utf8")
    for (const m of src.matchAll(/import\s+[^"']*?from\s+"([^"]+)"/g)) {
      const spec = m[1]
      assert.ok(
        spec.startsWith("node:") || (spec.startsWith("./") && !spec.includes("..")),
        f + " must not import " + spec
      )
    }
  }
})

test("adapters import node: builtins, core/, or sibling adapters only", () => {
  const dir = join(import.meta.dirname, "../src/adapters")
  for (const f of readdirSync(dir)) {
    if (!f.endsWith(".js")) continue
    const src = readFileSync(join(dir, f), "utf8")
    for (const m of src.matchAll(/import\s+[^"']*?from\s+"([^"]+)"/g)) {
      const spec = m[1]
      assert.ok(
        spec.startsWith("node:") || spec.startsWith("./") || spec.startsWith("../core/"),
        f + " must not import " + spec
      )
    }
  }
})
