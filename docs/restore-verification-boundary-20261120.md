# 恢复应用瞬间与原生后续渲染的边界

当前进度恢复原有的同步完整wire相等检查和同步失败补偿保持。成功回执新增`appliedSnapshotSha256`和`verificationPoint: synchronous-complete-session`，标明校验的是实际应用瞬间；异步写回执期间游戏不冻结，不能用稍后抓取的活动状态SHA来否定这个已发生事实。没有额外复制完整状态、清除starSeed、忽略未知差异或晚回滚玩家进度。

## 原失败原因与证据

原生weather/02-main的Weather.starSeed getter在缺值时写V.weatherObj；weather/03-canvas effects-sky.js的skyStarField.init异步读取它。game-restore-verification-boundary-002实际捕获自然发生的读取：getter调用前完整wire精确等于冻结目标，调用后完整wire精确等于本次差异actual，唯一变化为该字段；调用栈为Effect.init→Layer.init→async Promise.all。不是仅用成功回执或排除一个字段推断正确，也没有先热身准备。这次不需要诊断主动重放。

因此旧断言混淆同步应用与随后原生运行。修正测试：只允许已观察的原生getter完整before/after精确对照及唯一已审计写入；未知差异仍失败。若未自然出现，则诊断可在精确目标之后主动读取原生getter，严格验证其单字段写入，报告diagnosticReplayAfterReceipt，不冒称异步自然轨迹。

## 验证及限制

该特定阻断已定位；没有证据表明需要修改原生渲染或恢复目标。仍不能称整套跨设备克隆/第一版完成：统一跨库协调与持久回执/失败恢复、全部配置启停/首载连续状态成功后发布、待写日志收集、独立保存删除/最小玩家入口及整体独立环境续玩仍待。其他游戏异步副作用及更多来源兼容不外推。
