# 运行配置显式持久快照

两模块分别提供saveRuntimeConfiguration(record,expected,options)与readRuntimeConfiguration(options)。复用schema1完整运行配置校验，AutoBackup2.RuntimeSettings/v1按module|namespace保存，外层revision/savedAt/storageSha256绑定原record。expected必须显式null（首次）或{revision,storageSha256}；观察后事务再比较完整旧值，防并发覆盖；保存后逐字节回读及双层校验。只写本模块且版本兼容的记录，外来模块/命名空间/未知布局拒绝。读取能报告旧游戏/引擎配置compatible:false，不自动套用。

接口惰性，无开机存取/应用/启动行为。游戏及实时记录优先，取消/环境变化/销毁围栏保留；提交后取消或回读不符报告SETTINGS_COMMIT_UNCONFIRMED及真实revision/摘要，不冒称未写入。不删除旧记录或写满淘汰，不改变所有已确认修改接口。导入成功后配置发布与实际参数应用仍需整套克隆协调。

16关联、783全套/97文件通过。build/p5-runtime-storage-001、game-runtime-storage-002三包及各自新PID实际通过：存6100ms快照但当前5000ms，双并发仅一份CAS成功，显式修订至2，坏校验和/预取消拒绝，重启后原双摘要/修订一致、当前仍5000ms，证明读取不偷偷应用。source/bundle/ZIP/loaded和新PID source见identity-runtime-storage-20261118.json与报告，全部closed，复用3个profile。此处持久保存是快照记忆，不是启动默认配置已经接通。

失败保留：associated001测试重复声明fixture const copy，复用实际fixture后002通过；game001的backup-only冷读通过，rewind-only新PID初始化忙时首读被正确拒绝。测试冷读改为仅OPERATION_BUSY在5秒内25ms有界等待，产品保护未放宽；同构建game002三包全部通过。

下一：设置的成功后应用/重启采用及整套跨库保护克隆、首载、完整E09/31+2/58。保存或读取本身不发布首载已询问状态。
