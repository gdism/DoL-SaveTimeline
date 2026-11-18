# 当前库导入后实际保护恢复与冷进程

P5/G01及E09的分项证据，不是完整E09。产品源仍b2987ec/build/p5-runtime-storage-001，复用783项/97文件全套，不重复计数。tests/browser-live-import-recovery.cjs复用已审查旧附件recoverImported实际断言，但输入改为独立当前全库wire。

game-live-import-recovery-002三包通过；两个含回溯包分别从删除原库后的当前库原子导入出发，实际完整保护/副本精确回读、delta目标受保护应用与回执、原生对照状态/PRNG一致，继续三步新writer、新分支并全部验证。自有浏览器真实退出/旧endpoint关闭后新PID加载同源码，先重建前次新路径，再从原导入delta实际恢复并继续三步；原三个分支头/窗口仍全部重建。identity-live-import-recovery-20261118.json与报告含初始/新进程source，browser/server均closed，复用三个profile。backup-only不执行Timeline写入/恢复，不外推为正常库/配置/槽位的整套跨环境克隆。

001保留：初始10步捕获早于天气starSeed异步就绪，而之后健康分支只有3步，不符合既有delta seq>=5健康目标。失败在目标选择前，没有实际apply。修正测试仅在--import-live-recovery下于seed就绪后多推进6个真实Orphanage Intro，再造分支；没有放宽产品恢复/类型或目标约束。002实际通过，其他live fixture不受影响。

后续仍需完整E09长期/复杂角色/多标签/长历史及性能验收、配置应用/保护跨库协调和首载。导入后确实能恢复续玩，不再将这一有限当前库路径列为完全未验证。
