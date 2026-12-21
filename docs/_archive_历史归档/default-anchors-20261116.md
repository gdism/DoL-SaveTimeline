# 每8步完整锚点的可调默认值

2026-11-16，完成状态与全量整合轮第2项。

含回溯模块的默认策略为每8步完整锚点，实时记录及旧历史逐帧提取共用，每一步仍记录，完整锚点继续保留父节点、原生历史窗口、expired/future及PRNG。不以新锚点重置角色或时间线。configureTimelinePolicy仍可显式调整，null可关闭周期策略；失败请求保留原冻结种类，未来请求才采用新代际。

638项全套通过，default-anchor-regression-001-20261116.txt。实际build/p3-default-anchors-001、game-default-anchors-001三包及冷进程通过；默认探针不调用configureTimelinePolicy，启动8/null/generation0，实时健康32步与保留窗口历史80/160帧完整持久/父链/窗口及冷读通过，历史与实时竞争保留每步。构建/ZIP/loaded身份及进程关闭核验见identity-default-anchors-20261116.json。性能与完整E09不由有限路径推断。

下一接确认的节点重建默认三限，再继续P5全量整合及受保护跨环境克隆/首载/设置日志；31+2和完整E09/最终58项保留。
