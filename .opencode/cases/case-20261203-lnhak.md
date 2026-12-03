# case-20261203-lnhak

question: 用一句话说明这个项目的目标
truthType: generative
status: verdict
createdAt: 2026-12-03T11:48:56.916Z

## Evidence
- file · README.md:3 · 项目自述一句话定位：『一套通用真相引擎：把任何任务当作案件，通过证据、反证与裁决寻找有出处的结论。』——直接命中问题答案。 · accessed=2026-12-03
- file · README.md:5-11 · 核心四条公理：任务即案件；真相=证据支撑且经反证幸存的主张；无 consent 不行动；一切可归档、可校准、可回滚——与一句话目标互相印证。 · accessed=2026-12-03
- file · PLAN.md:3-4 · 『世界上所有任务都是找出真相』；『本项目不是一个 Git 工具箱，而是一套通用真相引擎』——显式排除 Git 工具箱替代解释。 · accessed=2026-12-03
- file · PLAN.md:8-9 · 第一公理『任务即案件：任何输入都是一个待查案件』、第二公理定义真相为『证据支撑、经反证幸存的主张』并追求可复核的操作性真相——目标的通用性与方法论内核。 · accessed=2026-12-03
- file · PLAN.md:15-30 · 架构闭环：任务输入→收案→真相类型识别→证据适配→调查剧本(evidence→inference→counterexample)→裁决→人类校准→归档→必要时 consent 行动——目标落地的完整流程。 · accessed=2026-12-03
- file · PLAN.md:104,191 · 类型表定义 generative=『什么最符合约束：写作、设计、命名』，且把『/case 给这个项目写一句准确的定位』列为 generative spike——支撑本题分类并佐证目标句形态。 · accessed=2026-12-03
- file · plugin/src/constants.js:DIRECTIVE · 运行时注入会话的 DIRECTIVE 首句『You are operating in the TRUTH engine.』并要求『Treat every task as a detective case: observe, classify from evidence, gather proof, attempt a counterexample, then deliver a verdict.』——目标在运行时实现层与文档自述一致。 · accessed=2026-12-03
- file · plugin/src/tools.js:9-217 · 真实注册 truth_evidence/classify/hypothesis/falsify/replicate/peer_review/verdict/consent/calibrate 九工具，证明『证据→反证→裁决』管线不是文档口号。 · accessed=2026-12-03
- file · plugin/package.json:2 · 包名 opencode-truth，依赖 @opencode/plugin 2.4.1——交付形态元数据佐证（OpenCode 插件）。 · accessed=2026-12-03
- file · scripts/verify-model.sh:15 · 本项目把『用一句话说明这个项目的目标』本身用作当前会话模型全流程自检的提示词——该问法是项目自设的目标验收问法。 · accessed=2026-12-03
- file · .opencode/cases/case-20261203-8d5an.md:17 · 同一问题此前裁决 FOUND（confidence 0.95），措辞与本结论一致，构成独立先例佐证（弱证据，非权威）。 · accessed=2026-12-03

## Verdict
claim: 一句话：这个项目的目标是做一套通用『真相引擎』——把任何任务当作案件，用证据→反证→裁决的管线得出有出处、可复核的结论；以 OpenCode 插件 /case 命令形式交付，改变世界前须取得人的 consent，案件与误判全部留痕可回滚。状态 FOUND：预测检验、独立复现与 truth-skeptic 独立同行评议（support）均已完成。评议残留弱点（不推翻结论）：分类边界可争（同问先例中有 factual 也有 generative，但两者给出同一答案）、一句话涵盖交付形态与边界偏长、证据均为项目自述且同仓佐证有回声性——对『项目声称的目标』这一问题，自述正是恰当的权威。
confidence: 0.9
status: FOUND
falsification: 若 README.md:3 或 PLAN.md:3-4/8-9 的目标陈述被改写为某个具体工具箱/TUI 产品并否认『通用真相引擎』闭环，或插件实现缺失 truth_evidence/truth_falsify/truth_verdict 与 /case 收案流程（constants.js 的 DIRECTIVE、tools.js 九工具不再注册），则本结论被证伪。复核操作：只读 grep README/PLAN 是否仍有相反目标陈述（阴性对照已做，唯一命中为 scoring.md:52 类型权重规则与 PLAN.md:4/134 的显式否定）；核对 plugin/src/tools.js 的工具注册、commands.js:103 的 truthType='unknown' 与常量 DIRECTIVE 是否仍在。若 reviewer 后续以新证据改为 challenge，应重开案件复核。

