# 跨库克隆前的目标保护副本（分项）

接口：`prepareCloneImportProtection(bytes,{archiveSha256},budgets,options)` 与 `readCloneImportProtection(operationId,budgets,options)`。五组 ZIP、附件、当前全库、日志、存储预算均显式提供并保留修改接口，无新增产品默认。

在任何克隆应用前，冻结源ZIP，按共用内容清单收集目标当前可支持内容，另保存含活动覆盖层/PRNG的精确完整会话。源包、目标保护ZIP、精确会话及逐项SHA以不可变artifact保存到AutoBackup2.CloneRecovery v1；artifact和staged job同事务，读回逐项校验后CAS发布ready，再次读回。末项失败整笔回滚；提交后取消/校验失败返回RECOVERY_PENDING及真实operationId，不能假称已回滚或ready。原目标正常库、槽位、回溯、设置、游戏均不应用或删除。

只读重读会重新验证格式、环境、预算、两个ZIP、会话及所有摘要，不把staged自动提升为ready。SHA用于完整性，不是来源认证或写入授权；本分项sourceCloneAdmitted:false/fullClone:false。现有持久日志已保护，待写日志详情未纳入，明确pendingLogDetailsProtected:false。缺回溯provider或其他必需支持则拒绝，不把缺件当空库。

失败001保留：历史提取未完成时重复打包遇NODE_UNAVAILABLE。002明确等自有有限历史夹具从inventory/extraction变为complete后验证，不能外推与后台历史初始化并发的保护调度已完成；严格链校验未放宽。该并发准备调度、源全量覆盖准入、槽位/配置/连续状态参与者、统一跨库应用及补偿/恢复后续玩仍待。跨设备完整克隆未完成。
