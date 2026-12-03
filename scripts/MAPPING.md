# 验证标准变更对照表（2026-12-04，owner 批准 D3）

`scripts/verify.sh` 原先靠 43 条"源码里是否出现某个字符串"的断言来保证质量。字符串在，不等于行为对：2026-12-04 有一次改动把 `/case ledger` 弄成了运行时崩溃，而那 43 条断言和 `node --check` 全部通过。因此它们被**行为测试**取代，`verify.sh` 现在只做语法检查和跑测试。

“43 条”指旧脚本里 35 条 `allsrc` 与 8 条 `grep -q` 断言行。下表按意图合并为 38 行，逐条列出每条旧断言想保证的事，以及现在由哪个测试保证；其中 2 行标明未替代。原有 `plugin/test/unit.test.js` 的 11 项测试一字未改。

| 旧断言（`verify.sh`） | 它想保证的事 | 现在由谁保证 |
| --- | --- | --- |
| 两个 JSON 文件能被 `json.tool` 解析 | 配置文件合法 | `lint.test.js`：the shipped JSON files parse |
| 写死的模块清单存在（两处） | 模块齐全 | `lint.test.js`：every module is reachable from the entry point（从入口可达，清单从目录读取） |
| 源码含 `consentGuard` / `verdictGate` / `streakAfter` | 三条规则存在 | `unit.test.js`（原有）：consent、verdict gate ×3、streak 四项测试 |
| 源码含 `CONSENT TOKEN` | `/case act` 发出令牌 | `registration.test.js`：consent tokens are crypto-random… |
| 源码含 `pendingActions` | 行动需先登记 | `unit.test.js`（原有）consent 测试；`tool-contract.test.js`：calibration and consent are refused… |
| 源码含 `"falsificationTest"` | 裁决必须写证伪方法 | `tool-contract.test.js`：tool schemas require what the rulebook requires |
| `state.js` 含 `"wx"` | 锁是独占创建 | `lock.test.js`：two independent instances never run their critical sections at the same time |
| `state.js` 含 `renewLease` | 长操作会续租 | `lock.test.js`：a held lock is renewed… |
| 测试文件含 `guards.js` | 规则被测试 | `unit.test.js`（原有）直接导入 guards |
| `scoring.md`、`playbooks.md` 存在且含 5 个小节标题 | 规则书齐全 | `rules.test.js`：the rulebook is readable and carries every cross-cutting section |
| `PLAN.md` 存在 | 设计文档在 | **未替代**：文档存在性不是代码能保证的行为 |
| 全局 `opencode.json` 含插件条目、无 `skills/truth` | 本机安装状态 | **未替代**：这是某台机器的环境，不属于仓库的验证；`install.sh` 与 `opencode plugin list` 负责 |
| `node --check` 每个模块；`sh -n` 每个脚本 | 语法合法 | `verify.sh` 的语法步骤（清单从目录读取）；`lint.test.js`：every shell entry point is valid sh… |
| 脚本不含 `/Users/…` 绝对路径 | 脚本可移植 | `lint.test.js`：nothing names a developer's home directory |
| 源码含三句横切规则（开案取证 / 仓库外找权威源 / 元调查看运行时） | 指令里有这三条规则 | `rules.test.js`：the directive states the three cross-cutting rules |
| 源码含 `accessedAt` | 外部证据带访问时间 | `tool-contract.test.js`：tool schemas…；evidence keeps the metadata of external sources |
| 源码含五个工具名 | 工具已注册 | `tool-contract.test.js`：the engine registers exactly its nine tools… |
| 源码含 `only independent reviewer subagents may record peer review` | 主模型不能写评议 | `registration.test.js`：the peer-review guard trusts the same definition… |
| 源码含 `Launch truth-skeptic AND truth-advocate…` | 复审要两位 reviewer | `command.test.js`：/case verify re-opens a case and names both reviewers |
| 源码含 `Human Accept/Override is calibration, not peer review` | 调查提示写明校准不等于评议 | `command.test.js`：a new case opens as unknown and the investigation prompt carries the method |
| 源码含 `text.startsWith("verify ")` | `/case verify` 存在 | `grammar.test.js`：verify takes exactly one well-formed case id；`command.test.js` |
| 源码含 `text.startsWith("act ")` | `/case act` 存在 | `grammar.test.js`：act takes a case id…；`registration.test.js`：consent tokens… |
| 源码含 `truthType: "unknown"` | 新案件以 unknown 开案 | `command.test.js`：a new case opens as unknown… |
| 源码含 `Read the truth rules` | 调查前先读规则书 | `command.test.js`（同一测试，第 0 步） |
| 源码含 `schemaVersion` | 状态带版本 | `unit.test.js`（原有）：migrate normalizes old partial state |
| 源码含 `withLock` | 写入串行 | `unit.test.js`（原有）withLock 测试；`lock.test.js` |
| 源码含 `acquireAdvisory` | 跨实例互斥 | `lock.test.js`：two independent instances…；a lock abandoned with an expired lease is taken over at once |
| 源码含 `case file write failed` | 写案卷失败会报告 | `lock.test.js`：an unwritable cases directory is reported, never silently ignored |
| 源码含 `downgraded to` | 降级会说明原因 | `tool-contract.test.js`：a verdict without evidence is downgraded and says why |
| 源码含 `Cannot calibrate` | 没有裁决不能校准 | `tool-contract.test.js`：calibration and consent are refused… |
| 源码含 `Consent rejected: action must be non-empty.` | 空行动被拒 | 同上 |
| 源码含 `do {` | 案件号查重 | `lock.test.js`：a new id never collides with a case in the ledger or a file already on disk |
| 源码含 `Rule files unavailable` | 规则书缺失时有回退 | `rules.test.js`：without the rulebook the directive and the playbook index are still delivered |
| 源码含 `rename(temp, target)` | 案卷写入不留半成品 | `lock.test.js`：case files are written whole, with no temporary file left behind。测试保证的是结果（内容完整、没有残留的临时文件）；原子性来自“先写临时文件再改名”的实现本身，测试无法直接观察 |
| 源码含 `eventsKey` | 事件不写进账本 | `setup.test.js`：event bookkeeping lives under its own storage key… |
| 源码含 `registration?.dispose` | 卸载时释放注册 | `setup.test.js`：setup registers everything… tears it down in reverse order |
| 源码含 `part?.text === DIRECTIVE` | 指令只注入一次 | `setup.test.js`：the context directive is added once |
| 运行时：`/api/command` 含 `case`；会新建案卷 | 命令真的注册、真的建案 | 运行时场景 `scripts/verify-smoke.sh`（需要当前会话；由 `scripts/verify-all.sh` 调用） |

新增加、旧断言里没有的行为测试：`grammar.test.js`（保留字用错不会误开案件）、`setup.test.js` 的装配与选项接线、`config.test.js`、`roles.test.js`、`scripts.test.js`（等待会超时、会话会被清理）、`install.test.js`。

运行时场景脚本（`scripts/verify-*.sh`）各自对案件内容的断言（例如 `verify-scientific.sh` 要求出现假设、预测、复现与同行评议）**原样保留**；本次只改了它们的公共部分：轮询间隔与超时是参数（`TRUTH_POLL_S`、`TRUTH_TIMEOUT_S`），退出时删除自己创建的会话，`verify-reverify.sh` 不再写死案件号。

关于会话清理的一处更正：旧 `verify-model.sh` 调用的 `opencode api session.delete` 在 V2 API 里并不存在（规范里是 `DELETE /api/session/{sessionID}`，操作名 `session.remove`），失败又被 `|| true` 吞掉，所以旧脚本实际上一个会话也没清理过。`lib.sh` 改用 `session.remove`，清理失败会打印警告；`scripts.test.js` 用一个假的 `opencode` 命令钉住了这两点。