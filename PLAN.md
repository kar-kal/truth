# 真相 · 完整计划

> 世界上所有任务都是找出真相。  
> 本项目不是一个 Git 工具箱，而是一套**通用真相引擎**。

## 0. 第一公理

1. **任务即案件**：任何输入都是一个待查案件。
2. **真相即证据支撑、经反证幸存的主张**：不追求绝对真理，追求可复核的操作性真相。
3. **无 consent 不行动**：找真相可自动；改变世界必须经人同意。
4. **一切可归档、可校准、可回滚**：案件、证据、置信度、误判都留痕。

专业性来自公理 2–4；趣味性来自公理 1 的侦探叙事。两者不是两层皮，而是同一件事的两面。

## 1. 架构总览

```text
任务输入
   ↓
收案 Case Intake        /case
   ↓
真相类型识别            factual/causal/normative/predictive/generative/operational
   ↓
证据适配                VCS / 文件 / Web / MCP / 用户附件 / 工具
   ↓
调查剧本                evidence → inference → counterexample
   ↓
裁决 Verdict            claim + confidence + falsificationTest
   ↓
人类校准                Accept / Override
   ↓
归档 Case Ledger        案件档案 + storage
   ↓
必要时 consent 行动      question → Yes/Edit/Cancel → tool action
```

## 2. 核心契约

### Case

```json
{
  "id": "case-YYYYMMDD-NNN",
  "question": "用户原始任务",
  "truthType": "factual|causal|normative|predictive|generative|operational",
  "constraints": [],
  "evidenceNeeded": [],
  "status": "open|investigating|verdict|verified|archived"
}
```

### Evidence

```json
{
  "source": "vcs|file|web|mcp|user|tool",
  "ref": "file:line | commit | URL | doc section",
  "claim": "这条证据说明了什么",
  "strength": "strong|weak"
}
```

无 `ref` 的只能算线索，不得进入裁决。

### Verdict

```json
{
  "id": "case-id",
  "truthType": "unknown|factual|causal|normative|predictive|generative|operational",
  "classification": "分类理由",
  "scientific": {
    "hypothesis": "可证伪假设",
    "prediction": "IF-THEN 预测",
    "testDesign": "只读检验设计",
    "controls": "变量与控制",
    "uncertainty": "不确定性",
    "alternatives": "替代假设"
  },
  "evidence": [{ "source": "...", "ref": "...", "claim": "...", "accessedAt": "..." }],
  "counterexamples": ["..."],
  "replications": [{ "method": "...", "result": "...", "independent": true }],
  "peerReviews": [{ "reviewer": "...", "verdict": "support|challenge|neutral", "note": "..." }],
  "verdict": {
    "claim": "真相陈述",
    "confidence": 0.86,
    "status": "FOUND|PROBABLE|INSUFFICIENT|CONTESTED",
    "falsificationTest": "如何证伪这个结论"
  },
  "calibration": null
}
```

没有反证环节的裁决不成立。`FOUND` 还要求预测检验、独立复现与独立子代理同行评议；同行评议只能由 `truth-skeptic` / `truth-advocate` 写入，主模型与人类都不能冒充。人类只做 Accept / Override 校准，不计入 peer review。否则只能是 `PROBABLE` 或 `INSUFFICIENT`。工具层会强制降级，包括把无证据的 `PROBABLE` 降为 `INSUFFICIENT`。不确定时先修正假设再重测。

## 3. 真相类型

| 类型 | 真相是什么 | 例子 |
| --- | --- | --- |
| factual | 发生了什么 | bug 根因、提交历史 |
| causal | 为什么发生 | 某行代码为何存在 |
| normative | 应该怎么做 | 是否提交、选哪个方案 |
| predictive | 可能会怎样 | 变更风险 |
| generative | 什么最符合约束 | 写作、设计、命名 |
| operational | 当前状态是什么 | status、diff、CI |

不同任务不是不同工具，而是不同真相类型。案件 opens as `unknown`；模型必须用 `truth_classify` 从任务与证据中分类并记录理由，不得硬编码。

## 4. 用户入口

```text
/case <任务描述>          自动收案、选剧本、调查、裁决
/case verify <caseID>     反证重查
/case act <caseID> <行动>  生成一次性 consent token，经 question 同意后用该 token 执行并记录 truth_consent
/case ledger              案件、真相、置信度、校准、徽章
/case rules               加载侦探规则书
```

旧 10 个命令不再作为用户主入口；它们降级为内部调查剧本。

## 5. 分层

| 层 | 实现 |
| --- | --- |
| 收案/编排 | plugin `command.transform` |
| 风格与认识论 | `session.hook("context")` |
| 证据与裁决工具 | `tool.transform` |
| 调查角色 | `agent.transform`，hidden skeptic/advocate |
| 证据源 | `vcs`、file tools、web、MCP、用户附件 |
| 案件记忆 | plugin storage + `.opencode/cases/` |
| 行动边界 | `question` 工具 + consent |
| 规则书 | plugin references：`scoring.md` / `playbooks.md` |

不实现 TUI、toast、音效、面板。反馈在会话文本与档案里。

## 6. 调查剧本

