# 已载入可变槽位 C 的受保护正文移除

显式接口 `removeCloneLoadedSlotExtras(protectionId, selection, budgets, options)`，selection 必须给出保护头和来源 ZIP 摘要、`extraRecords:'remove'`、`scope:'loaded-slots'`。不会自动执行，不启用全局 C 移除选项。

每次重核既有完整保护及原件，再要求两侧都明确声明 v2 可变槽位。同 ID 不同内容另行拒绝，来源未声明不作空库。只处理目标冻结槽位中来源没有的 ID；冻结后新槽位、来源槽位和其他 C 类型保留。

沿用有效的 deleted 槽位格式，清除 nativeText 和 session，保留原件来源关系和防重现标记；已删除标记保持。原 C 完整正文仍在不可变目标保护 ZIP 中。此范围是可变槽位正文移除，不能冒称整个 C 或所有元数据都删除。

删除标记的时点和摘要固定在独立小回执 `AutoBackup2.CloneLoadedExtraRemoval`，不改变槽位格式或数据库版本。一个 LoadedSlots 事务先核对全部原行，再写入；任意行改变、消失或已重建，都拒绝整个批次。人工重试识别同一操作确定的标记，只核验不再改写；已经核验完成的旧操作仅作只读复核，拒绝较新存档。没有跨数据库原子承诺。

复用显式 workingSlotBudget 的条数、累计编码字节和耗时接口。提交后取消、回执故障或回读失败明确保留 pending/原保护/原回执，等待人工重试，不自动回滚当前进度或重做恢复。

定向 16/16 和完整回归 1100/1100 通过。build/p6-clone-loaded-extras-001、game-clone-loaded-extras-001 实际验证：第二 put 故障整批回滚；正文已写后回执 quota；人工重试改写 0 行；较新 C1 拒绝旧操作；冻结后 D 和原生槽保持。随后从未改保护包读出原 C 完整会话，先保护较新当前，再实际恢复原 C，续玩四步全部捕获/校验。三包源码、ZIP、加载及关闭身份见 identity-clone-loaded-extras-20261127.json。尚未验证该移除操作自身的新 PID 接续、最大规模及其他参与者 C 移除。
