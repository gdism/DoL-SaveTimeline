# 物理附件库完整只读盘点

`inspectStoredTimelineAttachmentInventory(budget?, options?)` 从附件物理表完整枚举，而不是只沿正常备份的已完成引用查找。它为未绑定/暂存附件的保护与克隆提供覆盖依据，本项尚未制作保护包或运输附件。

保持附件库v1、单表和所有现有写入语义。缺库时中止升级事务，返回明确缺席；存在库须为已知表/主键/索引布局。正常库在附件观察前后分别读取原子元数据快照，比较实际主键、完整元数据和次序；专用路径不读取正常存档正文。附件表本身一次只读事务，跨库不承诺原子快照。

每条附件须通过精确存储字段、元数据SHA和wire SHA核验，再按当前正常元数据区分：

| 分类 | 含义 |
| --- | --- |
| bound | 主体存在，已完成引用与附件存储身份匹配 |
| staged | 主体处于等待附件的阶段，物理附件已存在 |
| unbound | 主体仍声明无附件，但同ID已有物理附件 |
| orphan | 同ID正常主体已缺席，物理附件仍在 |
| conflict | 主体与附件正文绑定或完成引用不同 |

`missingDeclaredAttachments` 单列主体声明已存却没有物理附件的身份。已知 `clone-side-removal:` 本地回执按精确封套、字段、顺序和自身SHA单独核验、计数，既不冒充孤立附件，也不当作当前缺席或删除许可；`protectionBindingRevalidated:false` 明确其原完整保护未在本次重验。

模型自主默认预算为累计20000条观测行、256 MiB编码字节、120秒，可在调用中完整覆盖。条数/字节覆盖正常前后两次元数据与物理附件观察，时间包含校验及异步等待。它不是持久保留或实际JS堆上限。任何未知行、坏哈希、超限、取消/释放、环境/优先级变化或normal前后不一致均拒绝，不返回部分成功清单。

接口只返回身份、分类和计量，不返回附件正文。`storageIntegrityVerified:true` 不等于完整链内容已审计；`chainContentVerified`、`normalBodiesVerified`、`protectionPrepared`、`removalAuthorized`、`fullClone` 均保持false。主体缺席或冲突不会被静默丢掉，也不会因本次观察自动补引用或删除。

8项新增专项及既有正常C消费者合计32项通过，含metadata-only真实内核的零正文读取断言。完整1203/1203（220499ms）通过。

`build/p6-attachment-inventory-001` / `game-attachment-inventory-001` 实际通过：物理3行中bound1/orphan1/localReceipt1，进一步受控验证staged/unbound/declared-missing、未知字段整份拒绝和累计预算。盘点调用写入0、正常正文读取0；所有故障注入行按原值还原，当前会话、原生槽位及实时捕获/校验计数保持。`identity-attachment-inventory-20261129.json` 三包源码/ZIP/实际加载一致，全部browser/server关闭。

实际场景为热进程，只读新接口没有在此新增新PID/其他设备矩阵。其正常C消费者完整流程也在同一构建中复核，但不把本次物理库存当附件内容可恢复或全量运输已完成。

暂存接收接入后，本地 `stored-sidecar-import:` 回执同样按完整结构、自身SHA和来源条目绑定核验，另列 `localImportReceipts`；`counts.localReceipts` 是本地移除与导入回执合计。它们均从附件payload冻结行排除，不作为目标端执行权限。
