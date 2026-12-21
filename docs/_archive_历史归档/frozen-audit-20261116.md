# 冻结快照全记录累计预算审计

2026-11-16，当前任务限定交付。

显式auditFrozenTimelineSnapshot(reader,{budget:{maxReads,maxPayloadBytes,maxMs},signal})检查全部profile/branch/writer/node/job元数据摘要、全部节点正文及重建结果、完整父关系与分支有环/发布范围/连续序列/头、孤立正文与回执、全部存在的根上下文及每个非空分支头的原生窗口。不以头部最新完整锚点掩盖旧正文损坏。未发布节点或悬空缺件明确失败，不过滤后报告完整。

单次审计全部元数据检查与私有driver查询共用读数、实际反复读取正文UTF-8字节和时长计数，内层每个目标的预算不能重置外层余量。取消/游戏实时优先/环境/释放或dispose均失效，不发布部分全记录证明。一次审计使用独立repository/meter，不与同reader的其他只读请求混账，不启用缓存也不接管writer。

成功只报告allFrozenRecordsVerified:true、cutoffCoverageVerified:false、attachmentComplete:false。当前冻结容器看不到的点击/截止点未落盘输入仍未覆盖，正常.save绑定、双时点截止、压缩/存储/导入和实际恢复未完成，不能拿审计成功冒充完整含链备份。

18项离线读取/审计/三包关联检查通过；其他未改模块沿用上一项556项全套的适用范围，不冒称本次重新运行560项全套。build/p5-frozen-audit-001与game-frozen-audit-001实际三包及两新PID通过并closed。两回溯包删测试原库后各审计16节点、3根上下文与3分支窗口，均377次逻辑检查/查询，重复读取正文约6.1MB，首次审计约2.13秒；冷进程再次通过，原库open零。maxReads设为成功值减1明确拒绝，证明累计上限未按目标重置。此为有限健康状态样本，不是海量全库审计性能达标或实际堆限制证明。

坏旧正文/缺根上下文/悬空祖先/孤立回执/未发布、累计读数/字节/时长、取消及释放控制检查均通过。源码/ZIP/加载/新PID身份清单identity-frozen-audit-20261116.json已核对。
