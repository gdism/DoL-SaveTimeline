# 完整current应用前的持久父子计划（分项）

prepareCloneSessionApplication(parentProtectionId,budgets,options)严格读取ready完整目标保护和SHA绑定的完整源current，创建独立完整恢复child准备，然后把parent ID/header SHA、source ZIP SHA/current SHA、child ID/safety SHA及环境/时间保存在独立AutoBackup2.CloneWorkflow。使用原CAS/只追加两表driver的显式workflow DB kind，现有CloneApplication数据阶段布局不变；不可变revision 0计划，写后全字段及SHA回读，随后才返回已准备操作。准备接口不自动应用游戏；仍需显式applySessionRestore。

inspectCloneSessionApplication(childId)重新校验计划及真实child恢复回执绑定，报告childPhase；currentStateRevalidated:false明确表示不重新比较活动游戏状态，wholeCloneComplete:false不表示整套克隆完成。应用前K2/source变化、取消及owner保护继续由原恢复服务执行，不自动重试或晚回滚。

失败只释放可用的内存准备句柄，原完整安全副本和已经提交的计划保留。写后核验不确定报告RECOVERY_PENDING及planWritten，不删除失败证据。不是完整跨库执行journal，也不能仅靠此计划在重启后重新应用一个旧准备；重启inspect是只读证据。

10项关联（3项新计划+7项已有配置）通过，覆盖源/child target/safety拒绝、配额、写后回读损坏及child回执变化；复用932/124全回归基准。实际build/p6-clone-plan-001/game-clone-plan-target-001使用固定三个池和已验证源包，三包及组合实际准备→绑定落盘→显式恢复→原行/有效配置/共享容量接收→4步、新PID读取原parent/child计划和成功回执→再次实际恢复/4步及旧路径全部通过，原生C不变；identity-clone-plan-20261120.json核对三包源码/ZIP/实际加载一致，全部browser/server关闭。

剩余统一data/current/config/continuity成功发布、失败恢复/继续、首载旧包缺记录不补问的实际语义运输、必要玩家入口、包外C选择及独立整体克隆验收；31+2/完整E09/58保留，第一版未完。
