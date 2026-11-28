# 正常隐式库和附件库的短写入协调

新增内部 `withNormalLibraryAccess`，两个库使用同一同源 Web Lock：`AutoBackup2.NormalLibrary.dependencies`。库本身跨游戏 namespace 共用，锁也不按游戏名称拆分。

正常库 stage/publish/元数据 CAS/普通删除/精确单份及批次导入，以及附件 append-once insert，在数据库打开之前获取 shared 锁，直到本次事务 commit/abort 结算。`ifAvailable:true`，拿不到就立即报告 `OPERATION_BUSY`；不排队等待、不锁住游戏，不把自动重试加入旧手动流程。原 CAS、摘要、回读、不可变性及原子批次规则保持。

只读操作不等待写锁；原有只读接口的空库初始化行为也保持，本次没有重写全部旧读取语义。新 C 核对仍使用自己的不创建库只读驱动。普通功能在无 Web Locks 时兼容旧行为；未来 destructive 路径必须使用 exclusive 且要求锁能力，不允许无锁回退。当前没有开放正常/附件的 C 删除接口，不能用这个辅助函数宣称跨库原子。

开库可能先因 blocked 拒绝，随后在外部连接关闭后收到迟到升级事件。两驱动补充 blocked 护栏：迟到 `onupgradeneeded` 中止升级，不在短锁释放后创建表结构；迟到成功连接按原规则关闭。保持原失败，不隐式重试开库。

## 验证

- 相关 68 项通过，包括 6 项锁专项：同一全局锁/非排队、旧普通 fallback/排他缺能力拒绝、7 条写驱动路径零开库拒绝、读不拿写锁、异步事务寿命/失败保持、blocked 后迟到升级零建表中止。
- `test-normal-library-late-open-red-20261128.txt` 保留修复前创建 3 张表的负向复现。`test-normal-library-access-20261128-001.txt` 的失败来自用空导入批次测试锁；空批次正确先拒绝，后改为合法最小主键批次，不放宽产品输入校验。
- 实机001错误要求 Backup 数据库不存在；默认历史盘点可能已创建空库。改为检查库中无记录、锁持有期间读取仍可用，不清空或删除库来制造通过。
- `build/p6-normal-library-access-001` / `game-normal-library-access-002`：正常保存被排他锁拒绝且无记录新增，冻结手动请求保留；期间游戏前进一步，实时 captured/verified 精确增加 1/1；释放后同请求人工重试成功。附件持锁拒写且未创建附件库；释放后同线文本保存、完成及完整读回成功，当前会话及原生槽位保持。三包启动和全部关闭通过，预护栏身份见 `identity-normal-library-access-pre-fence-20261128.json`。
- 带护栏 `build/p6-normal-library-access-002` / `game-normal-library-access-003` 同一实际场景通过；最终完整1166/1166（140664ms），`identity-normal-library-access-20261128.json` 三包源码/ZIP/实际加载一致及全部关闭通过。迟到升级异常由负向单测验证，实机不冒称已制造该时序。

尚未验证真实多标签互斥矩阵/长期压力/第三方未知直写。未实现成对跨库受保护移除、原子回执、失败补偿、手动续接或相应 UI；未来排他执行还要重验实时依赖与各行 CAS，不能直接消费旧观察结果。
