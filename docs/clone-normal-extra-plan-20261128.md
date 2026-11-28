# 正常隐式备份及冻结附件：受保护C只读核对

新增 `inspectCloneNormalExtras(protectionId, componentBudgets, options)`。它核对来源包之外、目标保护包之内的正常备份及其绑定冻结链，返回当前观察；不移除任何记录，不改变游戏或配置，不授权后续删除。整库 remove 仍禁用。

## 核对范围

- 每次重新回读、完整校验 ready 保护包与来源；复用同次保护读取中已核验的解析结果，不跨次缓存。来源必须声明并通过完整内容绑定；目标范围来自保护读取器已有 targetCoverage 校验，不能误要求它携带来源专用声明。
- 当前正常库使用新建的只读驱动：一个 readonly 事务读取主键全表及关联正文，不依赖可能漏项的时间索引；检查已知表及索引结构。缺库时中止创建事务，不留下空数据库。前后两份快照必须完全一致。
- 逐份复用原生仓库校验正文、摘要、真实版本、元数据摘要和状态。副链逐份只读读取，校验存储记录、原始线文本、完整可移植链及 normal 来源绑定；不从存储自报的 verified 字段推断完整。
- 来源同 ID 冲突拒绝整份报告。目标 C 分为 `eligible`、`retained-policy`（固定）、`target-changed`、`already-absent`。其中 eligible 仅表示本次观察中的已发布内容相同。
- 单独读取“当前正常主体已不存在”的目标附件，验证其链及原 normal 绑定；若仍存在则列为变化/孤立附件，不能把整对当作已消失。
- 报告当前共享 payload 的其他正常记录引用。未来执行层仍须在同事务内重查引用；不能由 `payloadMayBeReleased` 直接删除正文。

没有公开记录之外的全附件清单承诺：未发布、独立暂存或未绑定侧链不在本次完整覆盖内。实时历史中的 normal 来源身份用于来源匹配和校验，并非重建时重新读取旧 normal 正文的依赖；本接口不删除实时七表，也不推断 writer 失效。

## 接口与预算

`componentBudgets` 沿用完整七组；`options.loadedArchiveBudget` 仍显式提供。可选 `options.inventoryBudget` 默认模型选择为 200000 行／256 MiB 编码内容／120 秒，使用现有 snapshot 预算结构及校验。保护读取、当前读取、链核验均受整个尝试的耗时检查；各组件原有预算继续生效。超限、忙碌、取消、坏数据或变化均拒绝报告，不截断冒称完成。

结果包含保护身份与摘要、各 C 对的 normal/attachment 摘要、当前共享正文引用、固定/变化/缺席状态及计数；不返回存档正文或链正文。`removalAuthorized`、`persistentDataWritten`、`stateApplied`、`crossDatabaseAtomic`、`fullClone` 始终 false，`recordsRemoved` 为 0。单库前后观察不构成跨库事务或执行锁。

- 新测试 9 项与相关回归共 36 项通过：完整 normal/冻结链、固定与共享正文、孤立附件、重复/未知/冲突、超限取消、前后变化、坏正文/坏附件、缺库创建中止、坏表结构拒绝并关闭。
- `test-normal-extra-raw-schema-red-20261128.txt` 保留坏结构挂起的负向复现；修复为先安装事务结算回调，再验证结构。
- 实机001保留：目标保护包无 source 式 confirmedCollection 导致误拒绝。002保留：实际 `implicitRecords` 的 ID 位于 `record.backupId`，原测试手工形状掩盖适配错误。包装测试已改为直接使用真实生成 ZIP 的 inspector 返回，最终相关 36 项通过。
- `build/p6-normal-extra-plan-003` / `game-normal-extra-plan-003` 实际三包启动通过；combined 完成正常备份及全链制作、原保护、eligible 成对观察；仅夹具暂移除 normal 行后，成功识别并审核 orphan，再精确还原原行。接口期间正常/附件库共 6 个事务均 readonly，当前会话、队列计数及原生槽位保持。未执行产品删除或恢复。

未验证：大 normal 库成本、跨标签竞争矩阵、新PID下本接口、真实原整合包/Android。未实施：正常主体与附件跨库受控移除、原子回执、补偿/续接和相应玩家动作；不得把本次依赖观察当作整类 C 移除完成。
