# 正常备份与已存冻结附件的受保护成对移除

新增 `removeCloneNormalPairExtras(protectionId, selection, componentBudgets, options)`。选择严格为 `headerSha256`、`sourceArchiveSha256`、`extraRecords:'remove'`、`scope:'normal-backup-pairs'` 和非空唯一 `backupIds`。仅接纳原ready保护包中完整成对、未固定、已发布且不属于来源的normal。原生槽位和当前游戏不写；整库remove仍禁用。

## 保护与执行

每次重新回读/完整核验原ready保护，正常元数据、完整正常正文、原request映射、immutable存储记录及冻结链字节必须由原保护得到，并严格对应normal的attachmentRef。未声明或未发布的暂存附件、缺原件、固定或已变化内容不自动转成支持范围。

1. 附件阶段取得必须具备的normal依赖排他锁，先检查精确原side行或本人旧回执。删除前读当前正常库原子快照：已知结构、真实主键、metadata SHA、全部选中正文和原request都核对；未知当前依赖拒绝，不把它当无引用。普通normal/side写事务使用共享短锁，无长排队或游戏暂停。
2. 在附件库同一事务内删除选中side行并保存自己的side批次回执。第二条删除失败会整批回滚，不先写一个假的成功回执。
3. 正常库重新取得排他锁，复查side确实缺席、全部选中normal/payload/request CAS及当前共享引用，在正常三表事务内删除normal、仅释放无其他已知引用的payload、写旧request删除tombstone和group回执。
4. 再读两库，核验两个精确回执、各自全部缺席及原request tombstone摘要。只有这些完成才返回verified。

**两库不是一个事务。** 附件已提交、normal未提交时报告pending，原保护保持；相同保护和选择的人工续接先验证side旧回执，跳过已完成删除，再处理normal。提交后读回失败同样不能虚报完成，人工重试可只核验、两库零delete/put/add。正常记录或侧链重新出现，旧回执拒绝再次删除，即使内容完全相同。

因未知/已变化记录阻断时，不自动把旧状态覆盖回去，也不回滚较新的游戏进度。用户可保留原件及两类回执排查；完整自动补偿/玩家人工修复流程仍需后续整合。

## 兼容与局部回执

保留 `AutoBackup2.TimelineAttachments` **v1单表**、UUID存储记录及原wire，普通读/append契约保持。旧备份包和回溯包都会独立读取同一个库且旧reader使用open(name,1)，因此撤回未运行的v2提案，避免混合包版本的VersionError。

side回执以 `clone-side-removal:<removalId>` 保留键放在同表，行格式与正常附件分开；普通UUID不会碰撞。normal回执复用现有requests中的独立批次键，group格式与native-only域分开，原native-only回执兼容。两类都是局部操作证据，当前按normal UUID读取的备份运输不把回执当游戏附件。未来全附件物理扫描须显式区分已知回执行，未知格式不能静默丢弃。

group ID绑定原保护/来源/目标SHA及排序后的normal、request、revision、正文和side记录/wire身份；side回执再绑定group receipt SHA。无需改写原wire或原保护ZIP，不引入跨正常存档差分依赖。

## 预算与验证

沿用完整七组件预算和loadedArchiveBudget。新增可改的removalBudget模型默认200000计量读取、256MiB累计编码内容、300秒（包含保护读取、预检及两阶段/核验）；每组件旧预算仍生效。这不是实际JS堆上限，不承诺最大档全部通过。

6项服务专项及相关41项通过；memory阶段测试覆盖中断/取消/拒绝/手动续接，不冒充真实跨库事务。实际001在保护准备暴露既有多附件预算对象别名，未发生删除：收集器现对每条side预算独立复制，严格共享/循环检查保持；红/绿复现及相关33项通过。`build/p6-normal-pair-extras-002` / `game-normal-pair-extras-002` 实际通过：未知当前D两库0写拒绝；side第2删除故障整批回滚；normal第2删除故障在side已提交后整批回滚；人工仅续normal后回读故障，再人工两库0写核验。共享D完整normal+side、原保护2完整pair、current/native/队列保持；同一side显式重新导入后旧选择0写拒绝。v1单表验证通过。最终完整1182/1182（184971ms），`identity-normal-pair-extras-20261128.json` 三包source/ZIP/实际加载一致及全部关闭通过。最新为热路径，不把此前native-only冷验证外推为pair冷验证。

未完成：unbound/独立暂存全范围额外保护与移除、玩家确认/回执列表、真实多标签竞争矩阵、更多失败修复和新PID成对续接；完整31+2/E09不以本项结清。