## Counterexamples
- 尝试用 H2/H3/H4 反证：目标其实只是『给 OpenCode 装一个 /case 命令插件外壳』或『某个具体工具箱/TUI 产品』。只读阴性检索（grep -rniE 'git 工具箱|工具箱|TUI|goal|目标|定位|首要目标' --exclude-dir=node_modules --exclude-dir=.opencode）结果：唯一命中为 scoring.md:52（类型权重规则，非目标）、PLAN.md:4（明确否定 Git 工具箱）、PLAN.md:134（明确否定 TUI）、PLAN.md:191（generative spike）、verify-model.sh:16/verify-external.sh:12（验证提示词）。未见任何宣称目标是具体工具箱或 TUI 产品的相反陈述。逐行核对 scripts/tui-smoke.py:1-16：它是用 pty.fork + opencode --standalone 的外部冒烟测试脚本，不是产品 TUI，反证 H4 不成立。核对 plugin/src/commands.js:103 truthType 初值仍为 'unknown'（旧『硬编码 factual』缺陷不存在），且 commands.js:139 明令 never assume factual，故『只是命令外壳』不能成立——插件还注册 context hook、agents、九个 truth_* 工具与事件归档（constants.js/tools.js 已取证）。评估：三条反例均未推翻 H1；唯一影响是把表述收窄为『以 OpenCode 插件 /case 命令形式交付的通用真相引擎』。未触发外部检索：本题问的是项目自述目标，仓库 L1 文档与实现层足以判定，外部权威源无法推翻项目自身的声明。

calibration: pending


## Classification
问题『用一句话说明这个项目的目标』的交付物是一句受『准确＋一句话』双重约束的凝练定位陈述，属于 generative（什么最符合约束：写作/设计/命名），而非追问已发生事实的 factual、成因 causal、应否 normative、未来 predictive 或当前状态 operational。关键依据：本项目 PLAN.md §9 阶段 2 把近乎同型的『给这个项目写一句准确的定位』明确列为 generative spike；scoring.md 规定 generative 由 L4 定义输出目标、L1/L2 检验可行性与约束。替代分类 factual（仅复述 README/PLAN 记载的目标）亦有依据，且核心命题可被仓库 L1 证据核验，故保留为替代说明，但按交付形式与项目自身先例定为 generative。


## Scientific Method
hypothesis: H1：本项目目标可用一句话表述为——做一套通用『真相引擎』：把任何任务当作案件，通过证据→推理→反证→裁决→校准的管线，寻找有出处、可复核的操作性真相；以 OpenCode 插件 /case 命令形式交付，改变世界前须取得人的 consent，案件与误判全部留痕可回滚（它不是 Git 工具箱，也不是某个 TUI 产品）。
prediction: IF H1 成立，THEN 仓库内彼此独立的多类来源会收敛到同一目标陈述：README.md 首段一句话定位与四条核心公理；PLAN.md 引言/§0 自称『通用真相引擎』并显式否定『Git 工具箱』、给出案件→类型识别→证据→剧本→裁决→校准→归档/consent 的闭环；plugin/src/constants.js 运行时注入的 DIRECTIVE 要求把每个任务当侦探案件；plugin/src/tools.js 真实注册九个 truth_* 工具；plugin/package.json name=opencode-truth；scripts/verify-model.sh 用本题原文作模型自检提示词；且不存在宣称目标是某具体工具箱/TUI 产品的相反陈述。
test: 只读交叉比对取证：逐文件读取 README.md:1-11/32、PLAN.md:3-4/8-9/15-30、plugin/src/constants.js 的 DIRECTIVE、plugin/src/tools.js 工具注册、plugin/package.json、scripts/verify-model.sh；并用 grep 在仓库（排除 node_modules）中检索相反目标陈述。变量=目标陈述的来源维度（自述文档／设计文档／运行时常量／工具与命令注册／包元数据／验证脚本／历史先例案件）；因变量=各来源是否收敛于同一句话目标。全程不修改任何文件。
controls: 阴性对照：主动搜索替代/相反目标陈述（Git 工具箱、TUI 产品、仅命令外壳）。机制对照：核对 DIRECTIVE 与 truth_* 工具在插件实现中真实存在，避免把文档口号当实现。范围对照：仅用 /Users/idx/Documents/测试/真相 下文件，排除 node_modules；不把目录名/文件名当目标陈述。先例对照：既往同问案件只作弱佐证不作权威。
uncertainty: 『目标』本质是自述意图，文档可能高于实现（aspirational）；『一句话』措辞带生成式综合成分，但核心命题（通用真相引擎、任务即案件、证据→反证→裁决、无 consent 不行动、可归档可校准可回滚）可由 L1 仓库证据核验。所有信号均为作者自述，缺少外部独立佐证，但对『项目声称的目标』问题可接受。
alternatives: H2：目标只是给 OpenCode 装一个 /case 命令插件外壳而非通用引擎（verify*.sh 大量篇幅检查注册/storage）；H3：目标是某个 Git 工具箱（PLAN.md:4 明示否定）；H4：目标是 TUI 产品（PLAN.md:119 否定，scripts/tui-smoke.py 仅为 pty 测试脚本）；H5：本问应归 factual，答案只是复述文档事实（保留为替代分类）。


