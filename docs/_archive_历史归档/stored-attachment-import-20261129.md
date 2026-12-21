# 附件快照的原子暂存接收

`importStoredTimelineAttachmentSnapshot(wire, {wireSha256, collisionPolicy:'reject-different'}, budget?, options?)` 接收前项原始附件快照，完整校验原始包/行SHA、外部所选wire SHA及制作环境兼容性。它只把原附件暂存到附件库，不创建/发布正常备份、不恢复当前进度、不写原生槽或配置。

这是整套克隆的底层接收组件，当前尚未接入完整恢复前保护、全量ZIP或克隆协调器。`stagedOnly:true`，`protectionPrepared:false`、`normalRecordPublished:false`、`chainContentVerified:false`、`fullClone:false` 明确上述边界。环境兼容只比较快照记录的制作环境，不证明每条原链都可回放；源摘要也不认证用户来源。

在已知normal-library短排他锁下，读取当前正常元数据，拒绝未知依赖结构、坏metadata SHA、与来源不同的正常正文/完成引用；目标正常记录保持。没有可用协调能力或游戏/实时正忙时明确拒绝，不排队抢占。附件库保持v1单表；逐条预读所有来源ID，目标原行必须逐字段相同，否则整批拒绝。相同原行保持，新行与本地原子导入回执在同一个IndexedDB事务写入，第二条失败也不保留第一条。

本地回执由所选源wire SHA、包内容SHA、制作环境及全部行身份确定，存于 `stored-sidecar-import:` 保留键，不是正常附件ID。提交后独立回读所有原行和自己的回执，再核对normal元数据未变才报告成功。原子事务只覆盖附件库，不承诺跨库原子快照。

回读失败、提交后取消等结果保留真实已提交行/回执，返回RECOVERY_PENDING供人工同来源重试；自己的完整回执和所有原行再次一致时零写核验。导入后被手动删除或改变的行，旧回执不能重新创建或覆盖。目标额外记录保持；空附件包明确报EMPTY_SELECTION，不创建空导入操作。

物理库存认识这种本地导入回执并单列，后续附件快照只收录UUID附件原始行，排除管理回执正文、明确统计数量；不会把它作为跨设备恢复或删除权限。最小运行日志记录来源摘要、原子回执核验和实际变化等元数据，不记录正文。

模型自主默认接收预算为累计200000次观测、512 MiB编码读取、300秒，调用可整组覆盖；source包校验和目标观察各自遵守该阶段上限，整次耗时仍合计检查。它不是保留、实际JS堆或外层ZIP上限，也不保证最大档性能。源快照自己的既有默认保持。

完整1219/1219（199939ms）通过，`identity-attachment-import-source-20261129.json` 和 `identity-attachment-import-target-20261129.json` 分别核对源/目标三包源码、ZIP与实际加载一致。此为独立浏览器origin的附件暂存往返，尚不是整套游戏克隆或新PID恢复验收。
