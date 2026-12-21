# 运行配置的可选连接与共用收集

P5/B06/H03 分项，接续已完成的当前运行配置快照及v7容器。

备份API新增 captureConnectedRuntimeConfiguration(options)，通过独立 Symbol.for('AutoBackup2.runtime-configuration-provider') 版本1读取当前回溯运行配置。原rewind-export-provider版本1的历史配置/日志两方法不改，不把新字段塞入旧协议。新provider仅有当前配置捕获，无设置应用、导入、安装、writer或日志写入权；按document/game/engine版本匹配，支持模块后到和任意加载顺序。缺席/冲突/未知registry、撤销/替换、取消和环境改变后的迟到结果明确拒绝，getter不执行。

collectExportContent 增加可省略的 configurationModules:['backup','rewind']；可显式选一个或两个不同模块，省略或空数组维持旧请求行为。输出.value.request.runtimeConfigurations直接进入既有v7构建。每份record重新校验schema/摘要、精确所选模块与当前环境；两份共享日志容量不一致报告 CONFIGURATION_CHANGED。所选模块缺席或坏记录时整次失败，即使mod missingPolicy为explicit-partial也不静默漏设置。

coverage.configurationModules保留明确选择；configurationConsistency='per-module-snapshot-at-start'，每模块保留自身开始时快照。没有宣称整个游戏原子冻结，也不包含当前最新活库、未落盘日志或未实现参数；fullClone:false。配置应用、长期记忆、全量克隆和UI自动选择仍待后续。

本次消除：完整运行配置已有快照和容器却缺少可选跨模块发现/统一收集的连接缺口；旧protocol兼容、缺席和迟到围栏已验。仍未验证/未完成：全局同一时点参数冻结、全部设置成功后应用/持久记忆、最新活库全量及受保护跨DB克隆/首载、完整E09/31+2/58项；未决预算和写满策略不代决。