1. 提交前体检：能不能提交
2. 冲突调解：正确合并方案
3. PR 叙事：改动讲了什么
4. 需求立案：要解决什么
5. Bug 搜查：根因在哪
6. 行迹取证：谁改的、为什么
7. 档案考古：文件的一生
8. 状态口供：现在怎样
9. 模式宾果：反复反模式
10. 版本编年史：版本发生了什么

`/case` 按 truthType 与证据源自动选一个或多个剧本。横切规则：**外部核验**（仓库外真相必须主动找权威源并记录 URL/accessedAt）与**元调查**（关于引擎自身的真相必须查 API/日志/实际 tool calls，文档只是声明）优先于所有剧本。

## 7. 成长机制

| 机制 | 触发条件 |
| --- | --- |
| streak +1 | verdict 被 Accept，且本案无已批准的外部行动 |
| calibration | Override 按 truthType 与严重度记录偏差 |
| badge first-truth | 首次给出完整 evidenceIDs 的 verdict |
| badge falsifier | 首次反证成功推翻自己的结论 |
| badge archaeologist | 完成一次档案考古并归档 |
| badge consented-action | 首次经 consent 执行外部动作 |
| unlock | 由 storage 状态决定，在 `/case` 执行时校验 |

## 8. 游戏规则书

```text
plugin/references/scoring.md
plugin/references/playbooks.md
```

定义：什么算证据、怎么打分、怎么反证、怎么表达。

## 9. 实施阶段

### 阶段 0：计划
- 本文件。

### 阶段 1：插件地基
- `plugin/`（项目内，全局配置指向此目录）
- `Plugin.define` 注册：
  - context hook
  - storage state
  - `truth_classify` / `truth_hypothesis` / `truth_evidence` / `truth_falsify` / `truth_replicate` / `truth_peer_review` / `truth_consent` / `truth_verdict` / `truth_calibrate` 工具
  - `/case` / `/case ledger` 命令
  - hidden skeptic/advocate agent
  - event subscription
- 全局配置追加插件条目，保留现有 plugins/mcp。

### 阶段 2：三类任务 spike
- factual：`/case 查一下登录 500 的根因`
- normative：`/case 现在能提交吗`
- generative：`/case 给这个项目写一句准确的定位`

三者都产出 Case、Verdict、confidence、falsificationTest。

### 阶段 3：完整案件系统
- 10 个剧本接入 `/case`
- 案件档案写入 `.opencode/cases/`
- `/case ledger` 输出完整状态
- calibration / streak / badge / unlock

### 阶段 4：验证与交付
- `scripts/verify.sh`（每个模块与脚本的语法检查 + 全部测试，不需要会话）与 `scripts/verify-all.sh`（运行时场景矩阵；场景共用 `scripts/lib.sh`，受 `TRUTH_TIMEOUT_S` 约束并清理自己创建的会话）
- `plugin/test/*.test.js`：单元、契约、装配、锁、lint 与脚本测试（`npm test --prefix plugin`）
- `.github/workflows/verify.yml` CI（push/PR 跑 `scripts/verify.sh`，固定 Node 22，`timeout-minutes: 10`）
- README 更新
- 回滚验证

## 10. 验证

- 全局配置 JSON 合法，插件条目存在
- 插件加载无报错
- context hook 生效
- `/case` 在 `/` 菜单可见
- 三类任务 spike 均生成案件结构
- 工具写入 storage
- case 文件生成并可复读
- Accept/Override 更新校准
- consent 路径仍要求人工确认
- 移除插件后核心能力可恢复
- 单元与行为测试本地通过；2026-12-04 仓库公开之前，CI 因账户账单问题从未启动（7 次全部失败）；公开后第一次推送即通过（run 47171885260）
- 原 `verify.sh` 的 43 条字符串断言已于 2026-12-04 经 owner 批准由行为测试取代，逐条对应关系见 `scripts/MAPPING.md`；原有 11 项单元测试保持不变
- 所有验证脚本从脚本位置推导仓库根目录；运行时场景受 `TRUTH_TIMEOUT_S` 约束并清理自己创建的会话
- 2026-12-03 旧版脚本的全矩阵曾通过；最终改动后只完成静态/单测与最小 `/case` smoke（`case-20261204-mplag`），未重跑全矩阵；共享库版本的运行时场景尚未重跑；未裁决 smoke 案件移入 `.opencode/cases/archive/`（可逆）
- 2026-12-04：按 owner 决定，52 份 2026-12-03 的验证用案卷与 `scripts/tui-smoke.py` 已从仓库删除（git 历史保留），残留的 `plugin/node_modules` 已从磁盘删除；`main` 已快进，包含配置整理与行为测试的提交，并已推送；仓库已公开（owner 决定，用于让 CI 运行）；本机归档的 14 份未裁决 smoke 案卷已删除

## 11. 回滚

- 从全局配置移除 `plugin` 条目
- 删除本仓库 `plugin/`（保留备份即可恢复）
- 删除 `.opencode/cases/`
- 删除 storage 中 `truth:${projectID}` 键

旧项目 `opencode-commands-test` 及旧全局 10 个 Markdown 命令已删除，不受影响。

## 12. 风格

专业内容，侦探表达：

- “证据”不说“感觉”
- “裁决”不说“我觉得”
- “置信度”不说“肯定”
- “反证”不说“自我感觉良好”
- “证据不足”是有效结论，不是失败

这就是真相之旅。
