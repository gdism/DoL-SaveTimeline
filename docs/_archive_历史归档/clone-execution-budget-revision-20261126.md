# 已有克隆操作的显式执行预算修订

新增reviseCloneWorkflowExecutionBudget(id,executionBudget,options)及flow.reviseExecutionBudget(budget)。只允许maxSteps/maxMs/idlePollMs三个执行项；源ZIP、parent保护、child恢复回执、policy与其他组件预算保留。没有自动run、reprepare或当前恢复。更新后phase pending，需要玩家另一次明确apply。

使用与run/reprepare相同的本地忙状态和同UUID WebLock；严格请求验证、模块/取消/环境/游戏优先检查、旧head CAS。只追加budget-revised事件，含旧新executionBudget与旧headSHA，保留原事件和child指针；同值是无写入幂等。提交后回读失败报告RECOVERY_PENDING与journalWritten真值。已state-verified完成操作拒绝修订。旧构建不认识新事件时会明确拒绝，不伪装向后兼容。

这补齐3c77b23时点“只有新操作能调执行预算”的缺口。普通configure仍不能覆盖已准备请求，也不因新默认重签旧操作；只有显式预算修订能产生这一小段变化。其他组件预算的已有操作修订、完整UI仍待，不宣称全部资源参数都能原位修改。

36关联及最后25核心复测通过：旧新预算/源parent/child/其余预算/事件前缀保持、修订不apply、后续成功不重放current、无效/完成/取消/销毁/忙时/配额拒绝、提交回读故障幂等、flow修改后仍等待确认。复用964全套，没有重复无关或15MB故障矩阵。

最终build/p6-clone-budget-revision-001、game-clone-budget-revision-001三包及真实新PID通过：current回执故障后新增游戏步，显式将测试执行预算从600秒改700秒（仅测试覆盖接口，不改已确认默认600秒），实际wire/源/parent/child不变；随后手动续接只发生原来1次current应用，旧事件/三配置/首载/4步/nativeC保留。真实新PID重验读到700秒且不replay进度。identity源码/包/实际加载一致，browser/server全关闭。

下一必要玩家入口/首载UI、已载入存档保存删除、包外C完整选择与不保留流程、其他组件预算修订和31+2/完整E09/58；第一版尚未完成。
