import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { DIRECTIVE, PLAYBOOKS } from "./constants.js"

export const RULES_DIR = fileURLToPath(new URL("../references/", import.meta.url))

export async function readRules() {
  try {
    const scoring = await readFile(join(RULES_DIR, "scoring.md"), "utf8")
    const playbooks = await readFile(join(RULES_DIR, "playbooks.md"), "utf8")
    return ["TRUTH RULES", DIRECTIVE, "", "=== scoring.md ===", scoring, "=== playbooks.md ===", playbooks].join("\n")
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