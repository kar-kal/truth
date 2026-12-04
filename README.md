# 真相

一套通用真相引擎：把任何任务当作案件，通过证据、反证与裁决寻找有出处的结论。

## 原则

- 任务即案件
- 真相 = 证据支撑且经反证幸存的主张
- 无 consent 不行动
- 一切可归档、可校准、可回滚

这是目标。现状：新引擎已切换落地——结论由账本按规则书的条件派生（`FOUND` 的定义以规则书为唯一来源），外部行动经 `/case act` 的同意流程并被如实标记为模型中介；「可回滚」尚未实现。未实现项与决策编号见 `REFACTOR-PLAN.md`，完整设计见 `PLAN.md`。

## 安装

仅需 GitHub，无需 npm。仓库是公开的，不需要登录：

```sh
curl -fsSL https://raw.githubusercontent.com/kar-kal/truth/main/install.sh | sh
```

也可以用 `gh`（经由 GitHub 认证的通道）：

```sh
gh api -H 'Accept: application/vnd.github.raw' repos/kar-kal/truth/contents/install.sh | sh
```

卸载：

```sh
gh api -H 'Accept: application/vnd.github.raw' repos/kar-kal/truth/contents/uninstall.sh | sh
```

安装脚本把插件 clone 到 `~/.config/opencode/plugins/truth` 并写入 `~/.config/opencode/opencode.json` 的 `plugins`。可设 `TRUTH_HOME` / `OPENCODE_CONFIG` / `TRUTH_REPO` 覆盖。

## 使用

```text
/case <任务描述>      自动收案、调查、裁决
/case verify <caseID>  两个独立 reviewer 复审案件
/case rereview <caseID> 豁免未核验条目、重置评议预算并重锚链（人工）
/case act <caseID> <行动>  经人类同意后执行外部行动
/case ledger          查看案件、分数、徽章
/case rules           查看规则书与调查剧本
```

调查工具：`truth_classify`、`truth_hypothesis`、`truth_evidence`、`truth_falsify`、`truth_replicate`、`truth_peer_review`、`truth_consent`、`truth_verdict`、`truth_calibrate`。案件以 `unknown` 开案。同行评议只能由 `truth-skeptic` / `truth-advocate` 写入，工具层强制；校准与外部行动的同意由调查代理记录，工具层目前不校验调用者是谁。

## 配置

运营参数集中在一个地方（`plugin/src/config.js`），每一项都有默认值、边界和理由；代码的其他位置不得再内嵌这类数值。需要覆盖时，把插件条目从字符串写成对象：

```jsonc
{
  "plugins": [
    {
      "package": "/home/you/.config/opencode/plugins/truth/plugin",
      "options": { "reviewerSteps": 30, "lock": { "leaseMs": 10000, "waitMs": 20000 } }
    }
  ]
}
```

| 选项 | 默认 | 含义 |
| --- | --- | --- |
| `reviewerSteps` | 不设置 | 两个 reviewer 子代理的步数预算。不设置时不向平台声明预算，与内置子代理的做法相同（平台对未声明预算的子代理实际给多少步，以平台为准）；设置时不得低于 4（读完案卷、核对一条引用、记录评议，留一步余量） |
| `lock.leaseMs` | `5000` | 持锁方的租期，持锁期间每半个租期续租一次 |
| `lock.waitMs` | `5000` | 竞争者等待锁的最长时间；`1` 表示只试一次就放弃。放弃之后，当前实现会在不持锁的情况下继续执行写入（已知缺陷，见 `REFACTOR-PLAN.md` 的 AD-8） |
| `lock.pollMs` | `50` | 竞争者轮询间隔；租期不得小于它的 4 倍 |
| `casesDir` | `<位置目录>/.opencode/cases` | 案件档案目录；相对路径按位置目录解析，不按进程工作目录 |
| `ledgerLimit` | `10` | `/case ledger` 列出的最近案件数 |
| `approvalBytes` | `32` | 同意令牌的随机字节数（以十六进制显示） |
| `commitBudgetMs` | `5000` | 提交前必须剩余的租期下限，不足先续租（AD-8） |
| `pendingActionTtlMs` | `900000` | 待办外部行动的过期时间（AD-5） |

