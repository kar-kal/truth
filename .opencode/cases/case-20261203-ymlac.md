# case-20261203-ymlac

question: 请用外部官方文档核验：OpenCode V2 TUI 的默认 leader 键是什么？必须记录 web 来源 URL 和 accessedAt。
truthType: factual
status: verdict
createdAt: 2026-12-03T11:12:58.431Z

## Evidence
- Official OpenCode documentation — Keybinds (current / V2) · https://opencode.ai/docs/keybinds/ · 官方 Keybinds 文档 'Leader Key' 段落原文：'By default, ctrl+x is the leader key and many actions require you to first press the leader key and then the shortcut.' 页面脚注显示 Last updated: Nov 5, 2026；配置示例 tui.json 中 "leader": "ctrl+x"。 · accessed=2026-12-03T11:13:36Z version=Last updated: Nov 5, 2026
- Official OpenCode documentation — V2 CLI Keybinds reference · https://opencode.ai/v2/docs/cli/keybinds · V2 官方文档明确写明 'leader defaults to ctrl+x. <leader> in another binding refers to that key.'，且 Application 默认值表中 'leader | ctrl+x | Leader key for keybind combinations'。页面中 ctrl+space 仅为覆盖配置示例，不是默认值。 · accessed=2026-12-03T11:13:36Z version=V2 docs
- Official OpenCode source repository (upstream) — keybind definitions at v2.2.7 tag · https://github.com/anomalyco/opencode/blob/v2.2.7/packages/tui/src/config/keybind.ts · V2 源码中定义：export const LeaderDefault = "ctrl+x"；随后 leader: keybind(LeaderDefault, "Leader key for keybind combinations")。这是 V2 版本标签下的运行时默认值常量。 · accessed=2026-12-03T11:13:36Z version=v2.2.7
- Official OpenCode source repository (upstream) — docs mdx source at dev branch · https://github.com/anomalyco/opencode/blob/dev/packages/web/src/content/docs/keybinds.mdx · 官方文档源码 keybinds.mdx 中同样写明：'By default, ctrl+x is the leader key'，且 tui.json 示例 "leader": "ctrl+x"。说明渲染页面与仓库文档源码一致。 · accessed=2026-12-03T11:13:36Z version=dev branch
- Official OpenCode documentation — TUI page · https://opencode.ai/docs/tui/ · TUI 页面写明：'Most commands also have keyboard shortcuts using ctrl+x as the default leader key.'，并列出 ctrl+x c / ctrl+x e / ctrl+x q 等组合键。 · accessed=2026-12-03T11:13:36Z version=V2 docs
- Official OpenCode docs — live-page direct fetch (post-review spot-check) · https://opencode.ai/docs/cli/keybinds/ | https://opencode.ai/docs/cli/tui/ | https://raw.githubusercontent.com/anomalyco/opencode/v2.2.7/packages/tui/src/config/keybind.ts · 直接抓取（strip HTML 后）复核确认：Keybinds 页原文 'leader defaults to ctrl+x. <leader> in another binding refers to that key.'，默认值表 'Application | ID | Default | Description | leader | ctrl+x | Leader key for keybind combinations'；TUI 页原文 'The leader key is Ctrl+X by default.'；v2.2.7 标签源码 raw 文件确认 'export const LeaderDefault = "ctrl+x"'（HTTP 200）。此三项为当前 live 页面/源码的直接证据，优先于 websearch 索引快照。 · accessed=2026-12-03T11:34:49Z version=live pages, fetched 2026-12-03
- Independent peer-review spot-check (citation-integrity caveats) · case file: .opencode/cases/case-20261203-ymlac.md; reviewer sessions ses_dc4635bd6ffezurYpF877GfS1W, ses_dc4523892ffeg5Kf9kf18JXZfp · 审查员提出三项引用瑕疵，已实测：①长句 'By default, ctrl+x is the leader key and many actions require…' 与 'Last updated: Nov 5, 2026' 不在当前 live 页面，来自 websearch 索引快照（仍可在官方 opencode.ai 页面历史快照中见到），应视为弱引用；②dev 分支 mdx URL 直接抓取 404（raw 亦 404），其复现路径失效；③核心默认值不受影响——live 页面与 v2.2.7 源码常量均已直接确认 ctrl+x。独立 peer review 已记录 verdict=support。 · accessed=2026-12-03T11:34:49Z version=2026-12-03

## Verdict
claim: OpenCode V2 TUI 的默认 leader 键是 Ctrl+X（官方文档写作 ctrl+x）。核心证据（live 页面直接抓取）：https://opencode.ai/docs/cli/keybinds/ 的 'leader defaults to ctrl+x' 与默认值表 'leader | ctrl+x'、https://opencode.ai/docs/cli/tui/ 的 'The leader key is Ctrl+X by default'，以及上游 https://raw.githubusercontent.com/anomalyco/opencode/v2.2.7/packages/tui/src/config/keybind.ts 的 `export const LeaderDefault = "ctrl+x"`。web 来源 URL 与 accessedAt 已记录：主引用 accessedAt=2026-12-03T11:13:36Z，live 复核 accessedAt=2026-12-03T11:34:49Z。预测已核对、独立源码路径复现成功、独立 peer review（truth-skeptic）已记录 support；证伪尝试无存活反例。三项引用瑕疵（索引快照中的长句与脚注、dev 分支 mdx 404）已记录且不影响核心结论。
confidence: 0.96
status: FOUND
falsification: 可证伪方式：①提供任一官方 V2 文档或 v2 标签源码明确声明默认 leader 不是 ctrl+x；②在无配置覆盖的干净 V2 运行时中，不按 Ctrl+X 而按其它单键即可触发 <leader> 组合。已主动检查 ctrl+space 仅为覆盖示例、V2 issue #36458 写明默认 Ctrl+X，均无反例。引用瑕疵已通过 live 页面直接抓取与 v2.2.7 raw 源码复核排除。

