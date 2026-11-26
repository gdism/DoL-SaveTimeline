# 存档附件冻结清单缺省（2026-11-26）

用户分别确认：单份存档完整链附件snapshot暂定100000条记录、268435456累计编码字节、120000ms，保留修改接口。超限仍报告附件未完成，不截断/删除，不停实时记录。

集中接口attachmentSnapshotDefaults和copyAttachmentSnapshotBudget位于src/shared/timeline-read-budgets.js。只补省略组/省略字段，显式有效值保留，null/数组/未知键/访问器/非法边界拒绝；默认对象每次重新提供冻结值。直接附件prepare/verify及私有copyBudgets共用，cloneTransfer新配置和手动/首载共用参数表同样接入。表中为100000/256MiB/120秒，玩家可为本次修改；已准备workflow冻结请求不被改写。

liveTimeline全库冻结仍使用原显式copyTimelineSnapshotBudget，不继承本三项。frontier、audit、compression、binding、envelope及整次导入各有预算，不从snapshot默认推导；其他附件组仍必填。
