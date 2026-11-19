# 显式应用后台历史参数快照（2026-11-19）

回溯/组合包新增 `applyRuntimeHistoricalConfiguration(record, options)`，仅应用严格自身游戏runtime快照的 `settings.rewind.historical`；备份包无此API。已定100ms、5000位置/分页10、10000步及8×1024×1024字符等默认不改变，所有原修改接口保留。

该入口只改参数，调用前自动历史必须已暂停、所属背景已释放；否则明确OPERATION_BUSY，不擅自取消或释放任务。通过现有显式控制接口处理任务后可再次调用。参数应用不采用快照automaticHistorical/automaticRecording启停标记，不启动背景提取，不停止实时记录。整套配置/启动状态的协调发布仍待。

校验完整格式/SHA、模块/游戏来源与版本；等待期间原节奏代数、参数/阶段/owner/环境变化、取消/处置均拒绝。游戏和实时优先，操作会话/恢复待定守卫保留。同步应用原参数和pacing setter后核验参数、pacing代数、owner和仍未启用背景；中途发生效果但未完成时报告SETTINGS_APPLY_UNCONFIRMED，不虚假回滚。

成功仅声明 `historicalParametersApplied:true`、`scope:historical-parameters-only`；整套设置/其他组件/游戏/持久库/完整克隆均false。操作元数据进入原最小日志，不记录存档正文。

51/51关联测试通过；新增5项使用真实historical startup/pacing组件，覆盖冻结/null、无提取IO/无定时器、启用或背景未释放的拒绝、owner/节奏/环境/取消/并发/优先与中途失败效果。实际三包 `game-runtime-historical-apply-001` 均通过：保存/读取原配置选择、完整参数及帧数/文本预算修改接口、null、坏SHA/取消、启用状态不被擅改、其他设置与游戏不变，最后恢复用户默认；参数应用后仍未启动提取。完整回归818/818、105文件、0失败，输出 `runtime-historical-regression-001-20261119.txt`。

完整跨库保护/补偿克隆、启停协调、首载流程、完整E09与原58项仍未完成。
