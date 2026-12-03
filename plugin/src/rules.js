import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { DIRECTIVE, PLAYBOOKS } from "./constants.js"

export const RULES_DIR = fileURLToPath(new URL("../references/", import.meta.url))
export const RULE_FILES = Object.freeze(["scoring.md", "playbooks.md"])

// The directory is a parameter so the fallback can be tested without moving the real rulebook.
export async function readRules(dir = RULES_DIR) {
  try {
    const [scoring, playbooks] = await Promise.all(RULE_FILES.map((file) => readFile(join(dir, file), "utf8")))
    const label = (file) => `=== ${file} ===`
    return ["TRUTH RULES", DIRECTIVE, "", label(RULE_FILES[0]), scoring, label(RULE_FILES[1]), playbooks].join("\n")
  } catch (error) {
    return [
      "TRUTH RULES (fallback)",
      DIRECTIVE,
      "",
      "PLAYBOOKS",
      PLAYBOOKS,
      "",
      `Rule files unavailable: ${error?.message ?? String(error)}`,
    ].join("\n")
  }
}