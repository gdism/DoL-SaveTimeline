# 全量容器中的真实侧附件完成引用

P5/C05/C06/G01 分项修正，不是完整克隆。

审计发现：`normal-timeline-completion.js` 的 `attachmentRef.attachmentRecordSha256` 正确引用 append-once 侧库记录摘要；v5 容器此前却与链封装摘要比较。真实完成记录不能用这两个不同摘要互换。上一轮真实 v5 验证使用未完成但固定的记录，没有覆盖此路径；已有测试的模拟完成记录错误地写入封装摘要，现保留其 v5 兼容范围而新增真实语义验证。

新 v6：`timelineAttachments:[{backupId,wire,budgets,storedRecord}]` 可带原侧库元数据。`storedRecord` 是原侧库行去掉 wire 后的全部七个字段，保留 schemaVersion/backupId/normalPayloadSha256/wireSha256/wireChars/storedAt/recordSha256；正文仍用现有附件 entry，不重复保存。每项完整审核链，再核验侧库记录 SHA、wire SHA/字符数及原正常主体；normal record 的完成引用与该侧库摘要精确绑定。读取不打开原库、不写入或应用。v1—v5 原有严格读取保留，v6 的新增元数据不能伪装成 v5。

game-stored-record-standalone-001：独立backup-only读取上述同一实际下载物，3分支20节点完整审核、固定revision3、坏ZIP拒绝、0原库open、游戏/库清单不变。三包及单独消费者身份分别核验，资源全部closed；7.2.0/Node26、原三profile池。

下一：把已保存侧附件只读收集接入完整内容流水线；全部设置/受保护跨库克隆/首载/完整E09、31+2和58项仍未完成。Q6缓冲/刷写/积满仍逐条，不套用导出预算。
