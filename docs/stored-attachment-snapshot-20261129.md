# 附件原始行冻结快照与无源库校验

`prepareStoredTimelineAttachmentSnapshot(budget?, options?)` 使用前项完整物理盘点的同一次冻结行，不再沿正常主体筛选。所有UUID附件记录的原始存储元数据和wire逐字节收录；bound、暂存/未绑定、主体缺席或绑定冲突均不会静默丢弃。未知字段或坏存储哈希仍拒绝整份结果。

格式为 `ab2-stored-attachment-snapshot-v1`，作用域 `all-physical-sidecar-payload-rows`，包含来源namespace/game/engine版本、封装时间、明确覆盖计数、按ID排序的原始行及包内容SHA。封装时间描述本次快照制作；各附件原正常存档时点和链截止时点仍保留在原wire，不更新或重建旧链。

本地管理回执的正文不进入附件快照，`localOperationReceiptsExcluded` 明示数量，物理行总数必须等于附件数加排除数。这些回执属于原浏览器中的保护操作，不是可在目标端执行的权限。原库回执保留，既有操作日志运输规则不变。快照也不包含正常 `.save` 主体文件；附件原有的完整锚点/上下文本身仍随原wire保留。

`verifyStoredTimelineAttachmentSnapshot(wire, budget?, {signal?, expectedWireSha256?})` 完全从快照字节检查，不访问源数据库。它要求精确规范JSON、字段/UTC时间/版本/覆盖数/唯一排序ID、包内容SHA和每条原始记录/wire SHA；可用外部预期wire SHA绑定玩家所选来源。重复身份、未知字段/回执行伪装、非规范文本或损坏即拒绝，不返回部分成功。

合法异版本包可只读核验，返回 `compatible:false` 与环境差异；不应用任何内容。源SHA证明完整性，不证明用户来源认证；`chainContentVerified:false` 明确没有执行完整链审核。`normalBodiesIncluded`、`normalRecordsPublished`、`managementReceiptsIncluded`、`protectionPrepared`、`fullClone` 都为false；本项不提供导入、删除或游戏恢复。

模型自主默认预算沿用20000观测行、256 MiB编码字节、120秒，可整组覆盖。prepare的原库累计观察受该预算约束，快照输出/verify输入也各自受相同包行数和字节上限约束；整次prepare包含盘点与封装后复验的耗时。它不是持久保留、实际JS堆或外层ZIP容量保证，外层格式限制仍独立有效。

7项格式专项及9项盘点专项合计16通过：离开源库、源行后变、内外层篡改、重复/额外字段、来源选择SHA、环境不兼容、预算及取消/释放、真实盘点排除管理回执。实际最小场景 `game-attachment-snapshot-001` 已通过两条真实附件原始字节（bound+orphan）、冻结后损坏源库仍0源库读取校验、夹具还原、当前/原生槽保持及后续4步4/4；完整1211/1211（206484ms）通过，`identity-attachment-snapshot-20261129.json` 三包源码/ZIP/实际加载一致，全部browser/server关闭。此为热进程冻结/纯校验，不宣称跨设备接收、完整保护或E09完成。
