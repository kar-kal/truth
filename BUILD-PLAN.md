# v2 清室重建计划（clean-room rebuild）

> 状态：已由 owner 批准（2026-12-04 本会话：「删除旧代码及线上代码，卸载插件及相关文件。重新开始，不可以复制旧代码」）。
> 本文件是 v2 唯一的施工蓝图。v1 代码已从工作树删除（git 标签 `v1-archive` 保留历史）。参考资料只有规格：本文件 + `PLAN.md`（设计原则）+ `references/scoring.md`（政策）+ `references/playbooks.md`（剧本）。
> **清室规则**：不复制 v1 的任何源文件或测试文件；所有模块与测试按本计划重写。

## 目标

一个按「科学路径」闭环的真相引擎：证据可核、反证可消解、复现有检查、评议有独立性、裁决可派生、卡住有出口、案卷可复用。任务进来 → 账本长出结论；结论不是模型"想"出来的，是八条条件在同一个内容键 K 上同时成立。

## 删除、卸载与保留

- **卸载**：已安装副本 `~/.config/opencode/plugins/truth` 与 `opencode.json` 的注册项（用 v1 卸载器完成最后一遍）；
- **删除**：`plugin/` 全部代码与测试（`plugin/references/` 移至仓库根 `references/` 后删除 `plugin/`）、`scripts/` 旧脚本、`install.sh`、`uninstall.sh`、旧 CI 内容、旧 README；
- **保留**：`references/`（政策与剧本内容）、`.opencode/cases`（用户数据；不作迁移，v2 将无法解析的旧案卷标为 legacy 并跳过）、`PLAN.md`、`REFACTOR-PLAN.md`（历史）；storage 旧键惰性保留，v2 使用独立命名空间。

## 架构（与泳道图一致）

```
platform: tools(9) · command(/case) · agents(2)
registration/ : provenance · tools · commands · cases · presenter · agents · index
core/        : schema · chain · journal · projection · policy · ledger · grammar · config · constants · roles
adapters/    : casestore（锁·目录·锚定·孤儿回收） · render · rules
```

- **账本格式 v2**：头部一行（`{"v":2,...}`）+ 每条目一行（`{"e":<entry>,"h":<链哈希>}`）。逐行可验链，篡改定位到行；storage 只存 `{head,count}` 锚点。
- **唯一投影**：`project(entries)` 一次遍历产出一切读模型（当前假设/裁决、证据、未消解反证、挑战、豁免、预算、K、阶梯输入）；派生、K、预算、展示都只读它。
- **唯一措辞**：`presenter` 生成工具回复 / ledger 行 / `/case show`。
- **派生即门槛**：八条谓词 + 阶梯（INSUFFICIENT → CONTESTED → FOUND / PROBABLE），请求状态是上界。

## 必须包含的闭环（v2 验收点）

1. **predictionOutcome**：`truth_verdict` 增 `predictionOutcome: confirmed|refuted|revised`；FOUND 条件 2 = 预测 ∧ 检验设计 ∧ `predictionOutcome=confirmed`。
2. **复现绑定当前 K**：条件 3 只认 `reviewedKey=K` 的评审条目里的 confirmed 复现；复现字段做结构校验；平台不可核的部分如实标注（不伪造核验）。
3. **分类进 K**：重分类 ⇒ K 变 ⇒ 旧 support 失效。
4. **卡住出口**：`/case reanchor | waive <ids> | budget reset | overrule <review-id> [理由]`；`overrule` 是人工裁定具体一条评议（留理由、`origin=command`、不删历史），修 v1 的 partial-challenge 永久封顶陷阱。`/case rereview` 保留为「清预算+豁免+重锚」的组合快捷方式并如实列出做了什么。
5. **异步回合契约**：verify 与 /case 提示写明「启动 reviewer → 结束回合 → background-result 到达后比较 → 必要时改判」。
6. **跨案引用**：证据 `source` 可为 `case:<id>`（绑定该案当前 K 与派生状态，记入条目）；`/case ledger` 可按问题/主张检索。
7. **视图不落盘**：案卷只存事实（条目行）；`/case show <id>` 现场生成状态+缺失+链态+K。
8. **分层**：`scoring.md`「When a case is required」落实到 `/case` 提示（全案用于将据以行动或发布的主张；探索性判断不必开全案）。

## 阶段与验收

- **B0** 卸载 + 删除 + 封存（本文件 + `v1-archive` 标签）；✅ 完成即提交。
- **B1 core（纯）**：schema / chain / journal / projection / policy / ledger / grammar / config / constants / roles + 单元测试。✅
- **B2 adapters**：casestore（锁舞步、追加、锚定、legacy、孤儿回收）/ render / rules + 测试。✅
- **B3 registration**：provenance / tools / commands（overrule 等）/ cases / presenter / agents / index + 假 ctx 契约测试。✅
- **B4 安装与验证**：新 `install.sh` / `uninstall.sh`（stdin 安全）/ `scripts/config_edit.py` / `scripts/verify.sh` / CI + 安装测试。✅
- **B5 运行时验收**：self-test + 验收矩阵；已安装副本更新。✅
  - 2026-12-04，OpenCode v2.4.4：插件加载（9 工具 / 2 reviewer / `/case`）；`case-20261204-75bf1a` 真实 reviewer 达到 `FOUND`；真实 `truth-advocate` partial challenge → `CONTESTED`；`/case overrule` → `FOUND` 且保留 R2；主模型调用 `truth_peer_review` 被拒。
