# 显式应用完整锚点及重建预算快照（2026-11-19）

回溯/组合包新增 `applyRuntimeTimelinePolicyConfiguration(record, options)`。只应用严格 schema1 自身游戏快照的 `settings.rewind.timelinePolicy`，使用已有 `configureTimelinePolicy` 修改接口及其会话/恢复守卫。独立备份包不提供该API。

完整格式/SHA/模块/游戏来源及版本先校验，等待期间环境/取消/处置/策略generation变化拒绝；即使策略改回原值也不应用旧选择。游戏/实时记录优先，未知协议拒绝，成功检查策略及generation恰好增加1。应用后故障或结果矛盾报告 `SETTINGS_APPLY_UNCONFIRMED`，不假称已回滚。

剩余：后台历史等组件的整套配置、统一跨库发布/保护/补偿、首载流程、完整E09及原58项最终验收；本分项不代表完整初版完成。
