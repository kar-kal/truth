// The rulebook and the playbooks, read from the installed reference directory.
import { readFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { join } from "node:path"

export const RULES_DIR = fileURLToPath(new URL("../../../references/", import.meta.url))
export const RULE_FILES = Object.freeze(["scoring.md", "playbooks.md"])

export async function readRules() {
  const parts = []
  for (const file of RULE_FILES) {
    parts.push("# " + file + "\n\n" + await readFile(join(RULES_DIR, file), "utf8"))
  }
  return parts.join("\n\n---\n\n")
}
