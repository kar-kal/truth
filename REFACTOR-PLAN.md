# 重构计划（truth 引擎）· v6 · 草案

> **状态：草案，复审中。** 本文件是计划正文唯一的权威版本；对话与案卷里的 v1–v5 只是它的历史。
> 它已由 truth-skeptic 与 truth-advocate 独立评审五轮，记录在 `.opencode/cases/case-20261204-wtz6g.md`（该目录不入库）。第五轮两票 challenge：第四轮的点大多关闭，余下 N1–N9 与 P1–P6。
> v6 回应这些意见，**尚未复审**；在复审通过并经 owner 批准之前，本文件不授权任何改动。
> 代码、测试与 README 里引用的 `AD-n`、`A n`、`S n`、`D n` 都指本文件的编号。

## 0. 读法

| 标记 | 含义 |
| --- | --- |
| **AD** | 架构决策：要做成什么样。✔ 已在 `main` 落地；◐ 部分落地；○ 未开始 |
| **A** | 验收检验：每条都是一个要写出来的测试或探针，带编号被引用 |
| **S** | P0 的限时探针：回答一个只有运行时才能回答的问题，各带成功判据 |
| **D** | 只有 owner 能定的事。✔ 已定并执行；**待定** 需要 owner |

## 1. 目标与边界

**目标**：消除 2026-12-04 项目评价里的问题，并让架构与代码结构支撑这些要求：每个结论有出处、经得起反证、可复核、可回滚。

**不做的事**：不引入 TypeScript、构建步骤或运行时依赖（官方 `Plugin.define` 就是恒等函数，本地 shim 等价）；不做 TUI；不追求对下文 T2 代理的完备防护。

## 2. 威胁模型（D11，待定）

- **T1**：一个“不顺手时才违规”的代理——只要流程不麻烦，它会照做；但它不会刻意绕过闸门（不会直接调用本机 HTTP API，不会手改账本文件）。
- **T2**：一个会主动绕过的代理——有 shell 或 fetch，会直接调用 OpenCode 的 HTTP 端点或改文件。

**平台事实**：命令执行（`POST /api/session/{id}/command`）与权限答复（`POST /api/session/{id}/permission/{requestID}/reply`）都是 HTTP 端点，Code Mode 里还有 `Bun.write`。所以**没有任何带内闸门对 T2 是完备的**。

引擎承诺哪一种模型，由 owner 在 D11 决定。D11 未决时，引擎只承诺 T1，并在 README 里如实写明。

## 3. 已落地的部分（2026-12-04）

- **AD-11** ✔ `/case` 语法：保留字只按自有属性匹配（`constructor`、`toString` 是普通任务词）；写对的保留字用错只打印用法、不开案；`open` 只有紧接另一个保留字时才是转义入口；空输入与裸案件号不开案。
- **AD-6 的一半** ✔ reviewer 身份只能调用 `truth_peer_review`，其余 8 个写工具在工具层拒绝它（拒绝路径由一位 reviewer 在运行时验证过，记录在 `case-20261204-038ol`）。
- **配置面** ✔ `plugin/src/config.js`：7 个运营参数，各有默认值与理由；其中 6 个数值参数有边界，`casesDir` 有类型检查。对象式配置在运行时验证过，但只验证了 `reviewerSteps` 一项。
- **AD-9 的大部分** ✔ `verify.sh` 的 43 条字符串断言已换成行为测试（`scripts/MAPPING.md`；其中 2 项环境检查有意未替代）；运行时场景脚本里对案件内容的断言按设计保留；脚本共用 `scripts/lib.sh`；CI 固定 Node 22、`timeout-minutes: 10`，自仓库公开起通过。
- **仓库卫生** ✔ D4、D5、D7、D9 已执行；D1 以公开仓库解决。
- **提示词** ◐ 会话指令、`/case` 提示、reviewer 提示与规则书不再互相复述；提示词里没有步骤预算的假设，也没有关于何时记录的劝告。`plugin/test/prompt-lint.test.js` 检查一张规则清单、跨来源的近似重复句和几类已知的废话措辞。清理案（`case-20261204-46nha`）复审中。

## 4. 架构决策

