# 真相

一套通用真相引擎：把任何任务当作案件，通过证据、反证与裁决寻找有出处的结论。

## 核心

- 任务即案件
- 真相 = 证据支撑且经反证幸存的主张
- 无 consent 不行动
- 一切可归档、可校准、可回滚

完整设计见 `PLAN.md`。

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
/case act <caseID> <行动>  经人类同意后执行外部行动
/case ledger          查看案件、分数、徽章
/case rules           查看侦探规则与调查剧本
```

调查工具：`truth_classify`、`truth_hypothesis`、`truth_evidence`、`truth_falsify`、`truth_replicate`、`truth_peer_review`、`truth_consent`、`truth_verdict`、`truth_calibrate`。案件先以 `unknown` 开案；同行评议只能由 `truth-skeptic` / `truth-advocate` 独立子代理写入，人类只做 Accept / Override 校准和外部行动同意。

## 配置

运营参数集中在一个地方（`plugin/src/config.js`），每一项都有默认值、边界和理由；代码的其他位置不得再内嵌这类数值。不配置时不需要改动现有的字符串写法。有两处默认值相对旧代码是有意改变的：reviewer 不再带 6 步的步数上限；同意令牌从 36 进制改为 64 位十六进制。需要覆盖时，把插件条目从字符串写成对象：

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
| `lock.waitMs` | `5000` | 竞争者等待锁的最长时间；`1` 表示只试一次就放弃。放弃之后，当前实现会在不持锁的情况下继续执行写入（已知缺陷，计划改为显式报错） |
| `lock.pollMs` | `50` | 竞争者轮询间隔；租期不得小于它的 4 倍 |
| `casesDir` | `<位置目录>/.opencode/cases` | 案件档案目录；相对路径按位置目录解析，不按进程工作目录 |
| `ledgerLimit` | `10` | `/case ledger` 列出的最近案件数 |
| `approvalBytes` | `32` | 同意令牌的随机字节数（以十六进制显示） |

拼错的选项名或越界的值会让插件在加载时报错，而不是被静默忽略。多个位置若把 `casesDir` 指到同一目录，它们各有一份账本和一把锁，只有案件文件放在一起；案件号生成时同时查账本与磁盘，不会覆盖别处的案卷。reviewer 的身份定义只有一处（`plugin/src/roles.js`）：注册 reviewer 与守卫接受谁的评议，读的是同一份定义。

## 位置

- 计划：`PLAN.md`
- 插件：`plugin/`（项目内；无 npm 依赖，`Plugin.define` 用本地 shim）
- 插件模块：`plugin/src/{index,constants,config,roles,grammar,guards,state,render,rules,agents,tools,commands}.js`
- 规则书：`plugin/references/`（外部核验与元调查也在其中）
- 案件档案：`.opencode/cases/`，由 `/case` 在运行时产生。本仓库用 `.gitignore` 忽略整个目录（2026-12-04，owner 决定）：2026-12-03 积累的 52 份验证用案卷已从仓库删除，git 历史里仍有；要保留某份案卷就 `git add -f`。本机归档的 14 份未裁决 smoke 案卷已于 2026-12-04 按 owner 决定删除
- 验证：`sh scripts/verify.sh`——每个模块与脚本的语法检查，加上全部测试；不需要会话或服务，CI 跑的就是它。它不再含字符串断言：原先 43 条断言各自的替代测试见 `scripts/MAPPING.md`
- 测试：`plugin/test/*.test.js`——纯函数、命令语法、配置校验、锁、插件装配、用假 ctx 的注册契约、仓库 lint、脚本库、安装脚本（`npm test --prefix plugin`）
- CI：`.github/workflows/verify.yml`（push/PR 运行 `scripts/verify.sh`，固定 Node 22，`timeout-minutes: 10`）。2026-12-04 仓库公开之前，账户账单问题使 job 从未启动（7 次全部失败）；公开后的第一次推送即通过（run 47171885260）
- 全流程验证：`./scripts/verify-all.sh`——先跑 `verify.sh`，再依次跑 7 个运行时场景。每个场景受 `TRUTH_TIMEOUT_S`（默认 300 秒）约束，并在退出时删除自己创建的会话。PLAN §10 记录旧版脚本的全矩阵于 2026-12-03 通过；脚本改为共享库版本之后尚未重跑
- 运行时场景（都需要当前会话与模型，共用 `scripts/lib.sh`，轮询间隔 `TRUTH_POLL_S` 默认 5 秒）：`verify-model.sh`（一句话问题到达裁决）、`verify-meta.sh`（关于引擎自身的问题用运行时证据回答）、`verify-science.sh`（先分类再取证）、`verify-scientific.sh`（假设、预测、对照、复现、同行评议）、`verify-smoke.sh`（`/case` 端到端建案）、`verify-reverify.sh`（`/case verify` 写入两位 reviewer 的评议；默认复审最近一份已裁决案件，可用 `TRUTH_REVERIFY_CASE` 指定）、`verify-external.sh`（web 来源与 accessedAt）；另有不在全矩阵里的 `verify-architecture.sh`

旧项目 `opencode-commands-test` 及旧全局 10 个 Markdown 命令已删除；本项目是唯一入口。

## 工程化保障

- 状态带 `schemaVersion: 1`，`migrate()` 归一化旧/残缺状态。
- `withLock()` 串行化写入；`acquireAdvisory()` 用原子独占文件创建实现跨实例 advisory lock，`renewLease()` 在长操作中续租；`writeCase()` 用临时文件 + `rename()` 原子写，失败只记 warning。
- `newId()` 同时在账本与磁盘上查重，避免撞号覆盖。
- `truth_verdict` 在工具层强制 `FOUND` 门槛：缺预测检验、独立复现或独立同行评议时自动降级为 `PROBABLE`，并记录 `downgradedFrom` / `missing`。
- `truth_peer_review` 只接受独立 reviewer 子代理（`context.agent`），主模型调用直接拒绝；人类 Accept / Override 只算 calibration。
- reviewer 身份只能调用 `truth_peer_review`；它调用任何其他 `truth_*` 写工具都会在工具层被拒绝。
- `/case` 的保留字（`ledger`、`rules`、`verify`、`act`）用错时只打印用法，不会误开案件；拼错的保留字（如 `verfy`）是普通文本，会开案。`open` 只有紧接另一个保留字时才是转义入口（`/case open verify …`），其余情况下是普通的任务词。空输入与裸案件号不会开案。
- `truth_calibrate` 要求已有 verdict；`truth_consent` 要求非空 action。
- 事件写入隔离在 `truth:events:*`，不污染 state；注册返回 disposable，cleanup 时释放。
- 外部行动由 `/case act` 生成一次性 consent token；`truth_consent` 必须提供匹配的 token 与完全一致的 action，否则拒绝。
- `truth_verdict` 同时把「无证据的 PROBABLE」降级为 `INSUFFICIENT`。
- streak 只在接受裁决且该案没有已批准的外部行动时 +1；Override 归零。

## 风格

专业内容，侦探表达。证据不足时明确说 `INSUFFICIENT EVIDENCE`，不编造事实。
