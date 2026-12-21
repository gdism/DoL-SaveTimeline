# 正常隐式主体的受保护C移除（不含附件）

新增 `removeCloneNativeOnlyNormalExtras(protectionId, selection, componentBudgets, options)`。这里的 native-only 是“正常隐式备份主体没有附件”，不涉及原生游戏槽位。整库 remove 仍禁用。

选择必须完整、显式、非空：`headerSha256`、`sourceArchiveSha256`、`extraRecords:'remove'`、`scope:'native-only-normal-backups'`、`backupIds`。最多4093个唯一UUID，规范化排序；来源同ID记录、未发布/固定/已带附件的正常记录拒绝，不自动解除固定或改附件状态。

每次重新回读并完整核验原ready保护，复用同次已核验解析结果，校验来源/目标/请求身份。预期 normal 元数据、完整正文和原 request 映射从保护包构造，不由当前管理页、旧观察结果或包自报完整标志决定。

## 执行与回执

1. 取得必须具备的同源排他 `AutoBackup2.NormalLibrary.dependencies` 锁；不排队、不暂停游戏或实时记录。对每个候选直接检查同ID附件库；任何物理侧链均拒绝，即使normal没有声明它。
2. 在正常库单个三表事务中核对全部选中 metadata、payload 及原 request。主键全表扫描重查共享正文引用；其他记录/未知引用存在时保留该payload，额外记录保持。任一行变化/缺失、请求改变或任一删除失败，整批事务回滚。
3. 同事务写入每个原请求的既有 `deletionReceipt`，防止旧保存请求复活；另在requests的 `clone-native-normal:<removalId>` 独立键中保存稳定批次回执。使用现有v1三表，不新增/升级数据库结构，也不将这些局部操作回执运输成游戏存档。
4. 提交后重新只读核对批次回执、每个原请求删除回执的摘要和全部选中记录缺席。原保护包始终保持；侧链和原生槽位没有删除操作。

批次ID绑定保护ID/头摘要/来源和目标ZIP摘要，以及排序后的原normal ID、原request、revision和正文身份。原请求回执保留实际删除尝试的时间及自身摘要；重试不伪造第一次删除时间。

若提交后发生取消、环境变化、失去owner或回读失败，明确 `RECOVERY_PENDING`，保留原保护和同事务回执。使用同一保护和选择手动重试：存在本人精确回执且选中normal仍缺席时，只核验、不重删；记录已重新出现则拒绝旧操作。没有自己的原子回执，不能仅凭缺席冒称完成。

操作开始后无法证明未写入的失败也保留pending及原因，不自动回滚较新的游戏进度。不声明跨Backup/Attachment数据库原子：附件只作排他协调下的最终依赖检查，正常三表的变更和回执才是原子事务。未知第三方绕过协议直接写库、完整真实多标签竞争仍未验证。

## 预算与范围

完整七组件预算和 `options.loadedArchiveBudget` 沿用既有显式接口。`options.removalBudget` 可改，模型默认200000次计量读取／256MiB累计编码内容／120秒；前置/提交后核验累计计量。各组件自身预算继续生效。达到预算只报告本次未完成，不扩大删除范围或截断选择。

结果报告本次 normal/payload 行移除量、是否已有回执、计量及预算。`stateApplied`、`nativeSlotsWritten`、`settingsApplied`、`allTargetExtrasRemoved`、`crossDatabaseAtomic`、`fullClone` 都为false，`attachmentsRemoved` 为0。

尚未实现：带附件的成对移除/其完整额外保护/跨库补偿与接续、玩家选择UI、批次回执查询入口、新PID续接及原保护正文的实际游戏恢复。本项不结清正常/附件整类C或完整克隆/E09。
