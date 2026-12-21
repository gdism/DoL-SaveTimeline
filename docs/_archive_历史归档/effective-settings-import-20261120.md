# 当前有效配置受保护应用（分项）

新增applyRuntimeConfigurationsFromCloneProtection(protectionId,{restoreOperationId},budgets,options)。同一factory复用原持久行接收的ready完整保护、v12/receipt v4、源完整current成功持久回执和operationId/时序/源SHA核验，复用相同stage WebLock避免两种配置接收重叠。原持久行分支未改语义，不复制一套保护验证。

双模块当前有效settings都先与源或原保护目标核对，再逐模块调用已实现applyRuntimeConfiguration、核对源record SHA/模块/整套回读，最后再次核对双方全部settings。不会把当前有效设置另存为激活记录或普通快照；源6200、激活6100、普通快照6300仍是三个独立状态，重启按激活记录。

组合包日志容量sharedLimits跨模块共享。先应用backup会改变rewind读取到的共享字段，因此仅对白名单sharedLimits允许源/保护值与其余整套源或保护值的精确组合；其他字段不允许任意混合。源双方共享容量本身不一致先拒绝。部分应用后的显式重试也依此严格重验，避免合法前缀死锁。

跨模块非原子；发生已知部分变化或调用抛出未知结果时报告RECOVERY_PENDING、模块及verified prefix，保留完整C包，不做迟到回滚。已成功恢复的游戏不在此处再次应用。无跨阶段持久journal或首载状态发布，不冒称整体克隆。

11项关联测试通过，含四份保护准入原行测试、有效配置整套/不改持久记录/双模块预检、第二模块故障/未知throw/显式重试，以及单模块整套应用的四项失败边界。共享容量变化也纳入fixture；复用上一功能932全回归124文件基准，不把本次定向说成重新全回归。

实际第一组game-effective-import-target-001三包、组合独立源→完整current恢复→原持久四行接收→当前双方6200→实际续玩、新PID自动6100/普通6300不采用与旧路径/原生C不变通过，进程关闭。最终build/p6-effective-import-002及game-effective-import-target-002进一步用目标C共享容量1100/来源1000验证真实共享变化，最终三包及组合/新PID全部通过，元数据清除/还原/原C保护继续回读、原持久行保持、当前源设置全体回读及后续4步/旧节点/原生槽不变验证通过；identity-effective-import-20261120.json核对三包源码/ZIP/实际加载一致，所有browser/server关闭。

仍待：当前/数据/配置/首载连续状态的持久统一执行及失败恢复、已确认旧包不补问的真实状态运输发布、最小玩家入口/包外C选择及独立整体克隆验收。已载入独立保存删除/完整原生页面、31+2、完整E09/58范围保留，未支持范围须明确报告。