拼错的选项名或越界的值会让插件在加载时报错，而不是被静默忽略。多个位置若把 `casesDir` 指到同一目录，它们各有一份账本和一把锁，只有案件文件放在一起；案件号生成时同时查账本与磁盘，不会覆盖别处的案卷。

## 位置

- 设计：`PLAN.md`；重构计划与决策编号：`REFACTOR-PLAN.md`
- 插件：`plugin/`，零运行时依赖（入口直接导出装配对象，与 `Plugin.define` 的恒等写法等价）
- 插件模块：`plugin/src/index.js`（入口）→ `registration/`（装配：`index`、`tools`、`commands`、`cases`、`provenance`、`agents`）→ `adapters/`（`caseFile`、`lock`、`render`、`rules`、`migrate`）→ `core/`（`entries`、`chain`、`ledger`、`derive`、`grammar`、`config`、`constants`、`roles`）；导入只向内，由仓库 lint 强制
- 规则书与剧本：`plugin/references/scoring.md`、`plugin/references/playbooks.md`
- 案件档案：`.opencode/cases/`，由 `/case` 在运行时产生，被 `.gitignore` 忽略；要保留某份案卷就 `git add -f`
- 验证：`sh scripts/verify.sh`——每个模块与脚本的语法检查，加上全部测试；不需要会话或服务，CI 跑的就是它。原 `verify.sh` 的字符串断言与各自替代测试的对应见 `scripts/MAPPING.md`
- 测试：`plugin/test/*.test.js`——纯函数、命令语法、配置校验、锁、插件装配、用假 ctx 的注册契约、提示词 lint、仓库 lint、脚本库、安装脚本（`npm test --prefix plugin`）
- CI：`.github/workflows/verify.yml`（push/PR 运行 `scripts/verify.sh`，Node 22，`timeout-minutes: 10`）
- 全流程验证：`./scripts/verify-all.sh`——先跑 `verify.sh`，再跑 A8 自检（`scripts/self-test.sh`），再依次跑 7 个运行时场景。场景里的每次等待受墙钟上限 `TRUTH_TIMEOUT_S`（默认 300 秒）约束，其中对 OpenCode CLI 的每次调用另有时限；脚本退出时删除自己创建的会话。全矩阵已于 2026-12-04 在新引擎上跑通（model、meta、science、scientific、smoke、reverify、external 全部通过；reverify 场景先由人执行 `/case rereview` 清空按内容键计的评议预算）
- 运行时场景（都需要当前会话与模型，共用 `scripts/lib.sh`，轮询间隔 `TRUTH_POLL_S` 默认 5 秒）：`verify-model.sh`（一句话问题到达裁决）、`verify-meta.sh`（关于引擎自身的问题用运行时证据回答）、`verify-science.sh`（先分类再取证）、`verify-scientific.sh`（假设、预测、对照、复现、同行评议）、`verify-smoke.sh`（`/case` 端到端建案）、`verify-reverify.sh`（`/case verify` 写入两位 reviewer 的评议；默认复审最近一份已裁决案件，可用 `TRUTH_REVERIFY_CASE` 指定）、`verify-external.sh`（web 来源与 accessedAt）；另有不在全矩阵里的 `verify-architecture.sh`

## 工程化保障

