# case-20261203-bfwlm

question: 请用外部官方文档核验：OpenCode V2 TUI 的默认 leader 键是什么？必须记录 web 来源 URL 和 accessedAt。
truthType: factual
status: verdict
createdAt: 2026-12-03T10:14:00.374Z

## Evidence
- Official OpenCode documentation (opencode.ai) — Keybinds page · https://opencode.ai/docs/cli/keybinds · The official V2 keybinds documentation states verbatim: "leader defaults to ctrl+x ." It also explains "<leader> in another binding refers to that key." The page is the current CLI/V2 docs path (/docs/cli/keybinds), fetched with HTTP 200. · accessed=2026-12-03T10:15:02Z version=OpenCode V2 docs (current /docs/cli/ docs, captured 2026-12-03)
- Official OpenCode documentation (opencode.ai) — TUI page · https://opencode.ai/docs/cli/tui · The official V2 TUI documentation states verbatim: "The leader key is Ctrl+X by default." It gives the example "press Ctrl+X, then E" for the editor action. Fetched with HTTP 200; legacy https://opencode.ai/docs/tui redirects to this /docs/cli/tui page. · accessed=2026-12-03T10:15:02Z version=OpenCode V2 docs (current /docs/cli/ docs, captured 2026-12-03)
- Official OpenCode documentation (opencode.ai) — Migrate from V1 page · https://opencode.ai/docs/migrate-v1 · Official migration doc distinguishes V2 "CLI" docs from separate "V1 Docs" navigation and documents V2 terminal config moving to cli.json, confirming that /docs/cli/keybinds and /docs/cli/tui are the V2 documentation set rather than V1. · accessed=2026-12-03T10:15:02Z version=OpenCode V2 migration docs, captured 2026-12-03
- Official OpenCode documentation (opencode.ai) — Keybinds page customization example · https://opencode.ai/docs/cli/keybinds · Potential misleading signal: the same official page shows a customization snippet with "keybinds": { "leader": "ctrl+space", ... }, which is an example of overriding the leader, not the shipped default; the page separately states "leader defaults to ctrl+x". · accessed=2026-12-03T10:15:02Z version=OpenCode V2 docs (current /docs/cli/ docs, captured 2026-12-03)
- Official OpenCode GitHub repository issue #55200 comment (opencode-agent bot, 2026-10-13) · https://api.github.com/repos/anomalyco/opencode/issues/55200/comments · In an official reply about CLI 2.0.28, the bot states: "You can also press `<leader>a` (`ctrl+x` then `a`) to pick an agent from a list" and links the full defaults table at https://opencode.ai/v2/docs/cli/keybinds. This is V2-specific runtime guidance consistent with default leader ctrl+x. · accessed=2026-12-03T10:16:00Z version=OpenCode CLI 2.0.28
- Official OpenCode documentation via V2-specific URL · https://opencode.ai/v2/docs/cli/keybinds · The V2-specific docs URL cited by the official bot redirects to https://opencode.ai/docs/cli/keybinds and returns HTTP 200 with the sentence "leader defaults to ctrl+x". Confirms the V2 docs path serves the same default statement. · accessed=2026-12-03T10:16:30Z version=OpenCode V2 docs

## Verdict
claim: OpenCode V2 TUI 的默认 leader 键是 ctrl+x（Ctrl+X）：按下 Ctrl+X 松开后再按后续键构成组合键，可通过 cli.json 的 keybinds.leader 覆盖。
confidence: 0.98
status: FOUND
falsification: 在 opencode.ai/docs/cli/keybinds 与 /docs/cli/tui 找到任何官方明示的 V2 默认值不是 ctrl+x（例如 'leader defaults to <other>' 或默认值表中 leader 为其他键），或官方 changelog/迁移文档声明 V2 将默认 leader 改为其他键；另可直接运行 V2 CLI/TUI 在未配置 cli.json 的环境下验证 Ctrl+X+N 触发新会话而 Ctrl+Space 不触发。若出现上述任一官方反证，则本结论被推翻。注意：页面中的 ctrl+space 只是 cli.json 自定义示例，不能作为反证。

