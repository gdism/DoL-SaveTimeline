# 无原库的冻结快照节点与窗口读取

2026-11-16，当前任务限定交付。

显式openFrozenTimelineSnapshot(snapshotWire, {maxRecords,maxTableEncodedBytes,maxMs}, {signal})只解析完整快照字节，在私有内存建立七表/branch+seq索引，严格容器版本、字段、数量、精确table编码字节及重复键检查。使用原生JSON解析，不运行revival代码。解析和索引有输入/记录/时间上限，但同步JSON解析不可抢占，编码字节不等于实际JS堆上限。

返回的opaque reader只供readFrozenTimelineNode和readFrozenTimelineWindow使用，每次要求独立显式重建预算；复用原节点、正文、祖先、delta、原生窗口及根上下文校验。游戏/实时优先、取消、环境变化和释放/dispose围栏均保留；不打开数据库、不应用状态、不接管旧writer或向原库导入。release释放本reader内存不删持久数据。

容器可读只标containerChecked，不报告整个快照的全部闭包均已校验。按目标重建只证明该目标的实际内容/窗口依赖；其他分支、未发布节点和缺失待落盘输入不因此变完整。当前不是压缩全附件、正常.save绑定、跨环境导入或实际恢复。

556项全套通过。build/p5-frozen-timeline-001 / game-frozen-timeline-001三包实际与两个新PID通过、资源closed。两回溯包各真实导航三分支，冻结约186万字符测试字节，删除测试origin的原TimelineDB后，三个分支目标节点及窗口与删除前SHA相等，拦截原库open计数为0；新进程重读测试专用Probe库中的冻结字节并再次移除启动测试库，三分支再次一致，离线读取未重建原库。原玩家资料未触及。坏正文/祖先/根上下文/未发布、重复主键/索引、参数访问器、预算拒绝及关闭等控制测试通过。

identity-frozen-timeline-20261116.json核对当前源码/ZIP声明唯一脚本/真实加载源/冷进程PID与全部资源关闭。只读重建不冒称状态实际恢复。