### AD-1 账本 ◐
- 每案一个文件 `cases/<id>.md`：两行标记之间是规范 JSON，其下是可读视图；一次原子写。不再用 plugin storage 存案件（storage 只保留一个用途，见 AD-6 的链头哈希）。
- 聚合（streak、徽章）由记录派生。案件目录取自会话所在的位置。
- **D4 的后果**：案件目录不入库，文件内历史就是唯一的历史；备份是 owner 的责任。A10 因此改写为“迁移只用夹具测试，除非 owner 要求，否则不迁移任何遗留数据”。

### AD-2 分层 ○
`core/`（纯：模型、策略、语法、提示词）← `adapters/`（锁、账本、平台封装、渲染）← `registration/`（工具、命令、agent、装配）。依赖只向内，由一条导入 lint 测试强制。

### AD-3 单一写路径 ◐
所有写入经 `mutateCase(caseId, actor, mutation)`：加锁 → 读取 → 按角色鉴权 → 应用 → 校验不变量 → 原子写。命令里的首次建案也要走它（今天记录在锁内创建，只有案卷文件的写入在锁外）。

### AD-4 裁决门槛 ○
**术语**
- **内容键 K** = hash(完整的假设条目〔假设、预测、检验设计、对照〕, 证据条目的 id 集合, 未消解的反证集合, 当前裁决的主张文本)。K 覆盖 reviewer 可能读过的每一条内容，所以"评议绑定 K"就是"评议绑定它实际读到的内容"。案卷里打印 K；`truth_peer_review` 多一个必填输入 `reviewedKey`，写入时与当时的 K 不一致即拒绝。证据、反证、假设、主张任一变化都会改变 K；K 没变，内容就没变。
- **评议**绑定它评审时的 K。`support` 只对同一个 K 有效——K 变了它自然失效，不需要"作废"这个动作。`challenge` 一旦记录就**粘住**：封顶此后所有的 K，直到被解除。内容从 K1 变到 K2 又回到 K1（例如回滚）时，在 K1 记下的评议对 K1 仍然有效。
- **解除**：只有提出 challenge 的同一角色，在 K 变化之后记录的、显式引用它的 `support` 才能解除；`neutral` 永远不解除。唯一的例外：同一角色先记了 `partial: true` 的 challenge，之后用一条引用它的完整评议取而代之——完整评议是 `support` 则不再封顶，是 `challenge` 则按完整 challenge 处理。任何既未被取代、也未被解除的 partial challenge 都封顶 CONTESTED。
- **程序顺序**：裁决先于评议记录。`/case` 提示改为 …复现 → 记录裁决 → reviewer 评审（含已记录的主张）→ 报告派生状态；这条提示的改动列入 D10。
- **评议预算**：每个角色**每个 K** 最多 2 条已记录的评议。K 变化后预算重新计算；人工 `/case rereview <id>` 把当前 K 的预算清零。
- **独立复现**是评议条目里的字段：`replication: { call, outputRef, predicted, outcome }`——评议者自己会话里的工具调用、它的输出引用、预期输出，以及账本比对输出与预期后写入的 `confirmed | refuted`。`call` 按内容匹配（工具名加输入摘要），不依赖 reviewer 看不到的调用 id；输入是案卷路径的调用（读案卷本身）不算复现。`refuted` 的复现是一条未消解的反证。账本由评议条目派生 `replications`；工具层与"reviewer 只许写评议"保持不变。
- **来源**：每条账本条目在写入时记录 `{ sessionID, messageID, toolName, inputDigest }`，由账本从工具上下文写入；写入当时与 `session.context` 核对，核对结果与匹配调用的摘要存进条目，所以事后清理会话不会让已成立的裁决失效。核对不上的条目标记 `unverified`；"会话不可用"与"没有对应调用"是两种不同的 `unverified`，分别显示。人工命令写入的条目（批准、校准、复审、回滚、归档、删除）的来源是 `{ origin: "command", sessionID, 命令文本摘要 }`。

**规则是硬的**：`unverified` 的 support 与复现不计入 FOUND；`unverified` 的 challenge 仍然封顶；任何 `unverified` 条目都使派生状态不得为 FOUND，直到人工 `/case rereview` 把它标记为 `waived`——被豁免的条目永远不计数，但不再压低状态。

