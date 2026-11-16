# 单节点重建三限的可调默认值

2026-11-16，完成状态与全量整合轮第3项。

本项限单节点读取的默认预算，完整原生窗口/历史复用/自动提交/附件各自已有的显式累计预算不自动替换。预算耗尽明确RECONSTRUCTION_BUDGET_EXCEEDED，目标不冒称成功，不删除持久数据、不影响实时每步记录。

639项全套通过，default-reconstruction-regression-001-20261116.txt；build/p3-default-reconstruction-001和game-default-reconstruction-001三包及新进程通过。默认探针未调用configureTimelinePolicy，实际无options读取核验三限，过小显式读取预算仍拒绝；健康32步、历史80/160帧及竞争/冷读通过。identity-default-reconstruction-20261116.json核对当前源码/bundle/ZIP/loaded及进程关闭。

下一继续已确认历史逐帧pacing的配置归一与P5全量容器/受保护跨环境恢复/产品流程；31+2、完整E09及最终58项保持，其他预算和写满策略逐条确认。