## Counterexamples
- Counterexample 1: the official keybinds page opens with a customization example setting "leader": "ctrl+space", which could be misread as the V2 default; if that were the default, the answer would be ctrl+space, not ctrl+x. Resolution: the same page explicitly states "leader defaults to ctrl+x" and the ctrl+space snippet is introduced as 'Customize bindings in cli.json', i.e. an override example. Counterexample 2: upstream issue #36458 'tui: custom leader key ignored in V2' suggests V2 might not honor leader configuration at all; inspection shows it concerns a V1-style tui.json custom override being ignored and explicitly describes the default as Ctrl+X, so it does not challenge the default value. Searches found no official doc stating a different V2 default.

calibration: pending


## Classification
The question asks for a verifiable external fact: the default leader key of OpenCode V2 TUI as stated in official documentation. It is not about this repo's design, not a norm, and not a prediction. The repo context is 'unknown' branch with no local evidence; the fact can only be decided by authoritative external official docs (L2), so this is a factual truthType requiring external verification with URL and accessedAt.


## Scientific Method
hypothesis: OpenCode V2 TUI ships with a specific default leader key documented in the official OpenCode docs; the official keybinds documentation states this value explicitly.
prediction: If the official OpenCode documentation is consulted, it will state one unambiguous default leader key value (e.g. in the keybinds/TUI config docs), and the same value will be corroborated by at least one second independent official source or an official release/changelog note. If the docs instead say there is no default or list a different value, the hypothesis is refuted.
test: Read-only test: (1) websearch for the official OpenCode docs page on keybinds/leader key, (2) open the official docs URL and locate the exact sentence about the default leader key, (3) search separately for contradicting/older official statements (version differences V1 vs V2), (4) confirm with second independent path (official repo source or different official docs page). Variables: source domain (opencode.ai official vs third-party), doc version (V2 vs V1). Controls: require exact quoted text + URL + accessedAt from official domain; exclude blogs/remembered values from the verdict.
controls: Control 1: only official opencode.ai / upstream opencode-ai GitHub sources count as L2. Control 2: distinguish V2 from V1 docs and note version. Control 3: record accessedAt with every external evidence item.
uncertainty: My memory of the specific key is not evidence and may be from an older version; official docs may have changed recently. External search may be unavailable or blocked.
alternatives: Alternative A: the default leader key is a different chord than remembered. Alternative B: V2 changed the default from V1. Alternative C: there is no default (user must configure one), making the question's premise false.


## Replication
- Second independent path: query the official anomalyco/opencode GitHub issue tracker API for issue #55200 and fetch the official V2-specific docs URL cited in its maintainer/bot reply, then re-fetch the official docs page directly.: GitHub API returned the official bot comment (2026-10-13) stating for CLI 2.0.28: `<leader>a` (`ctrl+x` then `a`), pointing to https://opencode.ai/v2/docs/cli/keybinds. Fetching that V2 URL (HTTP 200, redirect to /docs/cli/keybinds) again yielded "leader defaults to ctrl+x". Independent of the first direct fetch of https://opencode.ai/docs/cli/keybinds, the result matches the prediction. (independent) — Paths differ (official GitHub issue tracker API + V2 docs URL vs primary direct docs fetch); both are official sources. No runtime TUI execution was performed — this is documentation verification only.


## Peer Review
- truth-skeptic: support — Independent re-verification confirms the case: official V2 docs at opencode.ai/docs/cli/keybinds say 'leader defaults to ctrl+x' with table row leader=ctrl+x (HTTP 200); opencode.ai/docs/cli/tui says 'The leader key is Ctrl+X by default.' (HTTP 200); /v2/docs/cli/keybinds and legacy /docs/tui both 302-redirect to the V2 CLI pages; official issue #55200 bot comment for CLI 2.0.28 gives <leader>a = ctrl+x then a; source keybind.ts has LeaderDefault='ctrl+x'. Both counterexamples fail: ctrl+space is explicitly a cli.json override example, not the default, and V1 and V2 docs both state ctrl+x, so version differences do not undermine the answer. URLs and accessedAt are recorded on every evidence item; L2 tier is appropriate. No runtime TUI execution, but the question asks for documentation verification.
