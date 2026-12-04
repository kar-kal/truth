# 真相

一套通用真相引擎：把任何任务当作案件，通过证据、反证与裁决寻找有出处的结论。

## 原则

- 任务即案件
- 真相 = 证据支撑且经反证幸存的主张
- 无 consent 不行动
- 一切可归档、可校准、可回滚

这是目标。现状见下面的「工程化保障」：「可回滚」尚未实现，「无 consent 不行动」目前靠提示词约束，工具层不区分调用者是谁。未实现项与决策编号见 `REFACTOR-PLAN.md`，完整设计见 `PLAN.md`。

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
- 插件：`plugin/`，零运行时依赖（`Plugin.define` 用本地 shim，与官方实现的恒等函数等价）
- 插件模块：`plugin/src/{index,constants,config,roles,grammar,guards,state,render,rules,agents,tools,commands}.js`
- 规则书与剧本：`plugin/references/scoring.md`、`plugin/references/playbooks.md`
- 案件档案：`.opencode/cases/`，由 `/case` 在运行时产生，被 `.gitignore` 忽略；要保留某份案卷就 `git add -f`
- 验证：`sh scripts/verify.sh`——每个模块与脚本的语法检查，加上全部测试；不需要会话或服务，CI 跑的就是它。原 `verify.sh` 的字符串断言与各自替代测试的对应见 `scripts/MAPPING.md`
- 测试：`plugin/test/*.test.js`——纯函数、命令语法、配置校验、锁、插件装配、用假 ctx 的注册契约、提示词 lint、仓库 lint、脚本库、安装脚本（`npm test --prefix plugin`）
- CI：`.github/workflows/verify.yml`（push/PR 运行 `scripts/verify.sh`，Node 22，`timeout-minutes: 10`）
- 全流程验证：`./scripts/verify-all.sh`——先跑 `verify.sh`，再跑 A8 自检（`scripts/self-test.sh`），再依次跑 7 个运行时场景。场景里的每次等待受墙钟上限 `TRUTH_TIMEOUT_S`（默认 300 秒）约束，其中对 OpenCode CLI 的每次调用另有时限；脚本退出时删除自己创建的会话。除 smoke 之外的场景在脚本改为共享库版本后尚未重跑
- 运行时场景（都需要当前会话与模型，共用 `scripts/lib.sh`，轮询间隔 `TRUTH_POLL_S` 默认 5 秒）：`verify-model.sh`（一句话问题到达裁决）、`verify-meta.sh`（关于引擎自身的问题用运行时证据回答）、`verify-science.sh`（先分类再取证）、`verify-scientific.sh`（假设、预测、对照、复现、同行评议）、`verify-smoke.sh`（`/case` 端到端建案）、`verify-reverify.sh`（`/case verify` 写入两位 reviewer 的评议；默认复审最近一份已裁决案件，可用 `TRUTH_REVERIFY_CASE` 指定）、`verify-external.sh`（web 来源与 accessedAt）；另有不在全矩阵里的 `verify-architecture.sh`

## 工程化保障

- 状态带 `schemaVersion: 1`，`migrate()` 归一化旧/残缺状态。
- `withLock()` 串行化写入；`acquireAdvisory()` 用独占创建的锁文件做跨实例 advisory lock，`renewLease()` 在长操作中续租；`writeCase()` 用临时文件 + `rename()` 原子写，失败只记 warning。
- `newId()` 同时在账本与磁盘上查重，避免撞号覆盖。
- `truth_verdict` 在工具层强制 `FOUND` 门槛：证据、预测、复现、同行评议缺任何一项（只查条数，不查内容与独立性）时降为 `PROBABLE`，并记录 `downgradedFrom` / `missing`；无证据的 `FOUND` 或 `PROBABLE` 降为 `INSUFFICIENT`。
- 规则书里尚未强制的部分：反证环节、复现的独立性、置信度下限；零证据的 `CONTESTED` 也不会被降级。`FOUND` 的条件定义以规则书（`plugin/references/scoring.md`）为唯一来源；实现差距见 `REFACTOR-PLAN.md` 的 AD-4。
- `truth_peer_review` 只接受 reviewer 子代理（`context.agent`），其他调用直接拒绝。
- reviewer 身份只能调用 `truth_peer_review`；它调用任何其他 `truth_*` 写工具都会在工具层被拒绝。
- `/case` 的保留字（`ledger`、`rules`、`verify`、`act`）用错时只打印用法，不会误开案件；拼错的保留字（如 `verfy`）是普通文本，会开案。`open` 只有紧接另一个保留字时才是转义入口（`/case open verify …`），其余情况下是普通的任务词。空输入与裸案件号不会开案。
- `truth_calibrate` 要求已有 verdict；`truth_consent` 要求非空 action。
- 外部行动由 `/case act` 生成一次性 consent token；`truth_consent` 必须提供匹配的 token 与 action，否则拒绝。
- 事件写入隔离在 `truth:events:*`，不写进账本；注册返回 disposable，cleanup 时释放。
- streak 只在接受裁决且该案没有已批准的外部行动时 +1；Override 归零。

## 实施状态

重构计划（`REFACTOR-PLAN.md`）的实施已全部落地并**完成切换**（P1 `core/`、P2 `adapters/`、P3 `registration/`、P4 迁移夹具、P5 验证与 CI、P6 文档与安装、P7 切换）：当前安装与运行的就是新引擎。运行时场景矩阵（`verify-all.sh`）是最后一项验收，需要时由 owner 执行。新引擎与上一代的关键差异：派生即门槛（无条数式降级）、内容键绑定评议、写入时来源核对、链头哈希检测越权改动、`/case rereview` 人工治愈路径。上一代引擎的旧案卷仍留在 `.opencode/cases/`，新引擎不读写它们；迁移（`adapters/migrate.js`）只在 owner 提出要求时执行。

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