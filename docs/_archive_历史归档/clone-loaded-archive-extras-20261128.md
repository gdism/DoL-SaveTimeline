# 受保护的C原ZIP整组移除

接口 `removeCloneLoadedArchiveExtras(protectionId, selection, componentBudgets, options)`；selection精确为：

```js
{headerSha256, sourceArchiveSha256, extraRecords:'remove',
 scope:'loaded-original-archives', archiveSha256s:[/* 目标保护中的原包SHA-256 */]}
```

七组组件预算完整提供，`options.loadedArchiveBudget` 必需；条数、字节和尝试耗时沿用可改的 `loadedSaveBudget`，当前槽位读取沿用 `workingSlotBudget`。只接受保护包中完整的目标独有ZIP整组，来源内嵌原包及来源外层ZIP本身拒绝选择。原件SHA及完整映射从重新校验的完整保护取出，不接受调用者自报正文或“已经问过/已经保护”字段。

持有跨命名空间排他依赖锁后，重新读取并验证当前槽位。任何保存或删除标记的origin仍引用某候选整组，就拒绝整批；新增/变化的映射、变化/缺失的原包也拒绝。普通保存/导入持有共享锁并重验origin，排他操作期间明确忙，不长期排队挡游戏。

`LoadedSaves` 仅首次显式移除时从v1升级v2，增加 `removals` 表；原 `archives`/`entries` 不重写，正常接口兼容两版。普通读取不会因此升级。删除候选全部映射、原ZIP与写入绑定保护及冻结选择的回执，属于同一IDB事务：中途失败全回滚。schema升级本身是另一事务，`schemaChanged`单独报告，不能冒称所有跨库原子。

之后回读同一回执及全部候选缺席。提交后取消/失联明确 `RECOVERY_PENDING`，玩家显式重试时，有旧回执只允许确认缺席；若相同ZIP后来重新导入，也拒绝旧操作重删。没有自己的原子回执而原件已缺失，同样拒绝，不猜测过去已完成。局部回执不属于游戏状态运输内容；后台完整保护ZIP保持不可变。

此分项不移除仍被引用的C，不处理正常隐式库/不可变附件/回溯七表，也不恢复当前进度、修改配置或原生槽位。全局remove继续禁用。玩家独立确认入口另接；该API不会自动运行。