- **B6 文档**：README 重写；`scoring.md` 条件更新（predictionOutcome、overrule、分层）。✅

## 最终目的（验收标准）

- ✅ 测试全绿：36/36（unit + contract + adapters + architecture）。
- ✅ CI 绿：v2 run 47312266908；main run 47312443895（ubuntu-latest / Node 22）。
- ✅ 安装：文件方式、`curl | sh` 方式、卸载、重复安装幂等（`scripts/install-test.sh`）。
- ✅ 运行时验收 7/7：注册加载；FOUND 主路径；reviewer 身份/K/复现；CONTESTED→overrule；主模型越权拒绝；安装/卸载；35 测试 + smoke。
- ✅ 已安装副本已更新并与仓库逐文件一致（提交前复核）。
- ✅ README / scoring 如实描述 v2 与边界。

## v2.1 精炼（2026-12-04，Elegance）

计划见 `V2.1-PLAN.md`。判据：一条理论约束一个机械承担者；一个封闭集合一张表。

- ✅ **E1 理论谓词**：H 必须先于所有 E（账本顺序）；`truth_evidence` 必填 `tier`，事实/因果/预测/操作类需要 L1/L2；评议要求与裁决不同会话，模型可得时记录，不可得记 `null`。
- ✅ **E2 条件表**：`policy.js` 的八条条件收敛为一张 `RULES` 表；新增架构守卫测试（K/状态单承担者、命令词汇单一定义、依赖向内）。
- ✅ **E3 命令表与单向追加**：`core/commands.js` 是唯一命令词汇；grammar/constants/schema 派生；`casestore` 收敛为 `withCase` 一条追加路径，领域校验由 `registration/cases` 回调传入；删除 `projectionOf` / `isAbsolute` re-export / `str` export。
- ✅ **E4 安装瘦身**：只安装 `plugin/src`、`package.json`、`references/`、`scripts/config_edit.py`；不装测试和开发脚本（220K → 180K）。
- ✅ **E5 验收**：35/35 测试；`scripts/verify.sh` 全绿；v2.1 真实运行时 `case-20261204-b841c5` FOUND（L1 + H 先于 E + 独立会话 reviewer）；CI run 47320717331。

## v2.2 表面删除（2026-12-04）

计划见 `V2.2-PLAN.md`。没有新工具/命令/条件/行为。

- ✅ 删除 `commands.js` 的重复 `rules` 分支与六个 healing 命令的重复 try/catch。
- ✅ `cases.js` 收敛为 `command()` 包装；七个方法只保留参数与领域校验。
- ✅ `summaryOf` 从 `core/schema.js` 移到 `adapters/render.js`；core 只保留形状与 K。
- ✅ 删除 schema 未使用导出；架构守卫增加“展示不得回到 core”。
- ✅ 源码 2069 → 2055（-14）；测试 36/36；verify 全绿；CI run 47322601925。

## v2.3 意图与深度（2026-12-04）

计划见 `V2.3-PLAN.md`。一个调查入口，模型提议、用户确认。

- ✅ `DIRECTIVE` 只为 consequential claims 开案；探索性问题直接回答。
- ✅ 删除 `/case verify`；full review 在对话中确认后由模型启动；旧命令返回 retired 提示。
- ✅ open prompt 重写：复述意图 → quick/full → quick 默认停 PROBABLE → full 才 reviewer。
- ✅ 命令 `SUMMARY` 改为一句意图 + 成本提示；`USAGE` 修复 `rules` 尾随空格。
- ✅ scoring 顶部 quick/full 决策表、八条件表格；playbook 增加 0. Quick check 与选择规则。
- ✅ 安装包版本 2.3.0；测试 36/36；verify 全绿；CI run 47330724585。

## v2.4 证明痕迹（2026-12-04）

计划见 `V2.4-PLAN.md`。痕迹升级为 artifact + replay。

- ✅ `truth_evidence.artifact`：本地 file/script 写入时核对 `sha256`；URL/command 标 external。
- ✅ `truth_peer_review.replication.replay`：命令、退出码、输出哈希、matched、outputRef。
- ✅ 条件 3 只认 `check: replayed` + `matched: true` + 输出哈希与已记录 artifact 对上。
- ✅ 测试 39/39；verify 全绿；安装包 2.4.0；运行时 `case-20261204-80fa5f` FOUND（artifact + replay 哈希）；CI run 47334903662。

## 风险与边界（如实披露）

- 同族模型评议的相关性、非中介同意（consent 只记录意图）是已知边界，写入 README；
- 复现的「按调用内容匹配」若平台 API 不可达，退化为结构校验 + 披露，不伪造核验；
- v2.1 的 tier 收紧使旧 v2.0 案卷缺 tier 的证据不再计入 validEvidence；v2.0 验收快照保留为历史；
- `v1-archive` 标签保留旧历史；若要求清除 git 历史，是另一项会改写公开仓库的决定。
