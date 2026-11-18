# 原冻结侧附件从全量容器受控导入

backup-only/combined提供importStoredTimelineAttachmentFromArchive(bytes,selection,zipBudget,options)。selection严格为{archiveSha256,backupId,attachmentRecordSha256}，options传独立attachmentBudgets（有当前库另传liveTimelineBudgets）。先完整容器/全部所选内容核验和游戏/引擎兼容，再只暂存选中原storedRecord+wire。缺原存储元数据拒绝，不补造旧存储时间或SHA。相同幂等，不同wire或元数据拒绝且不覆盖。写后精确回读；在事务回调再核对环境/取消/实时优先。

成功为stagedOnly:true，normalRecordPublished:false/normalCompletionStateUpdated:false/timelineImported:false/fullClone:false；侧附件不发布正常备份完成或首载记录，不应用游戏/配置。提交后取消/坏回读保留RECOVERY_PENDING、committed/persistentDataWritten真相，无自动删除或补偿假成功。正常条目及跨库整体保护/补偿仍需后续协调。

associated001新测试source覆盖VM fixture来源函数导致settle失败和受控异步异常，改为sidecarSource后002通过，原失败保留；产品校验未放宽。其他旧normal/附件持久化/回读关联继续通过。

下一正常records/payloads/requests精确导入及完成发布、多库保护/补偿、配置剩余应用/开机采用、首载、完整E09/31+2/58。Q1旧包无已询问记录已另问待答，不代定。
