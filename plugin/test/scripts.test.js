import test from "node:test"
import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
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

test("bounded cuts off a hanging command, and a wait made of failing checks still ends on time", async (t) => {
  const base = await scratch(t)
  const started = Date.now()
  await assert.rejects(
    withLib(t, base, { TRUTH_TIMEOUT_S: "2", TRUTH_POLL_S: "1" }, "wait_until \"a hanging check\" bounded 1 node -e 'setTimeout(() => {}, 10000)'"),
    (error) => error.code === 1 && /FAIL: timed out after/.test(error.stderr),
  )
  assert.ok(Date.now() - started < 9000, `the wait should end within seconds; it took ${Date.now() - started}ms`)
})

test("the case helpers tell a new case apart from the ones that already exist", async (t) => {
  const base = await scratch(t)
  const cases = join(base, ".opencode", "cases")
  await mkdir(cases, { recursive: true })
  await writeFile(join(cases, "case-20261203-aaaaa.md"), "# old\nstatus: open\n")
  // set -e: a wrong value at any step fails the whole probe instead of being printed over.
  const { stdout } = await withLib(t, base, {}, [
    "set -e",
    `SNAPSHOT=$(mktemp); case_ids > "$SNAPSHOT"`,
    `[ -z "$(new_case_since "$SNAPSHOT")" ]`,
    `printf '# new\\n{"kind":"verdict"}\\n' > "$(case_file case-20261204-bbbbb)"`,
    `has_new_case "$SNAPSHOT"`,
    `[ "$(new_case_since "$SNAPSHOT")" = "case-20261204-bbbbb" ]`,
    `[ -f "$(case_file "$(new_case_since "$SNAPSHOT")")" ]`,
    `[ "$(latest_verdict_case)" = "case-20261204-bbbbb" ]`,
    "echo helpers-ok",
  ].join("; "))
  assert.equal(stdout.trim(), "helpers-ok")
})

test("a script without a live session refuses to start a scenario instead of hanging", async (t) => {
  const base = await scratch(t)
  await assert.rejects(
    withLib(t, base, { OPENCODE_SESSION_ID: "" }, `start_scenario model`),
    (error) => error.code === 1 && /FAIL: not inside an OpenCode session/.test(error.stderr),
  )
})

// A fake `opencode` CLI: it records what it is asked to do and answers the few calls a scenario makes.
async function fakeCli(t, { removeFails = false, postReply = '{"data":{"id":"ses_fake"}}' } = {}) {
  const dir = await scratch(t)
  const log = join(dir, "opencode.log")
  const reply = join(dir, "post.reply")
  await mkdir(join(dir, "bin"))
  await writeFile(reply, `${postReply}\n`)
  await writeFile(
    join(dir, "bin", "opencode"),
    [
      "#!/bin/sh",
      `echo "$*" >> "${log}"`,
      'case "$1 $2" in',
      '  "api get") exit 0 ;;',
      '  "api session.get") printf \'{"data":{"model":{"providerID":"p","id":"m"}}}\\n\' ;;',
      `  "api post") cat "${reply}" ;;`,
      `  "api session.remove") exit ${removeFails ? 1 : 0} ;;`,
      "  *) exit 0 ;;",
      "esac",
    ].join("\n"),
    { mode: 0o755 },
  )
  return { bin: join(dir, "bin"), log }
}

const probeEnv = (cli, base) => ({
  PATH: `${cli.bin}:${process.env.PATH}`, TMPDIR: process.env.TMPDIR, TRUTH_BASE: base, OPENCODE_SESSION_ID: "ses_caller",
})

const startProbe = (cli, base) => run("sh", ["-c", `. "${lib}"; start_scenario probe`], { env: probeEnv(cli, base) })

test("a scenario asks the CLI to remove the session it created, with session.remove", async (t) => {
  const cli = await fakeCli(t)
  const base = await scratch(t)
  const { stdout } = await startProbe(cli, base)
  assert.match(stdout, /session=ses_fake/)
  const calls = (await readFile(cli.log, "utf8")).trim().split("\n")
  assert.ok(calls.some((call) => call === "api session.remove --param sessionID=ses_fake"), calls.join("\n"))
  assert.ok(!calls.some((call) => call.includes("session.delete")), "session.delete does not exist in the V2 API")
})

test("a failed cleanup is reported instead of hidden", async (t) => {
  const cli = await fakeCli(t, { removeFails: true })
  const base = await scratch(t)
  const { stderr } = await startProbe(cli, base)
  assert.match(stderr, /WARNING: could not remove session ses_fake; delete it with: opencode session delete ses_fake/)
})

test("a session id that cannot be read fails loudly, even under set -eu", async (t) => {
  const cli = await fakeCli(t, { postReply: "<html>502 Bad Gateway</html>" })
  const base = await scratch(t)
  await assert.rejects(
    run("sh", ["-c", `. "${lib}"; set -eu; start_scenario probe`], { env: probeEnv(cli, base) }),
    (error) => error.code === 1 && /FAIL: could not read the id of the session/.test(error.stderr) && /502 Bad Gateway/.test(error.stderr),
  )
})

test("from a fresh session to the verdict: the helpers agree on what a case is called", async (t) => {
  const cli = await fakeCli(t)
  const base = await scratch(t)
  await startProbe(cli, base)
  const cases = join(base, ".opencode", "cases")
  await mkdir(cases, { recursive: true })
  await writeFile(join(cases, "case-20261204-abcde.md"), "# case-20261204-abcde\n{\"kind\":\"verdict\"}\n")
  const { stdout } = await run("sh", ["-c", `
. "${lib}";
set -e
SESSION=ses_fake
SNAPSHOT=$(mktemp)
wait_until "a verdict" has_new_verdict "$SNAPSHOT" "$SESSION"
ID=$(new_case_since "$SNAPSHOT")
[ "$ID" = "case-20261204-abcde" ]
[ -f "$(case_file "$ID")" ]
  [ "$(grep -m1 '"kind":"verdict"' "$(case_file "$ID")")" = '{"kind":"verdict"}' ]
echo "verdict-ok"
`], { env: { ...probeEnv(cli, base), TRUTH_TIMEOUT_S: "15", TRUTH_POLL_S: "1" } })
  assert.equal(stdout.trim(), "verdict-ok")
})