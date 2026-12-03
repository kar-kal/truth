# case-20261203-jpfjk

question: verify truth engine
truthType: factual
status: verdict
createdAt: 2026-12-03T07:55:51.346Z

## Evidence
- file · ~/.config/opencode/opencode.json:6 · The truth plugin is registered in the global OpenCode config's plugins array.
- tool · scripts/verify.sh:9-18 (live read-only replay) · Global config, project config and plugin package.json all parse as valid JSON; all six required artifacts (plugin entry, SKILL.md, scoring.md, playbooks.md, PLAN.md, verify.sh) exist; static preconditions of the shipped verifier pass.
- tool · opencode api get /api/command ; scripts/verify.sh:22-23 · The /case command is registered in the running OpenCode API (command name 'case' present).
- tool · opencode api get /api/agent ; scripts/verify.sh:24-25 · All three hidden agents truth-investigator, truth-skeptic and truth-advocate are registered in the running OpenCode API.
- file · ~/.config/opencode/plugins/truth/src/index.js:60,83,109,221,257 · Plugin is built with Plugin.define and installs a context hook (this session's system prompt carries the TRUTH DIRECTIVE), agent transforms, four truth_* tools and the /case command; the /case intake prompt template produced the exact investigation brief being executed now. Note truthType is hardcoded 'factual' at intake (line 257).
- file · .opencode/cases/case-20261203-8d5an.md · A prior case holds 6 evidence lines, 1 counterexample, and a FOUND verdict (confidence 0.95, falsificationTest present) written to disk — direct proof that truth_evidence, truth_falsify and truth_verdict persist their state and render it into case files.
- file · .opencode/cases/ (6 case-*.md files); ~/.config/opencode/plugins/truth/node_modules -> /Users/idx/opencode-a2ui/node_modules · Six case files exist (including several 'verify truth engine' intakes), so case creation and writeCase work end to end; the @opencode/plugin dependency resolves (Plugin.define is a function). The node_modules symlink to the a2ui project is a documented fragility (README), currently healthy.

## Verdict
claim: The truth engine is installed and operational in this session (truthType: operational — a live current-state verification): the truth plugin loads and injects the TRUTH directive into session context; the /case command and three hidden agents (investigator/skeptic/advocate) are registered in the running OpenCode API; the four truth_* tools are registered and were directly observed persisting evidence and counterexamples into .opencode/cases/case-20261203-jpfjk.md; all config JSON parses and every file required by scripts/verify.sh:9-25 exists. Caveats preserved as counterexamples: the verifier's write step was not re-run, truthType is hardcoded 'factual' at intake (index.js:257), and the dependency node_modules symlink is fragile.
confidence: 0.92
status: FOUND
falsification: Run ./scripts/verify.sh end to end and require the 'ALL OK' line — specifically its case-creation step (verify.sh:29-33), which was skipped here as a write. This verdict is overturned if: (a) a fresh full verifier run fails at any check; (b) GET /api/command lacks 'case' or GET /api/agent lacks the truth-* agents; (c) any of the three JSON files fails to parse or a required file disappears; (d) a truth_* tool write fails to appear in the case file on re-read; or (e) new sessions no longer receive the TRUTH context directive. Independently, the completeness caveat is confirmed if the hardcoded truthType at index.js:257 is not corrected.

## Counterexamples
- The shipped end-to-end verifier was NOT run in full: scripts/verify.sh:29-33 creates a new session and case file (a write side effect), which I skipped under the read-only/no-write constraint. I replayed only its read-only checks (static + registration) and relied on six pre-existing case files for case creation. If a fresh full run of ./scripts/verify.sh fails at 'case creation OK' / 'ALL OK', the claim that the engine works end to end is false. Missing: direct observation of the verifier's final success line in this run.
- Self-description defect: truthType is hardcoded to 'factual' at intake (index.js:257) for every case, despite the engine's own prompt asking the investigator to identify truthType and PLAN.md §3 defining six types. This case is a current-state verification (operational), yet the archive records 'factual'. Also no case shows calibration beyond 'pending' — truth_calibrate requires a human accept/override and remains unobserved in artifacts. If these are required for 'functional', the engine is only partially compliant.
- Dependency fragility: the plugin's node_modules is a symlink to /Users/idx/opencode-a2ui/node_modules (README warns it breaks if a2ui is removed). It resolves today, so the current-state claim holds, but the engine's robustness over time depends on an unrelated project.

calibration: pending