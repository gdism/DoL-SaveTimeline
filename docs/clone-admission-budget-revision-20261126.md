# 已存操作准入预算显式修订（2026-11-26）

reviseCloneWorkflowAdmissionBudget(operationId, patch)及控制器reviseAdmissionBudget一次只接收完整的一组zipBudget/runtimeLogBudget/loadedSaveBudget/loadedArchiveBudget/storageBudget；无默认选择、不接受来源或policy。技术上限不变，getter/未知/缺字段/越界拒绝；入异步前冻结。与run共用WebLock/CAS，先只读重验原保护/源完整current固定SHA，再追加admission-budget-revised事件，保留旧预算/旧headSHA和全部原事件、parent/child/来源，转pending但不运行、不重准备、不应用配置或进度。已完成操作拒绝，重复同值幂等不追加。提交前故障保旧头，提交后回读失败RECOVERY_PENDING如实保留元数据写入；控制器只在核验回执后更新独立预算副本。inspect提供admissionBudgets复制视图。

47关联及1018/1018全回归通过（P4/tests-clone-admission-revision-20261126-003.txt与regression-clone-admission-revision-20261126-001.txt）；早期1项断言把未知写后结果误预期为确定拒绝，已修成pending/cause，未降低产品保护。build/p6-clone-admission-revision-001及game-clone-admission-revision-001三包/真实新PID热冷通过，identity-clone-admission-revision-20261126.json核对源码/build/ZIP/加载与全关闭。实际current成功而回执故障后，显式原包核验改16层/256MiB/120秒（实验覆盖，默认8层不变），wire/parent/child/源/旧事件保持；再人工续接只1次current，冷16层仍在，4步/配置首载/原生C保持。此前8层/256MiB/120秒默认随本构建集成。

本项仅API和操作控制器，玩家五组修订表单尚未接；附件/全库完整预算修订尚待。独立可变保存删除及完整运输、C不保留、其他未决预算、完整E09/31+2/58仍待，第一版未完成。手动旧ZIP独立项暂不实施。
