# 原正常隐式备份精确导入（2026-11-19）

backup-only/combined提供importImplicitRecordFromArchive(bytes, selection, zipBudget, options)。selection严格为{archiveSha256,backupId,recordSha256,revision}；包含链或当前全库时仍由调用方独立提供attachmentBudgets/liveTimelineBudgets，不采用文件自报预算。

先完整容器/全部所选内容核验及当前game/engine兼容，再取原正常metadata与完整.save；缺原metadata拒绝，不伪造旧时间、pin或修订号。payload保留原ID、正文和摘要；request映射仅按已验证原requestId/requestFingerprint/backupId构成现有三字段格式，不冒称恢复了未运输的旧删除回执/全部请求库。

三表采用单一readwrite事务，先读所有碰撞再写：全部不存在才新增；全部相同则幂等；任何不同或不完整组合（包括旧删除回执）拒绝，不覆盖/补造/复活。仅接受已知v1三表/keyPath/索引布局。事务回调再次核对环境/取消/游戏与实时优先，随后独立三表读回及正常codec验证；原创建/验证时间、pin、revision、source/capture元数据保持。

stored-verified原记录还要求同包原storedRecord及wire，先验证原normal provenance/引用绑定，再核对本机已暂存不可变侧附件前后精确一致；缺侧库/缺附件/变化拒绝。此处不自动暂存附件或导入Timeline；原附件暂存API继续复用。跨库无法成为一个IDB事务，提交后取消/坏回读/依赖变化明确RECOVERY_PENDING、committed/persistentDataWritten真相，不删除旧数据或报告假回滚。

成功是一个原正常记录及依赖的组件导入，sourceAuthenticated:false/fullClone:false/stateApplied:false/settingsApplied:false；没有应用当前游戏/原生槽位/配置/首载记录，不是完整全量恢复。正常库和侧库整体保护、跨库协调/补偿、全量产品流程仍待。

001实际负例返回更具体ATTACHMENT_UNAVAILABLE，原测试只预期ATTACHMENT_COORDINATION_REQUIRED而停，committed/normalRecordPublished均false；修正测试接受两种明确缺依赖码并核对零写入，产品未改，002通过；003补不完整旧数据/删除回执场景。失败原证据保留。其他unit/native/sidecar回归未放宽。

下一整套跨库保护/回执与补偿、剩余运行设置的分项应用/启动采用、首载/同页导入及完整E09/31+2/58。已定默认与修改接口、旧包成功恢复不补问规则沿用；管理润色/保留/云后置。