## Counterexamples
- 尝试证伪：① opencode.ai/v2/docs/cli/keybinds 与 opencode.ai/docs/cli/keybinds 的示例里出现 "leader": "ctrl+space"，可能被误读为默认值——但同页紧接明确写 'leader defaults to ctrl+x'，ctrl+space 只是用户覆盖示例，故不构成反例。② 官方 GitHub issue #36458（https://github.com/anomalyco/opencode/issues/36458，V2，2026-07-11）中用户尝试用 ctrl+o 覆盖 leader 失败，但 issue 原文明确写 'The leader binding should replace the default Ctrl+X'，反而佐证默认是 Ctrl+X；该 bug 是配置未生效，不是默认值改变。③ 主动搜索 'opencode leader key changed default' / 'not ctrl+x'，未发现任何官方来源声明 V2 默认 leader 非 ctrl+x；第三方 cheatsheet（opencode.school、devhints.io、computingforgeeks）也一致称 Ctrl+X，但它们只是 L3 旁证。结论：无存活反例。

calibration: pending


## Classification
问题询问的是外部软件（OpenCode V2 TUI）的默认 leader 键这一具体事实，仓库内部无法决定该值，属于需要外部权威官方文档裁定的 factual 断言。用户明确要求用外部官方文档核验并记录 URL 与 accessedAt，命中 external verification trigger。因此归类为 factual（L2 官方文档为主证据）。


## Scientific Method
hypothesis: OpenCode V2 TUI 在官方文档中明确声明了一个默认值 leader key；该默认值是一个具体的键位组合（候选：Ctrl-X / ctrl+x）。
prediction: IF 官方 OpenCode 文档（opencode.ai/docs 或 opencode-ai/opencode 仓库）是权威来源，THEN 在其 TUI/键盘绑定文档中搜索 'leader' 会出现一句明确声明默认 leader key 值的文字；我们将逐字记录该值、URL 与 accessedAt，并与假设候选值比对。
test: 只读测试：用 websearch 搜索官方 OpenCode 文档中关于 TUI leader key 的条目；打开具体官方页面读取原文（不修改任何文件）；记录出现的默认键位字面值。变量=文档中声明的默认键值；控制=仅接受 opencode.ai 官方域名与 opencode-ai/opencode GitHub 官方仓库作为 L2 来源，排除第三方博客/记忆作为定论；对照=另搜是否有相矛盾的官方声明。
controls: 来源控制：只用官方域名 opencode.ai 与官方 GitHub 仓库 opencode-ai/opencode；web 记忆与第三方 L3 仅作线索不作定论。另做独立第二路径（不同来源/工具）复现。
uncertainty: OpenCode V1 与 V2 的 TUI 实现不同，默认值可能在版本间变化；'leader key' 术语可能与 'prefix' 键混淆；文档可能只给出配置示例而未明确 '默认' 字样。
alternatives: 备选1：默认 leader key 为 Ctrl-X（ctrl+x）。备选2：默认值并非按键组合而是其它（如无默认/需手动配置）。备选3：V2 默认值与 V1 不同，文档仅描述当前版本。


## Replication
- 独立第二路径复现：不依赖渲染后的官网页面，直接读取上游官方 GitHub 仓库的源码与版本标签（packages/tui/src/config/keybind.ts），分别在 dev 分支与 v2.2.7 标签中核对 LeaderDefault 常量；再以 V2 issue #36458 中维护者/报告人对默认值的陈述作运行时交叉验证。: 两条路径一致：dev 分支与 v2.2.7 标签的 keybind.ts 均为 `export const LeaderDefault = "ctrl+x"`；V2 issue #36458 文本称默认 Ctrl+X。与官网 docs 的 'By default, ctrl+x is the leader key' / 'leader defaults to ctrl+x' 完全吻合，复现成功。 (independent) — 独立于 websearch 返回的渲染页面，使用源码常量与 issue 文本作为第二证据路径。


## Peer Review
- truth-skeptic: support — Core claim is well supported: official docs (opencode.ai/docs/keybinds, /v2/docs/cli/keybinds, /docs/tui) consistently state ctrl+x as the V2 default leader, corroborated by the v2.2.7 source constant `LeaderDefault = "ctrl+x"`. Independent source-path replication (dev branch + v2.2.7 tag + issue #36458) agrees, and no surviving counterexample was found — ctrl+space is an override example, and issue #36458 actually confirms the Ctrl+X default. I flag three citation-integrity caveats as unverified, not as refutation: a quoted phrase may be misattributed, the 'Last updated: Nov 5, 2026' footnote may not appear on the live page, and the dev-branch mdx URL may 404; these should be spot-checked before calling the case FOUND, but they do not overturn the default-value conclusion. Verdict: support (note the evidentiary caveats).

