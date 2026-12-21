# 自动历史提取已确认配置组归一

2026-11-16，完成状态与全量整合轮第4项。

自动历史配置可以省略整个extraction、batchBudget或entryBudget组，按此前逐项确认值补齐；只补省略字段，显式已保存值保留，非法null及未知字段仍拒绝。entryBudget.delayMs以已确认100ms作兼容字段，useConfiguredPacing仍为true，实际每帧速度继续从可调pacing接口读取，不产生第二套有效速度。

缺省诊断从extraction/reuse/poll三组改为reuse/poll两组；未经确认的复用预算及外层状态检查间隔仍必需，不提前开默认全集历史提取、不改实时每步记录或其他预算。

640项全套通过（historical-default-group-regression-001-20261116.txt）。build/p3-historical-default-group-001、game-historical-default-group-001实际三包/新进程通过；省略完整提取组后10000步/8Mi字符/各100ms/每组1位置正文1默认一致，实时让行、三类来源和冷启动复用未重复建链。身份/closed见identity-historical-default-group-20261116.json。首轮profiles旧诊断数量失败原件保留，修正为2未放宽校验。

后续继续共用全量容器与受保护跨环境导入/配置克隆、首载/设置日志及完整E09/58项。31+2/未决策略保留。
