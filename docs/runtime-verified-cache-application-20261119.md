# 显式应用已校验缓存配置（2026-11-19）

已实现 `AutoBackup2Rewind.applyRuntimeVerifiedCacheConfiguration(record, options)`；组合包同样提供，独立备份包不提供。输入为现有 `captureRuntimeConfiguration` / `readRuntimeConfiguration` 返回的严格 schema1 快照。此分项只应用 `settings.rewind.verifiedCache`，不是整套设置应用或完整克隆。

## 行为与边界

- 校验完整格式与SHA、回溯模块、游戏来源和游戏/引擎版本；哈希等待期间取消、处置、环境或缓存配置变化均拒绝旧选择。游戏/实时记录优先，未知优先协议拒绝；现有setter继续检查操作会话与恢复待定。
- 只释放已校验、可从持久库重建的缓存。持久历史、待保存步骤、游戏和其他设置不由该入口修改；不自动应用、保存配置或启用历史提取。日志仍可按既有规则独立写入组件操作元数据。
- 成功报告 `verifiedCacheApplied:true`、`scope:verified-cache-only`，`settingsApplied/rewindSettingsApplied/loggingApplied/stateApplied/persistentDataWritten/fullClone:false`。失败前未应用时明确false；回调已发生效果但报告不一致或抛错时报告 `SETTINGS_APPLY_UNCONFIRMED`，不假称缓存释放已回滚。

## 验证

20/20关联测试通过；其中新增5项覆盖可变入参冻结、反序键语义、null、坏SHA/getter、来源/模块/取消、校验期间变化/并发、游戏与实时优先、失败效果如实报告。首轮跨VM原型比较的测试失败已修正，操作日志保留。

三包实际游戏 `game-runtime-cache-apply-001` 通过。回溯/组合包各自确认：显式保存和读取选择后应用1条/1字节，缓存释放后实际持久重建相同节点SHA；选中的null保持禁用；取消和坏SHA不应用；恢复原默认后重新命中缓存；其他设置及原生游戏状态不变；组件审计实际落盘。独立备份包无此API。全部浏览器/服务已关闭，仅复用本任务3个测试profile。

整套配置/连续状态、跨库克隆发布与补偿、完整E09和58项最终验收仍未完成。本分项不宣称这些目标已完成。
