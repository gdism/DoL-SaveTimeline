# 独立已载入存档库：归档导入与严格回读分项

新增AutoBackup2.LoadedSaves v1，仅含archives和entries两表，与原生IDB/legacy及正常隐式库隔离。接收ready恢复前保护中的v9已确认内容清单包，将全部声明存档的来源映射和原ZIP同一事务保存。原包SHA+条目UUID构成loadedSaveId，原生IDB/legacy同号槽和相同正文的不同记录不会折叠。完整原ZIP保留附件/配置/日志/mod包等原字节，但本分项只入归档库，不代表已应用其他内容或完成克隆。

接口：

- `importLoadedSavesFromCloneProtection(operationId,budgets,{signal})`：严格保护/源绑定和兼容，检查所有目标后统一写入，已有同值幂等、不同值拒绝替换；既存额外条目不删除。
- `listLoadedSaves({after:null|loadedSaveId,limit:1..50},budgets,{signal})`：有界元数据页，列表不是恢复授权。
- `readLoadedSave({loadedSaveId,recordSha256},budgets,{signal})`：重读原包并重新走完整严格ZIP/附件/原记录校验，重建来源映射与元数据摘要，返回对应正常.save文本，不执行脚本、不加载游戏。

预算包含既有五组zipBudget/attachmentBudgets/liveTimelineBudgets/runtimeLogBudget/storageBudget，另加显式loadedSaveBudget `{maxEntries,maxBytes,maxMs}`。maxBytes计原ZIP及映射编码量，不是实际JS堆上限；无新增产品默认。读回原包只读取/哈希一次，再比对全批映射，避免按条重复复制整包。每次选中读取仍需完整校验原包，长期大库的专用索引/性能不在本分项完成范围。

提交前取消/配额/冲突不发布批次；提交后取消、处置或读回失败返回RECOVERY_PENDING及真实持久化事实，保留原包和映射。游戏/实时忙时让行；所有参数先冻结，环境变化拒绝。只读损坏不自动修复、清库或重新签名。

## 实际验证

7项关联、864/864全回归115文件通过。关联001首次VM数组断言跨realm失败，002修正断言后通过，产品校验未放宽。build/p5-loaded-saves-001三包实际加载及源码/构建/ZIP/加载身份一致。

## 仍待

本分项不保存新的当前进度、不修改/删除独立条目、不应用游戏/配置/全库链，也未接全量再导出/目标保护对新独立库的收集。原包保留不等于其内容全部恢复。下一项先接导入存档的受保护恢复/实际续玩，随后按核心依赖补独立保存/删除、再导出及统一跨库协调/状态发布。完整UI后置，31+2/完整E09/58保留。C额外记录选择与保护、同ID冲突规则未因此默认批准；当前仅确定性来源ID下同值幂等、异值拒绝。