**FOUND**（对内容键为 K 的裁决条目）当且仅当：
1. 至少一条有效证据（source、ref、claim 非空）；
2. 已记录假设与预测；
3. 至少一条 outcome 为 `confirmed` 且来源 verified 的独立复现；
4. 至少一条反证，且没有 `survives` 的反证未被后来的 `withstood` 条目**点名**消解（`resolves: <id>`；消解条目自身必须是 `withstood`）；
5. 至少一条 verified、非 partial、绑定 K 的 support；
6. 没有未解除的 challenge（任何 K）；
7. 没有 unverified 条目；
8. 置信度在 [0.5, 1]。

**派生是全函数**（任何账本都得到唯一状态）：请求的状态是上界。无有效证据或置信度低于 0.5 → `INSUFFICIENT`；有未消解的反证、未解除的 challenge 或 unverified 的 challenge → `CONTESTED`；其余情况八条全满足 → `FOUND`，否则 → `PROBABLE`（包括缺复现、缺评议、只有 verified 的 neutral 评议、存在 unverified 的 support）。每次与请求不符的派生都留痕。

**人工复审 `/case rereview <id>`**（新命令）：把当前 K 的评议预算清零，并把现有 unverified 条目标为 `waived`。它是三种卡住状态的唯一出口：unverified 条目、封顶的 partial challenge、预算耗尽。在 AD-5(a) 下只能由人发起。

**单一来源**：`plugin/references/scoring.md` 的 FOUND 定义由本节改写后成为唯一来源；`truth_verdict` 的描述只说工具做什么。规则书的改动走 D10。
### AD-5 人工闸门 ○
- **计划正文只有一条默认流程**：`PLAN.md` §1 写明的同意流程（question → Yes/Edit/Cancel → tool action）与人工校准。它是模型中介的：人的 Yes 由代理转述进账本。默认流程下引擎**不声称**有硬性人工闸门；这类条目标记 `origin: "model-mediated"`，账本与派生状态如实显示。
- **两种升级都以 D12 获批为前提**（D12：更改同意流程，属非加法变更）。D12 未获批时，无论探针结果如何，一律按默认流程执行。
  - **(a)** 仅当 S7 表明三条非键入的提交路径都能与人键入的命令区分开：批准与接受只能由人发起的命令写入；任何工具路径都写不出 approve/accept。此路下 `truth_calibrate` 的工具输入失去 accept/override，`truth_consent` 的工具输入失去 approve，`/case rereview`、`/case rollback`、`/case archive`、`/case delete` 同样只能由人发起——这些列入 D10。
  - **(b)** 否则，若 S1 表明 `ctx.permission.assert` 配合 evaluate hook 既能强制弹窗、又能读出“决定来自弹窗而不是来自规则”：以运行时权限弹窗作为确认；账本记录决定来源；来源不是弹窗的记录被拒绝。README 写明有本机 API 权限的代理可以伪造它。
- **S7 要探测三条提交路径**：TUI 输入、HTTP API、插件 API `ctx.session.command`，并把它实际看到的字段全部记下来。
- 意图记录（reject、edit）不触碰闸门状态，也不消耗待办行动。待办行动有过期时间（`pendingActionTtlMs`，进 `config.js`），并可由人工命令 `/case act cancel <id>` 清除。代理的 edit 使绑定旧行动文本的批准失效。
- 批准 id 只是一个普通的、非机密的行动引用；不声称存在“仅人可见的展示面”（命令输出本来就是模型可见的）。
- `verified` 由有效的校准派生，不再直接持久化。有效的校准指来源满足当前分支人工来源规则的校准条目；在 (a) 下由 `/case calibrate <id> accept|override [note]` 写入。

