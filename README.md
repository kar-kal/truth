# 真相

一套通用真相引擎：把任何任务当作案件，通过证据、反证与裁决寻找有出处的结论。

## 核心

- 任务即案件
- 真相 = 证据支撑且经反证幸存的主张
- 无 consent 不行动
- 一切可归档、可校准、可回滚

完整设计见 `PLAN.md`。

## 安装

仅需 GitHub，无需 npm：

私有仓库需先登录 GitHub（`gh auth login`）：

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

## 位置

- 计划：`PLAN.md`
- 插件：`plugin/`（项目内；全局 `opencode.json` 指向此目录，独立 `node_modules`，`@opencode/plugin` 锁定 2.4.1）
- 插件模块：`plugin/src/{index,constants,state,render,rules,agents,tools,commands}.js`
- 规则书：`plugin/references/`（外部核验与元调查也在其中）
- 案件档案：`.opencode/cases/`（51 份已裁决案件；13 份未裁决的 smoke-test 案件归档在 `.opencode/cases/archive/`，可 `mv` 还原）
- 全矩阵验证：`./scripts/verify-all.sh`（静态、注册、案件创建、当前会话模型的 6 项全流程验证；2026-12-03 结果 `ALL VERIFICATIONS OK`）
- 单元测试：`plugin/test/unit.test.js`（`npm test --prefix plugin`）
- CI：`.github/workflows/verify.yml`（push/PR 运行单测与静态检查）
- 验证：`./scripts/verify.sh`（静态/注册/案件创建；无会话或服务时自动跳过运行时检查）
- 当前会话模型全流程验证：`./scripts/verify-model.sh`（读取当前会话模型，不在全局设置默认模型，不传 `--model`）
- 元调查验证：`./scripts/verify-meta.sh`（用运行时证据验证引擎自身事实）
- 科学分类验证：`./scripts/verify-science.sh`（案件先 unknown，再由证据分类）
- 完整科学方法验证：`./scripts/verify-scientific.sh`（假设、预测、对照、复现、同行评议；按时间标记只检查本次新案件）
- 双评审复审验证：`./scripts/verify-reverify.sh`（`/case verify` 写入两个独立 reviewer）
- 外部核验验证：`./scripts/verify-external.sh`（web 来源 + accessedAt）

旧项目 `opencode-commands-test` 及旧全局 10 个 Markdown 命令已删除；本项目是唯一入口。

## 工程化保障

- 状态带 `schemaVersion: 1`，`migrate()` 归一化旧/残缺状态。
- `withLock()` 串行化写入；`acquireAdvisory()` 用原子独占文件创建实现跨实例 advisory lock，`renewLease()` 在长操作中续租；`writeCase()` 用临时文件 + `rename()` 原子写，失败只记 warning。
- `newId()` 在 storage 内查重循环，避免 ID 碰撞。
- `truth_verdict` 在工具层强制 `FOUND` 门槛：缺预测检验、独立复现或独立同行评议时自动降级为 `PROBABLE`，并记录 `downgradedFrom` / `missing`。
- `truth_peer_review` 只接受独立 reviewer 子代理（`context.agent`），主模型调用直接拒绝；人类 Accept / Override 只算 calibration。
- `truth_calibrate` 要求已有 verdict；`truth_consent` 要求非空 action。
- 事件写入隔离在 `truth:events:*`，不污染 state；注册返回 disposable，cleanup 时释放。
- 外部行动由 `/case act` 生成一次性 consent token；`truth_consent` 必须提供匹配的 token 与完全一致的 action，否则拒绝。
- `truth_verdict` 同时把「无证据的 PROBABLE」降级为 `INSUFFICIENT`。
- streak 只在接受裁决且该案没有已批准的外部行动时 +1；Override 归零。

## 风格

专业内容，侦探表达。证据不足时明确说 `INSUFFICIENT EVIDENCE`，不编造事实。
