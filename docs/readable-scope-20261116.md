# 无隐式库连接时继续处理可读原生来源

2026-11-16，完成状态与全量整合轮第14项，解决第12项独立回溯默认提取被可选provider缺失整体挡住的问题。默认仍请求IDB/legacy/正常隐式三类，不把无连接当空库或自动缩小已确认范围。

只有盘点完整结束、所有原生后端/位置无错误，且隐式库第一页就明确HISTORICAL_SOURCE_UNAVAILABLE时，后台内部显式获取可读库存。普通acquire及公开显式提取仍要求完整覆盖；内部选项必须严格普通数据单键allowUnavailableImplicit:true，getter/未知字段拒绝。中途分页失去provider、环境不匹配、坏哈希/未知读取或原生槽错误均不适用，不截断或跳过错误冒称完整。

原生提取完成后保存真实链与回执，但整体complete:false、INVENTORY_INCOMPLETE、readableSourcesProcessed:true及coverageGaps仍显示隐式未覆盖；不是静默失败或完整克隆。失败不自动重试/删除/停实时，玩家游戏不等待。手动retry在已完成可读提取后释放其内存句柄、重扫原范围；provider连接后复用原生既有链并继续新来源；仍无连接则重新验证并保留缺口，不自动反复扫。

49项关联、672项/81文件全套通过：readable-scope-tests-002-20261116.txt、readable-scope-regression-001-20261116.txt。001关联54过/1失败为新增测试误读inspect封套after.value，修正测试而未放宽产品，失败原件保留。单位验证明确缺口/2来源4帧/手动provider恢复重扫复用、普通acquire仍拒绝、getter未执行、中途丢连接/坏哈希等拒绝。

build/p3-readable-scope-001、game-readable-scope-001三包/两真新PID passed/closed；独立回溯冷进程零配置提取2来源10帧，组合5来源25帧，全部窗口可读，下一观察均复用不新建；独立包整体仍明确隐式缺口，不需要强装备份包。identity-readable-scope-20261116.json核对当前源码/bundle/ZIP/loaded。实际provider迟到接入新增隐式、更多复杂/长期成本仍需后续验证，不能用恢复空provider的单位测试替代。

下一全量容器所选目标受保护准备/应用与配置/首载整合，独立读隐式库能力仍不冒称实现；完整E09/31+2/58项及未决默认/写满规则保留。
