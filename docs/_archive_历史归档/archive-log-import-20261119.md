# 全声明操作日志原子导入（2026-11-19）

备份/组合包新增 `importRuntimeLogsFromArchive(bytes, {archiveSha256}, zipBudget, options)`，将严格验证包内全部模块日志的原events一次事务精确追加到AutoBackup2.RuntimeLog。沿用合计20000条/16 MiB准入接口（options.logBudget可缩小），超限不截断。无日志的有效包是已核验空组件，不创建日志库。

原event ID/时间/模块/环境/details保留；历史详情是纯数据不执行。两个模块之间也检查重复ID。所有目标先比对，完全相同幂等，任意同ID不同内容整批拒绝；不改目标额外日志。events单事务末项失败全回滚，正常自动写入仍由原logger负责。

**当前环境ledger保持本地值**：不调用会重新生成环境过渡的append接口，不把源浏览器当当前环境，不造环境变化事件。源历史环境记录保留为历史event。待写日志详情不在原导出中，返回pendingLogsIncluded:false及各模块源捕获时的待写数量，不虚构补齐。

提交后取消或回读不确认报告RECOVERY_PENDING，保留真实新增event ID回执；不会假称未写入或自动删除。成功仅all-declared-operation-log-events/logBatchAtomic，不应用游戏、配置、槽位或连续状态，fullClone:false。DOMException数字code映射为已知LOG_IMPORT_FAILED，原cause保留；最小运行审计只记录计数/范围/提交标量。

最终构建build/p5-log-import-002；最终实际game-archive-log-import-003及三包startup-001。源/构建/ZIP/加载身份见P4/identity-archive-log-import-20261119.json及identity-archive-log-startup-20261119.json。关联/回归输出archive-log-import-associated-002-20261119.txt和archive-log-import-regression-002-20261119.txt。

失败保留：实际001测试helper多层newline转义语法错误，修测试分行为String.fromCharCode(10)后002通过；后复核数字DOMException错误码，修产品并新增故障断言后重建002，实际003及完整回归002再次通过。不用旧build冒充最终源码加载。

仍需统一跨库保护/发布、槽位/配置连续状态整合及非空全集独立浏览器实际恢复后续玩；此为必要参与者，不代表完整克隆完成。