- **单文件案卷**：`cases/<id>.md` 里，标记行之间是规范化 JSON（机器真相），其下是给人读的视图；保存用临时文件 + `rename` 原子写，解析失败带码报错。
- **派生即门槛**：`truth_verdict` 记录请求的状态；实际状态由账本按八条条件派生（阶梯 `INSUFFICIENT → CONTESTED → FOUND/PROBABLE`，请求是上界），工具回复里带状态与缺失项。没有条数式的降级。
- **写入时来源核对**：条目在写入当时从工具上下文记录 `{sessionID, messageID, callID}` 并核对；缺任何一个即记为 `unverified`。`unverified` 不计入 FOUND、其 challenge 仍然封顶；`/case rereview` 可豁免（豁免条目永不计数、不再压低状态）。
- **链头哈希**：每次保存把 `{head, count}` 锚定进插件 storage；装载时从文件重算。失配 → 账本显示「写入路径之外被改动」；无记录 → 「无先前锚点」；两者都把派生状态封顶在 `PROBABLE`，直到人工 `/case rereview` 显式重锚。
- **评审独立性**：`truth_peer_review` 只接受 reviewer 子代理；无身份即拒绝（fail closed）。reviewer 调用其他任何 `truth_*` 写工具都会被拒。
- **锁**：创建即 link（无空窗）；等不到锁是显式 `LedgerBusy`，绝不在无锁状态下写入；提交前复核 owner + generation 并保证剩余租期不小于 `commitBudgetMs`，不足先续租。
- **同意**：外部行动经 `/case act` 生成一次性 token（带过期时间）；`truth_consent` 必须提供匹配的 token 与 action。默认流程下同意与校准都由代理转述并如实标记 `model-mediated`——引擎不声称硬性人工闸门。
- **命令面**：`/case` 的保留字用错只打印用法、不会误开案；`open` 仅在紧接另一个保留字时是转义入口；空输入与裸案件号不开案。上一代引擎的旧案卷不读不写：账本跳过并注明，对其执行命令会如实回答 legacy，迁移只在 owner 要求时运行。
- **配置**：9 个运营参数各有默认值与边界，拼错或越界在加载时报错。
- streak/badges 属于展示层（D8），当前引擎不维护；由账本派生是后续里程碑。

## 实施状态

重构计划（`REFACTOR-PLAN.md`）的实施已全部落地并**完成切换**（P1 `core/`、P2 `adapters/`、P3 `registration/`、P4 迁移夹具、P5 验证与 CI、P6 文档与安装、P7 切换）：当前安装与运行的就是新引擎。运行时场景矩阵（`verify-all.sh`）已于 2026-12-04 在新引擎上全部通过。新引擎与上一代的关键差异：派生即门槛（无条数式降级）、内容键绑定评议、写入时来源核对、链头哈希检测越权改动、`/case rereview` 人工治愈路径。上一代引擎的旧案卷仍留在 `.opencode/cases/`，新引擎不读写它们；迁移（`adapters/migrate.js`）只在 owner 提出要求时执行。

## 规则只住一处

模型读到的文本各有分工。`plugin/test/prompt-lint.test.js` 检查的是：清单里的规则最多出现在一个来源中；任何两个来源之间没有内容词重合过半的句子；提示里没有步骤预算、没有对工具层守卫的复述、没有让模型再去开案的指令。它挡不住措辞完全改写的副本。

| 来源 | 放什么 |
| --- | --- |
| 会话指令（`plugin/src/constants.js` 的 `DIRECTIVE`，注入每个会话） | 证据从哪来的三条规则，证据不足时必须明说，不得编造 |
| `/case` 提示（`plugin/src/commands.js`） | 程序：按什么顺序、用哪个工具 |
| 规则书（`plugin/references/scoring.md`） | 策略：证据分级、真相类型、每种裁决状态的要求、外部行动的同意、置信度 |
| 剧本（`plugin/references/playbooks.md`） | 十个调查模板 |
| reviewer 提示（`plugin/src/roles.js`） | 角色的目的、交回什么、不得改动什么 |

## 风格

专业内容，侦探表达。证据不足时明确说 `INSUFFICIENT EVIDENCE`，不编造事实。