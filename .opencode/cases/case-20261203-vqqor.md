# case-20261203-vqqor

question: 用一句话说明这个项目的目标
truthType: generative
status: verdict
createdAt: 2026-12-03T11:33:45.511Z

## Evidence
- file · README.md:1-3 · 项目首段自述为「一套通用真相引擎：把任何任务当作案件，通过证据、反证与裁决寻找有出处的结论」——直接给出目标定位。 · accessed=2026-12-03
- file · README.md:核心 (第5-11行) · 四条核心公理：任务即案件；真相=证据支撑且经反证幸存的主张；无 consent 不行动；一切可归档、可校准、可回滚。 · accessed=2026-12-03
- file · PLAN.md:引言与 §0 第一公理 · 「世界上所有任务都是找出真相」「本项目不是一个 Git 工具箱，而是一套通用真相引擎」，并重复四条公理，明确排除 Git 工具箱定位。 · accessed=2026-12-03
- file · PLAN.md:§1 架构总览 / §3 真相类型 / §6 调查剧本 · 架构闭环为 收案→类型识别→证据适配→调查剧本→裁决→人类校准→归档→consent 行动，配套 6 种真相类型与 10 个调查剧本，说明引擎的运作机制。 · accessed=2026-12-03
- file · plugin/src/index.js:1-40; plugin/src/constants.js:1-11; plugin/package.json:2 · 插件 id 为 truth，实际注册 context hook、agents、truth_* 工具、/case 命令与事件订阅；注入的 DIRECTIVE 首句「You are operating in the TRUTH engine」，实现与自述目标一致。 · accessed=2026-12-03

## Verdict
claim: 本项目的目标是把任何任务当作案件来侦办，用证据、反证与裁决得出有出处的结论，并在改变世界前取得人的同意——也就是一套通用真相引擎。
confidence: 0.9
status: FOUND
falsification: 若 README.md / PLAN.md 出现另一个明确的首要目标（例如明确定位为 Git 工具箱或仅做命令集合）并否认「通用真相引擎」闭环，或插件实现未注册证据/裁决工具、agent 与 /case 收案流程，则本结论被推翻。复核方式：grep -rniE '目标|定位|goal|工具箱' README.md PLAN.md + 检查 plugin/src/index.js 注册项。预测检验、独立复现均完成，truth-skeptic 子代理已记录独立 peer review（support），故由 PROBABLE 升级 FOUND。保留的弱点（不推翻结论）：预测复述了同一批自述文档，复现按文档独立而非实质独立，所有信号均为作者自述、无外部佐证；「任何任务」实现上受 OpenCode 插件边界约束；consent 来自公理3而非字面首句。

## Counterexamples
- 反证1（H1）：项目只是给 OpenCode 加一层 /case 命令插件，并非「真相引擎」。检验：PLAN.md §4 明确旧 10 个命令降级为内部调查剧本，plugin/src/index.js 除命令外还注册上下文 hook、truth_* 工具、三类调查 agent 与事件归档，故「只是命令集合」不成立。反证2（H2）：首要目标是 consent 门禁/评分校准等工程化机制。检验：README.md 将其列为「工程化保障」、PLAN.md §7 列为「成长机制」，均为支撑项；四条公理才是自述目标。两条反证均未推翻主张，仅说明一句话表述压缩了支撑机制。grep 全仓「目标/定位/goal」未发现与「通用真相引擎」竞争的首要目标，且 PLAN.md:4 明确否认「Git 工具箱」。

calibration: pending


## Classification
问题要求「用一句话说明这个项目的目标」，本质是按约束写出一句准确的定位陈述，与 PLAN.md 阶段 2 把「给这个项目写一句准确的定位」归为 generative 的示例一致。该陈述所依据的项目目标本身是仓库内可核实的事实（README.md/PLAN.md），故 L1 文件证据约束产出，L4 用户指令决定输出格式（一句话）。记录为 generative，而非假设为 factual。


## Scientific Method
hypothesis: 本项目的目标可被概括为：做一套通用真相引擎——把任何任务当作案件，用证据、反证与裁决得出有出处的结论，并在改变世界前要求人的 consent。
prediction: IF 该假设成立，THEN README.md 首段与 PLAN.md 开篇会直接自称「通用真相引擎」并列出四条公理（任务即案件／真相=证据支撑且经反证幸存／无 consent 不行动／可归档可校准可回滚），且插件实现会注册 /case 收案、证据与裁决工具、调查角色与事件归档，形成该闭环。
test: 只读对照三处独立来源：(1) README.md 开头与核心小节；(2) PLAN.md 标题下引言与 §0 第一公理、§1 架构总览；(3) plugin/src/index.js 与 constants.js 的实际注册 Directive。变量为项目自述目标；控制为替代假设 H0：项目只是 Git 工具箱/CI 脚本集合。
controls: 若 README/PLAN 出现与「通用真相引擎」相矛盾的Other首要目标（例如明确定位为 Git 工具箱且无调查闭环），则假设被推翻。
uncertainty: 一句话概括必然压缩细节；工程化保障、成长机制、验证脚本是支撑而非首要目标，边界可能引起表述分歧。
alternatives: H0：项目是 Git 工作流工具箱（PLAN.md 明确否认）；H1：项目是仅面向 OpenCode 的命令集合；H2：项目核心是校准/评分系统而非调查引擎。


## Replication
- 第二独立路径：不依赖 README.md，只读 PLAN.md 引言与 §0/§1/§7，再交叉 plugin/src/constants.js 中实际注入会话的 DIRECTIVE 首句与 plugin/package.json 的 name=opencode-truth。: 三条独立信号一致：PLAN.md 自称「通用真相引擎」并给出案件→类型识别→证据→剧本→裁决→校准→归档/consent 的闭环；DIRECTIVE 实际文本以「You are operating in the TRUTH engine.」开头并要求每个任务当案件办；包名 opencode-truth。与 README.md 证据结论一致，未被反驳。 (independent) — 复现路径与主证据来源（README.md 首段）不重叠。


## Peer Review
- truth-skeptic: support — 目标陈述被多源直接支持：README.md:3 与 PLAN.md 引言/§0 均自称「通用真相引擎」「任务即案件」并列出四条公理（含「无 consent 不行动」），PLAN.md 明确否认「Git 工具箱」；plugin/src/index.js 实际注册 context hook、agents、truth_* 工具、/case 与事件归档，constants.js 的 DIRECTIVE 首句即「You are operating in the TRUTH engine」。H0/H1/H2 三条反证均有出处地被驳回，无竞争性的首要目标幸存，故支持。弱链：(1) prediction 几乎是所用证据文档的复述——假设与预测源自被检验的同一批文件，循环性较强；(2)所谓「独立复现」主要重述 PLAN.md 中同样的四条公理，只是文档独立而非实质独立，所有信号都是作者自述、无外部佐证（对「声称的目标」问题可接受，但不能证明引擎真的做到）；(3)「通用/任何任务」在实现上受限于 OpenCode 插件（opencode-truth、@opencode/plugin 2.4.1）；(4)一句话摘要中的 consent 条款是对字面自述句（仅提证据/反证/裁决）的扩展，虽 consent 确为公理 3。属压缩性瑕疵，不足以推翻主张。

