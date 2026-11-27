# 已有操作附件与全库预算修订（2026-11-27）

reviseCloneWorkflowAdmissionBudget和transfer.reviseAdmissionBudget增加完整attachmentBudgets/liveTimelineBudgets组；一次仅一组、全部子组/字段显式，严格匹配实际附件六组与live五组技术上限，不补未确认默认，不接受部分patch。复用原同锁/CAS、源与保护完整重验、追加旧新预算和headSHA；保留原来源/parent/child/旧事件，不run、不重准备、不应用进度或设置。控制器仅精确核验回执后发布独立预算副本。

51关联通过，包括两组冻结/绑定/旧事件/重复、嵌套缺项/未知/非法/getter与控制器副本。001失败为fixture把Node外域对象注入vm，原型拒绝正确；改域内构造后002成功，非法路径也在域内验证，不放宽产品保护。证据P4/tests-chain-admission-revision-20261127-002.txt。玩家组件表单及浏览器整合随后实现，1054上轮基准不当本项实测。C不保留/完整E09及31+2/58仍待，第一版未完成。
