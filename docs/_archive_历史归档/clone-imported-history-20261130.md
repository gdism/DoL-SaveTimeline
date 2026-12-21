# 导入历史经玩家入口实际恢复

只增加实际验证脚本，产品与build/p6-physical-player-001不变，复用完整1247项回归。

独立profile/origin目标game-clone-history-target-001先完成完整保护/故障续接克隆。随后选择来源快照中的delta第7步、marker1，明确当前原生history仅5帧且全都不含marker1。清空可重建缓存后读取持久窗口，实际观察到目标payload读取1次、nodes读取37次、context读取1次，重建wire与先前结果相同；不是目标完整锚点直达或缓存残留。重建使用已定2000次/64MiB/60秒默认预算。

实际点击现有回溯入口，从分页目录选择来源branch与节点，准备阶段没有恢复游戏；安全副本与准备前完整会话逐wire相同，单独点击确认才恢复marker1。真实回执、新branch、新writer确认，默认自动记录全程开启，后续4/4且自动控制器采用恢复fork。再清缓存核对新head窗口及原导入head窗口均可重建，旧结果SHA不变。新branch fixture-517c34094967，head fixture-12e9ad5f4ae4。

identity-clone-history-source-20261130.json和identity-clone-history-target-20261130.json核对三包源码/ZIP/加载同一及全部关闭。脚本语法与diff-check通过，没有重复跑未变产品的完整套件。

这是限定24次操作路径、30节点的导入旧步与恢复后分支可用性，尚非新PID后的该恢复分支验证、全故事/异构浏览器/两台设备、大历史规模或完整E09；没有用合成标记声称与独立原生对照的完整PRNG等值。31+2/58和完整E09保留，原生槽未写回、未删除任何文件。