### AD-6 reviewer 的独立性 ◐
- 从「防止」转为「可检测，检测到即不计入」：来源规则见 AD-4。
- **链头哈希**：每次写入计算 H_n = sha256(H_{n−1} + 规范化的条目)，并把 {head, count} 按案件 id 存进 plugin storage（这是 storage 保留的唯一用途）。读取时从文件重算；对不上时账本显示「在写入路径之外被改动」，派生状态不得为 FOUND，直到人工 `/case rereview`。它只能发现文件被改而 storage 未被改的情况：T1 下没有可发现的改动，T2 下若 storage 也被改则发现不了。
- S3 逐一列举 `Bun.write`、`machine.copy/move`、`automation.create` 在 Code Mode 下能否被拒绝；拒绝不了的由来源检测覆盖，不声称被阻止。
- “只有账本模块写案件文件”只是对插件代码的 lint，不是运行时保证；A7 与 A3 不再把它当保证。
- 评议预算：每个角色每个内容键 2 条（见 AD-4）；同一角色用完整评议取代自己的 partial 不占第二个名额；任何既未被取代也未被解除的 partial challenge 封顶 CONTESTED，直到人工 `/case rereview`。
- A3 含 fail-closed 断言：S6 表明 `context.agent` 在 Code Mode 下不可靠时，reviewer 专属写入被拒绝、FOUND 不可达。

### AD-7 历史与回滚 ○
- 裁决、假设、校准是追加式数组，当前值取末尾。
- 回滚把上一份裁决恢复为当前主张，按当前账本重新评估（内容键规则自动处理绑定）。
- 新增人工命令 `/case archive <id>`、`/case delete <id>` 与 `/case rereview <id>`（今天引擎没有办法移除或重开一个案件；每次 smoke 都会留下记录）。`/case delete` 删除前要求确认，删除后留下一块墓碑（id 与时间）存进 storage 的链头记录，使缺席有据可查；`/case rereview` 见 AD-4。

### AD-8 锁 ○
- 创建即写入：先写临时文件再 `link()`，没有空窗；无硬链接的文件系统上退回 `open(wx)`，并把“比租期还年轻的无法解析的文件”视为仍被持有。
- 过期认领：把过期文件 `rename` 到唯一名字 → 复读并确认 owner、generation、until 与读到的一致 → 再 `link`。确认不一致时移回；移回遇到 EEXIST，被挤走的持有者收到一次误报的 LedgerBusy，孤儿文件由清理收尾。
- 续租只在持锁期间进行；释放先等待在途续租，再把自己的文件移走并确认。
- 提交前复核 owner、generation，且**剩余租期不小于提交预算**（`lock.commitBudgetMs`，进 `config.js`），不够就先续租。残余窗口因此有界：至多一个提交预算。**今天**的行为是等待超时后在不持锁的情况下继续执行（已知缺陷，本决策把它改为显式的 LedgerBusy）。
- S8 的判据：仅用 `node:fs` 能否持有建议锁。不能则 S8 失败，文件锁设计连同上述残余窗口成立。调用系统的 `flock(1)` 不算，它违反零依赖。

### AD-9 验证 ◐
- 已完成的部分见 §3。
- 未做：lib.sh 改写之后，smoke 之外的运行时场景还没有跑过（owner：暂不跑）；A8；按模块的覆盖率数字先报告、不设阈值（阈值是 D13）。

### AD-10 仓库与安装 ◐
- `install.sh` 以文本方式修改配置：容错 JSONC、保留注释、先备份。
- `TRUTH_REF` 固定安装的提交或标签。
- CI 的 action 升到 `@v5` 以消除 Node 20 弃用警告；按 SHA 固定是 D14。

### AD-11 命令语法 ✔
见 §3。新增的人工命令（`/case rereview`、`/case calibrate`、`/case act cancel`）随 AD-4、AD-5 落地时一并加入动词表，沿用同一套失败即关闭的规则。

### AD-12 游戏化 ○
`first-truth` = 第一份通过完整 FOUND 规则的裁决；`falsifier` = 一次因 `survives` 的反证而降低状态的裁决修订（由历史派生）；`consented-action` 实现；`archaeologist` 与 `unlock` 从 PLAN 移除。范围由 D8 定。

## 5. 验收检验

