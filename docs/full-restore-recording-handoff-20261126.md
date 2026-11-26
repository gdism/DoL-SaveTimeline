## 问题及更正

独立见证game-full-restore-count-witness-001实证：backup通用完整会话恢复成功后，真实推进4步，累计新捕获/校验均0，控制器停在protected。旧累计captured==verified和旧节点可读只证明已捕获的旧数据，没有证明新步记录。此前范围报告中的“继续游戏四步”与“新四步已录”必须区分；独立槽位保存/运输/精确完整保护应用的结论不变。

## 修改

同文档operation-coordinator提供局部owner绑定的同步完整恢复观察。只有内部调用明确标明完整恢复且同步应用结果为applied时，在第一次异步回执等待前通知；普通/拒绝/补偿结果不触发。通知发生时最终状态已同步验证且activeMutation结束，仍在同一WebLock调用中。订阅归实际owner，dispose解绑；不是可注入的DOM自报成功事件。

记录器保留旧队列及持久路径，建立新的独立unbound来源、根上下文和原生步观察；不按相同正文、saveId、包中ID或恢复名称推断父链。恢复根及回执等待期间每一步均同步独立捕获；回执核验前不允许新队列持久发布。原应用ticket owner在原安全回执完整核验后放行，异owner/未知ticket/非verified拒绝。不以回执等待锁住游戏。

回执失败保留已捕获队列及未知状态，不自动丢弃/重试/晚回滚新进度；后续人工恢复/更多失败矩阵仍需完整验收。原native-entry的已验证父节点fork/原回执激活保持独立，不重复建源。backup-only没有回溯订阅者时，完整保存恢复能力照常存在，不虚称记录器已启用。

## 验证

29既有核心和3新增组件集成通过：根+等待期4步捕获、核验前0新增磁盘、原owner放行后全部5条校验；foreign/false ticket、普通/补偿apply和不确定回执拒绝、dispose去订阅。

build/p6-full-restore-handoff-001与game-full-restore-handoff-witness-001三包/真实引擎通过。实际BackupRecovery jobs outcome put期间推进4步：捕获增4、校验增0；回执后根+4步共5条校验。之后再推进4步，新捕获/校验各4，controller为watching。源码/build/ZIP/实际加载identity及全关闭已核对。

完整回归1034/1034通过。旧source002→独立target003实际全量受保护导入/配置与来源回答保持、热冷所选完整槽位恢复均通过：每次4步新增捕获=4、新增校验=4；前次热路径冷读SHA与旧路径保持，原生C不变。最终两份identity（witness/target）核对当前源码/build001/ZIP/实际加载和真实新PID，全部浏览器/服务关闭。仍非第一版/完整E09/31+2/58或所有环境验收。

## 迟到回执报告补充
