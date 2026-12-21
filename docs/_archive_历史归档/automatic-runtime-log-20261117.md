# 默认最小日志与低负载自动保存

接口：configureRuntimeLogBuffer({maxEvents,maxBytes})调整共享容量；默认启用的logger跟随共享容量变化。configureAutomaticRuntimeLogging({intervalMs})调整本模块保存尝试间隔，支持100..600000ms，默认5000ms；inspectAutomaticRuntimeLogging查看状态，inspectRuntimeDiagnostics查看模块及共享积压/原因/缺口。这些接口当前为本document运行配置，跨设备设置运输/持久重启配置尚待完整设置实现，不冒称改后已长期记忆。

缓冲满保留旧日志，拒绝新详情并计数；有空间后写 log-details-missing 元数据摘要，标明该模块从/到编号及count。摘要本身不反向制造缺口计数。已进入队列的摘要失败后保留原ID重试。组合在同document用一个持续状态提示显示合计缺口和原因；没有反复弹窗或自动下载。dispose撤本owner定时器/等待，并保留原队列由同页后续同模块接管；页面/进程关闭仍可能损失未落盘事件和缺口计数，未宣称内存跨进程保留。

验证24关联、743项/89文件全套通过。假时钟验证5秒、忙让行、空不写、配额失败/恢复/原ID、缺口精确、稳定提示、环境变化、动态容量/间隔、getter拒绝、就绪等待/退出。p5-automatic-runtime-log-001：game-automatic-runtime-log-001三包真实默认启用、间隔接口缩1秒实验、日志库临时Quota故障、共享1条精确积满、原事件保留、单提示、自动恢复、缺口持久化及默认恢复通过；game-automatic-runtime-log-002三包再加严格旧PID/端点关闭和新进程原包source核对，冷读原缺口记录逐字节相同并自动启动。两份identity核对当前source/bundle/ZIP/loaded，所有browser/server closed。

初检失败保留：自动摘要新增使两个旧原事件计数断言过时，改分别数原事件和精确摘要；另一跨VM数组prototype断言改Array.from，未放宽产品规则。旧browser-runtime-diagnostics.cjs专用显式预算脚本仍假定默认关闭，后续兼容调整不能直接当新默认验收；不把旧结果冒称已在此构建重跑。

本项不完成完整日志/设置页面、跨环境日志导入或全游戏克隆，不改变游戏每步差分、持久保留、自动淘汰、游戏备份或云策略。下一全部配置/活库/跨库克隆/首载及完整E09/31+2/58项。
