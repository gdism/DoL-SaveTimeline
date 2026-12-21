# 正常C与成对C移除回执查询

`inspectCloneNormalRemovalReceipts(protectionId, componentBudgets, options)` 重新读取并校验原完整保护，查询既有的正常库批次回执和附件库阶段回执。即使附件已移除而正常记录仍在，也可由独立保存的附件回执重建原精确选择，不依赖当前完整附件清单成功。

`options.loadedArchiveBudget` 沿用完整保护核验契约；新增可调 `removalReceiptBudget`，模型自主默认20000条回执行、累计16 MiB编码内容、120秒（包含保护核验和后续查询）。该预算不是历史保留上限或实际JS堆上限。每条前缀行均计量，包括其他保护操作的回执；超限或任一核验失败不返回部分成功清单。

两库保持原版本和表结构：只用有界主键前缀范围，正常库读取 `requests` 的 `clone-native-normal:`，附件库读取 `attachments` 的 `clone-side-removal:`。不遍历正常正文或附件正文表行；数据库缺席时中止升级事务，不创建表。已存在库的主键、索引和表集合须为已知布局；阻塞、取消、未知结构明确失败。

对当前保护操作的每份回执，按原来源/目标内容重建原生正常或成对正常的完整批次正文、ID与SHA；附件回执还须匹配原附件身份、原组回执SHA、保护ID/头哈希和精确排序的存档ID。源包已有、固定、待发布或不支持的正常记录不能伪装成旧移除选择。未知封套、额外字段、坏键或哈希、重复阶段均拒绝。

结果中的 `operations` 提供 `selection`、`normalReceiptVerified`、`sideReceiptVerified` 和 `receiptState`。`side-receipt-present` 可表示待续接的已提交附件阶段；`both-receipts-present` 仅说明两份历史回执已观察到。查询既不核验当前缺席，也不验证原请求删除标记或承诺当前可移除：`currentStateRevalidated`、`removalAuthorized` 和 `receiptReadIsExecutionVerification` 均为false。重新导入同ID后旧回执仍可查询，执行接口仍须fresh协调/CAS并拒绝误删。两库分次只读不提供跨库原子快照。

六项专项和完整1188/1188（199955ms）通过：原生选择重建、side-only到双回执、只观察到normal阶段、坏绑定与未知封套、累计预算与取消/释放/优先级、缺库不建表。

未把新PID成对场景外推为原生单项的同构建冷矩阵，也不宣称完整E09、真实多标签或全部故障验收。
