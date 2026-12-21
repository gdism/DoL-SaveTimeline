# 运行日志设置显式应用

applyRuntimeLoggingConfiguration(record,options)在两个模块各自提供，只接受本模块且游戏/引擎兼容的已校验运行配置记录。开始固定当前logging，checksum异步完成后同步复核配置/环境/取消/销毁及游戏实时优先，再一次性应用logging的enabled、automatic、intervalMs、sharedLimits、localLimits、usesSharedLimits。返回scope:logging-only/loggingApplied:true，settingsApplied:false/rewindSettingsApplied:false/fullClone:false，明确不是整套设置或首载状态发布。

日志缓冲不清空：暂停记录或自动保存保留所有待写原事件；共享或本地容量小于当前积压、刷写中拒绝，不做半应用。启用新自动timer先预分配，失败不改配置；提交后调度异常保留loggingApplied真实事实。原默认/单项调参API保持；apply不自动保存配置或开机采用。已有save/read可显式与apply组合，完整克隆成功后应用仍需协调。

33关联及788全套/98文件通过。build/p5-runtime-logging-apply-001、game-runtime-logging-apply-002三包实际：暂停/恢复保留待写，拒绝共享缩到积压以下，保存/读回6100ms快照后显式应用、实际自动计时器继续持久写入，预取消拒绝、恢复原设置，游戏与rewind其他参数不变。identity-runtime-logging-apply-20261118.json核对source/bundle/ZIP/loaded，全部browser/server closed，无新PID外推。

失败保留：associated001新测试漏对象闭括号，产品syntax未失败，修测试后002通过。game001两个单包通过，组合最终baseline恢复失败但旧脚本没保存具体result，原因不能追认。测试原先只等首条verifiedWrites增加，一轮多条flush可能仍在途；002对OPERATION_BUSY有界等待并记录busyRetries，其他错误立即失败，产品拒绝在途修改不变，三包通过。

下一继续rewind其余配置应用/重启采用、跨库保护协调与首载、完整E09/31+2/58。Q4缓存maxEntries已确认1000，编码字节上限仍待答，不填测试值。
