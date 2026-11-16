# 仅备份包的真实最小运行日志

2026-11-16晚间持续轮第4项。backup API新增enableRuntimeDiagnostics、recordRuntimeSnapshot、inspectRuntimeDiagnostics、flushRuntimeDiagnostics、prepareRuntimeLogJSONL、readRuntimeLogPage，与rewind复用原有有界诊断收集器/同一个日志库，scope按backup|namespace和rewind|namespace分开。模块只允许backup/rewind，旧rewind记录/格式/环境变化/默认导出双预算兼容；不初始化回溯writer或Timeline库。Logger创建/读取不启用记录；本项仍显式enable/flush/download，Q6最新确认默认启用已登记，缓冲/节奏/写满尚待逐条确认后接启动。

启用后对服务层save、附件完成、read、首载记录读写、查询/固定/删除、mod采集、全包检查/准备、正常导出准备/下载/释放记录开始/结果关联与白名单元数据；无request、存档正文、变量或错误正文。历史provider频繁只读分页不因此全量记事件，未宣称全部游戏/界面/恢复路径都有审计。同步下载/释放仍同步，不跨await破坏用户手势。原业务返回/错误保持，诊断满/写失败只显示诊断问题，不阻塞或取消游戏记录，待写原事件ID不淘汰。刷写/导出检查游戏、实时优先级和在途备份；未知优先级让行。

v2单份runtimeLog可携带两种已知模块之一，scope决定logs/backup或logs/rewind的正文/说明路径；检查不信来源自报，SHA/namespace/每条日志/模块路径逐层验证，重签名移错路径仍拒绝。当前一次runtimeLog只带一个模块；组合包同时携带两个模块仍待下一项，不能冒称全部日志。只读检查不写日志库或恢复配置。

99项关联通过（backup-diagnostics-tests-003-20261116.txt），全套695项/83文件（backup-diagnostics-regression-002-20261116.txt）。build/p5-backup-diagnostics-002；game-backup-diagnostics-jsonl-004三包/三组新PIDpassed/closed：backup-only13条真实持久日志，真实健康当前.save保存/成功读/缺失读结果、真实日志事务abort原event重试、2次环境变化、冷进程同13条记录且不自动采用旧buffer预算，不创建Timeline、游戏不变；原rewind/组合的只读快照/坏来源/漏索引/取消及冷读取仍通过。

game-backup-diagnostics-archive-001三包passed/closed，backup-only现在使用真实日志而非Owned运输夹具，组合继续验证rewind真实日志，实际ZIP落盘/产品inspect/独立JSZip CRC和全部entrySHA/日志摘要通过。identity-backup-diagnostics-jsonl和archive-20261116.json均三包源码/bundle/ZIP/loaded verified。

失败保留：tests-001扩展descriptor路径赋值遗漏导致3项原v2被拒绝，已修；实际jsonl-001测试假定槽位存在，002错传current不允许的sourceSlotRef:null，均仅修测试；003暴露真实collect来源仍硬编码rewind，修正产品按已知module+namespace绑定并新构建002/full回归再004通过。不隐藏或覆盖失败，不降低原校验。

下一同包双模块日志及累计预算、全部回溯附件/完整配置与受保护跨库克隆/首载；31+2、完整E09及58项最终验收未完成。未安装/发布、不扩大清理/原游戏写入。
