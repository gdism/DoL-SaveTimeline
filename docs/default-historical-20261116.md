# 默认历史后台启动（有明确独立包缺口）

2026-11-16，完成状态与全量整合轮第12项。

控制器构造时以同一严格configure规范化生成已经逐条确认的完整参数；此时未启用，不读库/定时，启用后等待实际State/Engine/游戏身份就绪。就绪后仅启动一个库存→复用→逐帧提取任务；游戏、受保护应用、实时记录优先，失败不自动重试、不删数据。读取诊断区分confirmed-defaults、explicit与cleared；公开快照修改不能污染配置；显式clear/cancel保留，旧快照不自动加载。

默认来源仍为IDB/legacy/正常隐式。组合包实际可读三类，冷进程无configure/enable直接处理5来源25帧，所有完整原生窗口可独立读取；手动下一次观察全部复用，不新建链。backup-only不启动回溯库。**独立rewind-only无正常隐式provider时，既有库存安全条件会报告INVENTORY_INCOMPLETE并挡住原生槽提取**；没有伪报覆盖完整，实时记录独立继续。显式把范围限为IDB/legacy后可处理2来源10帧并复用，但这不是解决默认独立包兼容缺口。后续需补独立只读隐式来源或明确保留缺口同时处理可读来源，不能把不可访问库当空库，也不能要求用户必须安装备份包。

663项/80文件全套通过：default-historical-regression-001-20261116.txt；33项启动/profile关联：default-historical-tests-001-20261116.txt。build/p3-default-historical-001、game-default-historical-001三包/两新PID passed/closed，源/bundle/ZIP/loaded身份见identity-default-historical-20261116.json。初始自动任务针对启动时的库存观察，不宣称存档后无限自动重扫。更大历史/长期堆和多个并发来源仍未外推。

旧失败/重试专项在测试开头核对产品真实默认，再显式清配置构造受控夹具；产品不会因此回到等待参数。同构建game-default-historical-scope-001三包/两新PID passed/closed，真实publish失败保留、同node手动retry、冷复用及日志通过，身份见identity-default-historical-scope-20261116.json。

下一正常.save文件选择→校验/恢复前副本→显式确认→真实结果入口；独立包缺口列为兼容待修。完整全量克隆/首载/设置日志及31+2/E09/58项、其他未决默认/写满仍保留。

后续第14项已解决“无provider挡住可读原生提取”：仅在严格明确缺连接情形继续原生、整体仍报告缺口，见[新证据](readable-scope-20261116.md)。本文件前述挡住现象保留为第12项当时状态。
