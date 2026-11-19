# 自动记录与后台历史的显式开关应用

含回溯包新增applyRuntimeAutomaticConfiguration(record, options)，只从严格校验且同环境的rewind运行快照取automaticRecording/automaticHistorical两个布尔值。没有新默认数值，不动historical参数、policy/cache/logging，也不持久采用配置或发布首载连续状态。

在异步校验前后核对环境/owner/配置、游戏和实时优先级、保护状态；所有owned队列的待保存、在途、尚未初始化和等待回执计数必须为0，后台无在途。inspectOwnedWork只看元数据，包括当前控制器外的旧暂停队列，不读取正文。忙时拒绝而非为切换丢弃/取消输入。

明确应用关闭后，重新应用开启可重建已取消的自动启动器；旧captured输入已全部验证才允许关闭，旧记录及持久节点保留。后台取消/释放保留参数和已写历史；开关部分失败如实SETTINGS_APPLY_UNCONFIRMED，不声称整组配置完成。操作日志携带启停结果原始事实。实际自动源恢复为新观察来源，不凭同值猜接旧writer权限。

4项定向测试（多种失败分支）及899项全回归118文件通过。build/p5-runtime-automatic-001、game-runtime-automatic-003三包源码/ZIP/加载一致：仅备份无该功能；仅回溯及组合实际关→显式再开、5捕获5校验/新节点持久、旧节点完全相等、其他参数/游戏不变，随后待写输入时关闭被拒绝。全部browser/server关闭。

保留失败001（自有Chrome随机调试端口6665被Node fetch拒绝，helper未执行）、002（测试初始等待误拒仅回溯包既有implicit provider缺口，动作未执行）。003仅容许独立回溯包精确已知缺口且后台不再在途/处理；未知缺口、组合包同错仍拒绝。该缺口继续如实报告，不称历史全集覆盖。
