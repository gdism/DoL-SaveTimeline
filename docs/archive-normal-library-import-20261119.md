# 全部声明隐式记录的正常库原子导入（2026-11-19）

备份/组合包新增 `importAllImplicitRecordsFromArchive(bytes, {archiveSha256}, zipBudget, options)`。用于统一克隆导入的正常库参与者：一次处理严格校验包中全部声明的implicit正文/原metadata，不是调用单份导入的循环。无implicit的有效包返回已核验空组件，不创建正常库；旧包缺任一原metadata明确拒绝，不造时间/固定状态。

全部backups/payloads/requests目标在一个readwrite事务内先检查，随后一次排入全部新行。每份必须全不存在或三行完全相同；部分目标、删除request墓碑及任何差异拒绝整个事务。源重复backup/payload/request身份明确拒绝，不猜测未知共享行。已有完整相同记录可与新记录混合；不覆盖旧值、不删除额外记录。末次add抛错或底层事务失败回滚本批全部写入。

stored-verified正常记录要求包内原不可变侧附件和真实已暂存侧库行一致，来源/时间/绑定及侧库在正常提交前后核验；不会自行补链或发布Timeline。正常库与侧库不是同一事务，仍需整体克隆协调。完整包/来源版本/游戏和实时优先/取消守卫保留。

提交后取消、回读或附件依赖检查失败报告RECOVERY_PENDING，保留真实新增ID与计数回执，不假称没有写入或自动回滚。成功仅声明all-declared-implicit-records/normalLibraryAtomic；不应用游戏、配置、槽位或连续状态，fullClone:false。最小日志只记原子范围及计数标量，不记录正文。

失败保留：001关联空组件夹具缺mod collector，改用真实当前正文包；consumer-001运行器误将cold检查置于初始导入之前，002仅修测试顺序后通过。产品未放宽。

下一步继续统一跨库保护/发布协调及缺少的槽位、日志、配置/连续状态发布能力，使用非空合集在独立浏览器实际恢复后续玩。不是完整跨设备克隆或31+2验收。
