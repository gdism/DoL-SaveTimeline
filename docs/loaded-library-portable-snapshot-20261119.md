# 独立归档存档库：完整运输快照分项

新增`prepareLoadedLibrarySnapshot(budgets)`、`verifyLoadedLibrarySnapshot(wire,budgets)`、`importLoadedLibrarySnapshot(wire,{wireSha256},budgets)`，均支持signal。格式ab2-loaded-library-v1记录环境、只读事务完成时冻结时间、全部原ZIP的规范base64编码、完整条目映射、编码量及recordSha256；另返回整段UTF-8 wireSha256供明确选择。SHA证明完整性，不是来源认证。

同一只读事务冻结archives/entries，游标逐项检查显式loadedSaveBudget数量/原ZIP及条目编码字节/时间。原包重新走严格ZIP/原记录/附件验证；所有已声明存档必须与全库条目逐一完全对应，不接受漏项、孤项、重复源或仅重封校验和的假清单。运输正文另外受调用者zipBudget.maxEntryBytes约束，无新增产品默认。

接收先验证全套、所有目标原包/条目，再在两表单事务统一追加；已有同值幂等、异值或孤项冲突全拒绝，提交前配额整批回滚；提交后取消或读回失败如实RECOVERY_PENDING。当前额外条目不删除，不应用游戏/配置/日志/链库，不写原生槽位。

## 实际验证

15关联/872全回归115文件通过。build/p5-loaded-library-001真实三包启动及独立backup-only接收、源/构建/ZIP/加载身份一致。

## 仍待

完整独立库已有可运输/精确接收基础，但还没加入统一全量ZIP及目标恢复前保护的共用收集，不能把这个单独wire当整套克隆包。独立当前保存/删除层、统一跨库回执/失败恢复、全部配置启停/首载连续状态成功后发布、最小玩家入口及整体实际验收仍待；完整原生UI后置，31+2/完整E09/58不缩减。当前仅在1原ZIP/7条的实际规模验证，多源大规模和进一步兼容未外推。
