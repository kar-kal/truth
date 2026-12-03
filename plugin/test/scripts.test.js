import test from "node:test"
import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { promisify } from "node:util"
import { fileURLToPath } from "node:url"

const run = promisify(execFile)
const lib = fileURLToPath(new URL("../../scripts/lib.sh", import.meta.url))

async function scratch(t) {
  const dir = await mkdtemp(join(tmpdir(), "truth-lib-"))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return dir
}

// Runs BODY in a shell that has sourced lib.sh, with TRUTH_BASE pointing at a scratch repository.
async function withLib(t, base, env, body) {
  return run("sh", ["-c", `. "${lib}"; ${body}`], {
    env: { PATH: process.env.PATH, TMPDIR: process.env.TMPDIR, TRUTH_BASE: base, ...env },
  })
}

test("wait_until gives up loudly when a condition never holds", async (t) => {
  const base = await scratch(t)
  await assert.rejects(
    withLib(t, base, { TRUTH_TIMEOUT_S: "1", TRUTH_POLL_S: "1" }, `wait_until "a verdict" false`),
    (error) => error.code === 1 && /FAIL: timed out after 1s waiting for: a verdict/.test(error.stderr),
  )
})

test("wait_until returns as soon as the condition holds", async (t) => {
  const base = await scratch(t)
  const counter = join(base, "tries")
  const check = join(base, "check.sh")
  await writeFile(counter, "0\n")
  await writeFile(check, `#!/bin/sh\nn=$(( $(cat "${counter}") + 1 ))\nprintf '%s\\n' "$n" > "${counter}"\n[ "$n" -ge 3 ]\n`)
  const { stdout } = await withLib(
    t, base, { TRUTH_TIMEOUT_S: "60", TRUTH_POLL_S: "1" },
    `wait_until "three tries" sh "${check}"; echo "tries=$(cat "${counter}")"`,
  )
  assert.equal(stdout.trim(), "tries=3")
})

test("the case helpers tell a new case apart from the ones that already exist", async (t) => {
  const base = await scratch(t)
  const cases = join(base, ".opencode", "cases")
  await mkdir(cases, { recursive: true })
  await writeFile(join(cases, "case-20261203-aaaaa.md"), "# old\nstatus: open\n")
  const body = [
    `SNAPSHOT=$(mktemp); case_ids > "$SNAPSHOT"`,
    `if has_new_case "$SNAPSHOT"; then echo "unexpected new case"; exit 1; fi`,
    `printf '# new\\nstatus: verdict\\n' > "$(case_file case-20261204-bbbbb)"`,
    `has_new_case "$SNAPSHOT"`,
    `[ "$(new_case_since "$SNAPSHOT")" = "case-20261204-bbbbb" ]`,
    `[ "$(latest_verdict_case)" = "case-20261204-bbbbb" ]`,
    `[ "$(case_status case-20261203-aaaaa)" = "status: open" ]`,
    `[ "$(case_status case-20261204-zzzzz)" = "no file" ]`,
    `echo helpers-ok`,
  ].join("; ")
  const { stdout } = await withLib(t, base, {}, body)
  assert.equal(stdout.trim(), "helpers-ok")
})

test("a script without a live session refuses to start a scenario instead of hanging", async (t) => {
  const base = await scratch(t)
  await assert.rejects(
    withLib(t, base, { OPENCODE_SESSION_ID: "" }, `start_scenario model`),
    (error) => error.code === 1 && /FAIL: not inside an OpenCode session/.test(error.stderr),
  )
})