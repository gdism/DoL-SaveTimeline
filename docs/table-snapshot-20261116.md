# 有界七表一致快照

2026-11-16，当前任务限定交付。

显式开发API `captureTimelineTableSnapshot({maxRecords,maxTableEncodedBytes,maxMs}, {signal})` 在同一readonly事务游标读取profiles、branches、writers、nodes、payloads、jobs和replayContexts。记录数量、tables JSON的精确UTF-8编码字节及事务处理时间分别限制；不把这些逻辑字节当实际JS堆。

开始前及每条游标边界检查游戏、实时记录、恢复/应用与环境，取消/超限/优先级抢占均中止，不返回部分快照。事务冻结后不追随新写入，旧快照不会随之后的游戏步增长；写入队列短暂受同库readonly事务调度限制，逐条检查可中止，不宣称零影响或跨标签捕获队列完整。

快照明确verified:false、completeness:not-evaluated，不包含opaque writer授权，不会接管旧writer、应用状态、压缩或自动打包。七表一致只证明事务视图，尚未证明依赖闭包、自包含附件或链截止前待写入输入齐备。

549项全套回归通过。build/p5-table-snapshot-001及game-table-snapshot-001三包真实独立启动通过；两回溯包真实IDB预算拒绝、预取消、真实Engine.play抢占、精确编码字节、后来新步不改旧快照以及新PID旧节点/SHA读取均通过；资源closed。identity-table-snapshot-20261116.json核对当前源码、唯一ZIP脚本、实际加载源与冷进程。