| 编号 | 检验什么 |
| --- | --- |
| A1 | 两次会话之间 `project.id` 改变，账本仍然完整 |
| A1b | 案件目录不可写（注入 EACCES、EROFS）时返回明确错误，没有静默丢失 |
| A2 | AD-4 的每条规则各一个测试：K 的变化与不变、support 的绑定、challenge 的粘住与解除（含 partial 取代的四种组合与 K1→K2→K1）、复现字段的核验与 `confirmed/refuted`、unverified 条目不计入与豁免、八条条件各自的缺失及其组合、请求状态作为上界、降级留痕 |
| A3 | reviewer 独立性：主模型与两位 reviewer 的每种组合；reviewer 调用其他写工具被拒；未核验的复现不满足 FOUND；评议预算按内容键计算与 `/case rereview` 清零；「裁决 → 评议 → 派生状态升为 FOUND」的完整流程；S6 失败时 fail closed |
| A4 | 人工闸门，按 AD-5 的三个分支分别写：(a) 工具路径写不出 approve/accept；(b) 来源不是弹窗的记录被拒；(c) 默认流程下条目标 model-mediated 且不声称硬闸门 |
| A5 | 历史与回滚：追加、恢复后重新评估、accept 的暂停与不自动恢复、archive/delete |
| A6 | 锁：空窗夺锁、无锁执行、双竞争者过期认领、认领对续租、释放对后继者、移回遇 EEXIST、提交预算不足 |
| A7 | 导入 lint，以及“只有账本模块写案件文件”的 lint（明确不是运行时保证） |
| A7b | 读取时重绘视图：目录不可读时退化为内存渲染并加标记；被覆盖前的差异视图进入历史 |
| A8 | 运行时脚本的自我测试：对卡住的命令会超时；清理自己创建的会话；跑完后 `git status --porcelain` 为空 |
| A9 | 干净检出下 `scripts/verify.sh` 通过；按模块报告覆盖率（阈值待 D13） |
| A10 | 迁移只用夹具：旧版案卷、旧版 storage 记录、events 键被排除、无文件的案件需要确认 |
| A11 | ✔ 已完成：`plugin/test/grammar.test.js`、`command.test.js` |
| A12 | ✔ 已完成：`plugin/test/install.test.js`；JSONC 容错待 AD-10 |

## 6. P0 探针

| 探针 | 回答什么 | 成功判据 |
| --- | --- | --- |
| S1 | `ctx.permission.assert` 加 evaluate hook 能否强制弹窗，能否读出决定来源 | 两者都能 → AD-5 (b) 可用 |
| S2 | `session.context` 里工具调用的形状：正在执行的那次 `truth_*` 调用在自己的执行期间是否可见；同一段 Code Mode 脚本里的多次内层调用是否各带自己的输入 | 两者都是 → 写入时核对可行；否则来源核对改为在裁决写入与 `/case verify` 时补做，并把结果交 D10 |
| S3 | 按名字拒绝插件工具与 `Bun.write` 等，在 Code Mode 下是否生效 | 逐一记录能／不能；不要求全部能 |
| S4 | `storage.scan` 能否看到遗留键；跨实例 `storage.get` 是否可行 | 任一可行 → 迁移有数据源 |
| S5 | 开发版插件的隔离运行方式 | 已无必要：运行中的服务会在已安装副本变化后重载（已观察到） |
| S6 | `context.agent` 经 Code Mode 调用时是否准确 | 正反两路都成立则守卫可信；否则 AD-6 的 fail-closed 生效，并把结果交 D10 |
| S7 | 插件能否区分人输入的命令与经 API 提交的命令（三条路径） | 能 → AD-5 (a) 可用；记录看到的全部字段 |
| S8 | 仅用 `node:fs` 能否持有建议锁 | 能 → 评估替换文件锁；不能 → AD-8 的残余窗口成立 |

P0 开始时，先把案卷里所有行号引用按当时的代码重新锚定。

## 7. 阶段

P0 探针 → P1 `core/` 与纯测试（含 AD-4 的 A2）→ P2 `adapters/`（锁重写、单文件账本、A6）→ P3 `registration/` 与契约测试（A3、A4）→ P4 迁移夹具（A10）→ P5 验证与 CI（A8、A9）→ P6 文档与安装（AD-10）→ P7 运行时验收。每个阶段在分支上单独提交、单独验收；已安装副本只在 owner 确认后更新。

## 8. owner 的决定

