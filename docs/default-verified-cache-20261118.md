# 已校验缓存1000条/128MiB默认

用户11-18逐条确认maxEntries=1000、maxEncodedBytes=134217728，两者任一先达就安全释放可重建缓存。只作用于主回溯模块统一节点/窗口缓存，初始entries/encodedBytes为0，不预分配128MiB。临时离线reader仍保持不启用缓存，避免每个冻结校验各建默认大缓存。编码字节不是JS堆上限，实际堆/长期性能仍需测量；待保存输入和持久历史不受淘汰。

configureTimelineCache保留修改接口：两个字段显式覆盖，缺省字段取已确认默认，undefined或{}恢复默认，null明确关闭；服务创建仅初始化一次，不反复覆盖玩家当前显式设置。运行配置快照带实际limits或显式关闭null。底层数量/字节LRU、完整闭包校验及跨代际发布围栏不改。

27关联、791全套/99文件通过。1001条合成缓存准入只释放最旧1条，独立字节缩小只清可重建缓存；真实game-default-cache-002三包/两个含回溯新PID通过：默认cold/warm/完整窗口、明确覆盖/关闭/恢复/参数快照，重启持久冷读同SHA后warm。build/p4-default-cache-001与identity-default-cache-20261118.json source/bundle/ZIP/loaded及新PID一致，全部closed，复用3个profile。

001保留：测试局部const window遮蔽全局引发TDZ，产品尚未检查；仅改名replayWindow、修正该runner分支旧复制stage/error文字，同一构建002通过。未放宽产品校验，其他cache核心旧测试继续保持原显式范围。

这是已确认默认分项，E03长期堆/完整场景、自动提交/窗口其他预算和存储写满策略仍待；不把此项当完整E09或所有内存已受128MiB限制。
