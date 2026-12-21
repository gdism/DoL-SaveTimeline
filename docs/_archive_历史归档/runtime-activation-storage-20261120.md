# 已激活运行配置持久选择（2026-11-20）

新增两模块readActiveRuntimeConfiguration / persistActiveRuntimeConfiguration(record,expected,options) / adoptActiveRuntimeConfiguration。普通RuntimeSettings实验快照不自动变为激活项；激活项独立保存在AutoBackup2.ActiveRuntimeSettings v1的configurations，keyPath scope，module|namespace隔离，无索引。复用严格schema/record SHA/storage SHA/修订CAS/写后回读。只读缺席中止建库，不创建空数据库；只读metadata无需抢占游戏/实时记录。

只有与当前有效settings完全一致的自身兼容record才能持久选中。expected修订/摘要在首次await前固定；读写边界/事务写前再次核对有效设置、document/环境和取消。提交后取消/不确定保留committed/persistentActivationWritten事实。记录不能替代成功恢复的克隆回执，整套协调必须在其安全顺序调用。

显式adopt复用完整配置应用，并再次读取激活源revision/SHA核验；源被改或有效设置不符报告unconfirmed。此分项不自动采用、不声称整套clone完成。用户后续改变设置若未显式重新激活，不悄悄覆盖旧激活记录。

8关联与913项/121文件全回归通过。game-runtime-activation-001三包及各自新PID实际通过：未生效record拒绝、缺席零建库、激活6100ms与普通6300ms实验快照分离、冷读两源SHA精确、启动仍默认5000ms（此分项explicit-only）、显式采用后整套目标一致，含回溯各4步持久及旧路径摘要冷重建。源码/build/p6-runtime-activation-001/ZIP/加载一致，全部浏览器/服务关闭。

下一步是事件驱动的自动启动采用（只读并在游戏/实时空闲时尝试，不临时停止实时），再接整个clone成功后的配置/连续首载发布和失败恢复。31+2/完整E09/58、最小入口/已载入保存删除与C选择仍待。