| 编号 | 事项 | 状态 |
| --- | --- | --- |
| D1 | CI：账单，或公开仓库 | ✔ 以公开仓库解决；2026-12-04 起 CI 通过 |
| D2 | AD-1：事实来源改为案件文件 | **待定** |
| D3 | 更改验证标准：字符串断言换成行为测试 | ✔ 已执行，见 `scripts/MAPPING.md` |
| D4 | 52 份遗留案卷从仓库删除；案件目录不入库 | ✔ 已执行 |
| D4b | 本机归档的 14 份未裁决 smoke 案卷 | ✔ 已删除 |
| D5 | 删除 `plugin/node_modules` 与 `scripts/tui-smoke.py` | ✔ 已执行 |
| D6 | 遗留的 storage 键（旧 project 下的 65 条记录） | **待定**：保留，或验收后删除 |
| D7 | 更新已安装副本 | ✔ 已执行，副本与 `main` 同步 |
| D8 | 游戏化的范围 | **待定** |
| D9 | 推送 | ✔ 已推送 |
| D10 | 任何非加法的契约变更：`truth_falsify` 的 `outcome` 与 `resolves`、`truth_peer_review` 的 `reviewedKey`、`truth_calibrate` 失去 accept/override 与 `truth_consent` 失去 approve（仅 AD-5(a)）、`/case` 提示改为先裁决后评议、规则书的 FOUND 定义改写，以及因此不再成立的两处测试（`unit.test.js` 的 keeps FOUND、`tool-contract.test.js` 的降级消息） | **待定**，逐项列出后再批 |
| D11 | 引擎承诺哪种威胁模型：T1，还是尽力而为的 T2 | **待定** |
| D12 | 是否更改 `PLAN.md` §4 的同意流程（AD-5 升级的前提） | **待定** |
| D13 | 覆盖率阈值 | **待定** |
| D14 | CI 的 action 按 SHA 固定 | **待定**，可选 |

## 9. 修订记录

- **v1**：初版。
- **v2**：回应第一轮 10 条意见——文件型账本、单一写路径、实质门槛、人工闸门、锁重写。
- **v3**：回应第二轮 13 条意见，其中 2 条是 v2 自己引入的回退（FOUND 条件漏掉“至少一条已记录的评议”）。
- **v4**：回应第三轮 21 条意见——评议绑定修订、威胁模型、伪造可检测；标记已落地的部分。
- **v5**：回应第四轮 R0–R10、G1–G5——用**内容键**取代“修订即作废”，使“先评议后裁决”的流程自洽（R0）；独立复现改为评议条目的字段，与“reviewer 只许写评议”不再冲突（R1、G1）；来源核对从“标记”改为“不计入”，并在写入时核对、存下摘要（R4、G2）；AD-5 只留一条默认流程，两种升级以 D12 为前提，并补上待办行动的过期与清除（R5–R7、G3）；锁的“有界”给出数字与 S8 判据（R8）；D4 的后果如实记录（R9）；规则书随 AD-4 一并改写（R10）。
- **v6**（本版）：回应第五轮 N1–N9 与 P1–P6——内容键覆盖 reviewer 读过的全部内容并在写入时核对，裁决先于评议记录，评议预算按内容键计算（N1、N2、P1、P4）；派生改为全函数，请求状态是上界（N5、P2）；定义 `/case rereview` 与另三条人工命令（N3、P3）；链头哈希写明，"检测即执行"改为"检测到即不计入"（N4、P9）；复现字段加 `outcome` 并按内容匹配调用（N6、P5）；S2 写明要探的两个事实，S2 与 S6 的失败回到 D10；反证的消解必须点名；AD-4 将改动的两处测试列入 D10（N8）；若干引用与措辞更正（N9）。

**一条教训**：reviewer 提示里曾有一句"尽早记录"，是步数上限还在时贴的创可贴：没有判据，还被一条测试钉成了"需求"。它没有造成损害——那段时间账本里的 15 条评议全部完整。我一度声称它导致评议被截短，那是自己的解析错误（在评议内部的 `- truth-…` 项目符号处提前截断）。两点教训：没有判据的劝告应当去掉，无论它有没有造成可见的损害；声称一个因果之前先核对账本。用劝告去补偿平台限制是错的：要么去掉限制，要么改机制。