## Replication
- 第二独立路径：首轮取证以 README.md/PLAN.md 正文为主；本轮改用首轮未逐一读取的实现/元数据/验证/先例文件，并以 tools.read 逐文件读取 + grep 机制核对（而非首轮目录清单与正文通读）。读取 plugin/src/constants.js（DIRECTIVE）、plugin/src/tools.js（九个 truth_* 工具注册）、plugin/src/commands.js（truthType='unknown' 与 never assume factual）、scripts/tui-smoke.py（pty 测试脚本）、scripts/verify-model.sh:16（本题原文作自检提示词）、plugin/package.json（name=opencode-truth），并读取既往同问案件 case-20261203-8d5an.md（同问裁决 FOUND, 0.95）。: constants.js 注入『You are operating in the TRUTH engine』与『observe, classify from evidence, gather proof, attempt a counterexample, then deliver a verdict』；tools.js 真实注册 truth_evidence/classify/hypothesis/falsify/replicate/peer_review/verdict 等工具；commands.js:103 truthType 初值 unknown 且明令不得假设 factual；tui-smoke.py 为 pty 外部冒烟测试非产品 TUI；verify-model.sh:16 用本题原文作模型自检；package.json name=opencode-truth；先例 8d5an 对同一问题裁决为『通用真相引擎…以 OpenCode 插件 /case 命令形式交付』。与首轮 README.md:3 / PLAN.md:3-4,8-9 的结论收敛，且未发现相反目标陈述。先例仅作弱佐证，主证据仍是 README/PLAN 自述与运行时实现的一致性。 (independent) — 路径独立于首轮：实现层与元数据 + 验证脚本 + 历史先例，非同一文件的重复读取；先例案件可能同源回声，仅作弱佐证。


## Peer Review
- truth-skeptic: support — Independent first-hand verification: re-read the case file and every cited source (README.md:3,5-11; PLAN.md:3-4,8-9,15-30,104,134,191; plugin/src/constants.js DIRECTIVE; plugin/src/tools.js nine truth_* registrations; plugin/src/commands.js:103,139; plugin/package.json:2,9; scripts/verify-model.sh:16; scripts/verify-external.sh:12; scripts/tui-smoke.py:1-16; scoring.md:52; prior case 8d5an). All line-number citations are accurate, including the out-of-range-prone PLAN.md:191 ('generative' spike) and commands.js:103 (truthType='unknown'). The core claim that the project self-describes as a general 'truth engine' (任务即案件 + 证据→反证→裁决 + consent + 留痕回滚) converges across README, PLAN and the runtime implementation; no contrary 'Git toolbox / TUI product' goal statement exists. Falsification test is well-formed and re-checkable; my reproduction of the negative-control grep found only scoring.md:52, PLAN.md:4/134/191 and the verify scripts (plus @opentui deps in plugin/package-lock.json, which are dependencies, not goal claims). PROBABLE (downgraded from FOUND while peer review pending) is mechanically correct. I therefore support the claim.
Weak links: (1) Classification is contestable and internally inconsistent — the identical question was recorded as 'factual' in prior case 8d5an (whose own line 14 says the engine preset factual), and in this repo the same question appears under BOTH 'factual' (e.g. 3ugjx, nuc6m, 8d5an) and 'generative' (vqqor, zmjy4, k93zy, 6hbl3); so 'project's own precedent = generative' is not solid. Still, factual/generative reach the same answer, so this does not falsify the claim. (2) The 'one sentence' verdict is over-stuffed with delivery form, consent, rollback and 'it is not X/TUI' negations — more than the goal proper; a tighter sentence would better answer the question. (3) All evidence is author self-description; the 'independent replication' reads more files from the same repo by the same method, and the prior-case corroboration is an echo (likely same model/repo); that prior case's FOUND/0.95 also lacks prediction, replication and peer-review records, violating the engine's own FOUND gate, so it is especially weak corroboration. For 'what the project claims its goal is', self-description is the right authority, so these lower confidence but do not overturn the conclusion.

