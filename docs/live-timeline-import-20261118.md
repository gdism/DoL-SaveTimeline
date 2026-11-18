# 当前全回溯库原子导入

P5/C06分项。rewind-only与combined提供importLiveTimelineArchive(wire,budgets,{collisionPolicy:'reject-different'},options)。五组预算在首次异步前复制；重新完整离线审计当前库、解压与原生类型校验后，复用现有七表单事务精确追加，随后独立readonly逐条回读。已存在完全相同记录可幂等复用，不同记录一律拒绝并整批回滚。没有导入旧writer私有能力、接管当前记录源或应用正常存档/配置/槽位；没有覆盖或淘汰策略。

与旧importTimelineFromNormalArchive共用控制边界：当前环境/原来源不变、游戏/实时空闲、没有受保护修改或恢复待处理；预取消/销毁/改变来源拒绝。提交后取消或回读失败报告RECOVERY_PENDING、committed和实际recordsAdded/persistentDataWritten，不把已经提交冒称回滚。此接口仅导入历史数据；全量跨库保护/补偿协调仍待，不直接用于首载成功发布。

验证43关联和778全套/96文件通过。build/p5-live-import-001、game-live-import-001三包实际通过，identity-live-import-20261118.json核验source/bundle/ZIP/loaded一致；全部browser/server closed。两个含回溯包分别在删除隔离原Timeline后种末表冲突，确认前六表0记录、末表只留原冲突行；移除冲突测试库后精确导入70条记录，重复0新增，3个分支头和全部头原生窗口重建成功，当前游戏状态不变。不外推新PID、跨环境、实际恢复继续或完整E09。

新增tests/live-timeline-import.test.cjs覆盖坏输入/缺策略/getter/预取消/配额/异步取消/环境或来源围栏/销毁/忙/提交后取消与回读失败/末表冲突。真实IDB事务证据来自浏览器，不用内存fixture冒充。

下一：v8混合包所选正常主体保护准备的liveTimelineBudgets传递、配置成功后应用/持久化及整套跨库克隆；首载与31+2/58/完整E09仍未结项。旧单份附件导入不重做。
