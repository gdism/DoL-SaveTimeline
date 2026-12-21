# 回溯七表的受保护依赖检查

`inspectCloneTimelineExtras(protectionId, componentBudgets, options)` 是显式只读API。先重新核验就绪保护、来源/目标ZIP及共用完整内容绑定，再取得当前回溯模块提供的全库。逐份解压并核对封装摘要、环境、清单/录制截止时间；复用原有 frozen 完整审核检查三份七表及当前全部owned队列前沿，不信任“已校验”自报字段。

来源包含的ID、保护后新增或变化的当前行、全部当前队列，以及尚未确认关闭的writer是保留起点。沿父分支、分叉节点、完整分支节点/writer、节点父链/完整锚点、正文、校验记录和原生上下文，保留所有传递依赖。保留一个分支会保留它所有节点，避免删出序号缺口；删除标记或状态字段不用于猜测另一个标签页已停止。writer的active状态不证明正在活动，也不证明可以删除，因此保守保留。

逐表区分 eligible（仅可进入下一执行检查）、retainedDependency、targetChanged、alreadyAbsent；只返回ID、摘要及保留理由，不返回正文/写入能力。没有移除授权，不暂停实时记录，不恢复当前进度。当前快照和最终执行时刻不同，跨库观察非原子；真正移除仍需实时队列/跨标签协调、当前行CAS及原子回执，尚未接入。

`options.loadedArchiveBudget` 继续必需；可改 `options.timelineDependencyBudget = {snapshot,audit,frontier,graph:{maxEdges}}`。模型选择：snapshot/audit/frontier默认独立复制live参数数值，snapshot条数/字节与audit次数/正文/耗时按三份累计；图边暂定1000000条，可改，上限10000000。整次尝试另受storage.maxMs约束。这些限制不是历史保留上限或实际JS堆上限。超限、未声明、损坏或同ID冲突拒绝整份报告，不返回部分结果冒充完整。

离线9项新测试及与frozen/inventory合计32项通过，覆盖孤立已关闭C、未关writer、跨分支空fork、队列、当前变化、损坏旧正文/上下文、来源冲突、累计预算、取消/忙/owner，以及保护封装与预算无共享引用。实际 `game-timeline-extra-plan-001` 通过：保护后推进1步，发现变化分支并保留原6个C节点及全部依赖，核验1个owned队列、80条依赖边、离线审核读取390次/正文5197997字节；当前完整wire、捕获/校验计数和原生槽不变。三包身份与全部关闭见 `identity-timeline-extra-plan-20261128.json`。这是限定小规模只读核对，不是七表移除或长期规模验收。
