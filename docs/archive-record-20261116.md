# 隐式备份原始记录与固定状态入包

2026-11-16晚间持续轮第8项。显式prepareFullExport可传implicitRecords:[{backupId,record}]，所选原记录必须对应所选正常主体，保留原backupId/requestId/payloadId、来源/时间、固定状态、修订/发布状态、原始recordSha256和附件完成引用，不把导入时新建一条记录当克隆。新packageVersion5严格记录元数据选择、路径、主体entryId/SHA及recordSHA/revision/pinned/status；v1—v4兼容。

新record-content精确schema/UUID/SHA/UTC/来源slot/profile校验，并把原createBackupRepository只读校验接到仅有read的内存driver，再核对主体、原metadata SHA及native历史摘要。未知字段/脚本getter、非发布状态、坏来源/坏摘要/正文错绑拒绝，无原库访问。游戏/已知实时优先检查在await前后，预算/输入冻结，索引无更改。SHA只作完整性校验，sourceAuthenticated false。

正常记录固定后revision变化与旧附件自身源metadata SHA不同可以合法共存，按同backupId/正文SHA绑定，不改旧附件。已stored-verified完成引用必须与随包wire长度/SHA/封装recordSHA完全一致；pending不伪造已持久完成。显式native-only而不选附件时原完成状态仍保留并警告附件未选，不冒称含链完整。只读结果implicitRecords保留原record、metadataApplied:false；不写requests/payloads/backups、不改pinned、不发布询问记录或恢复设置。

59项关联通过：archive-record-tests-003-20261116.txt，新增6项覆盖完整原record/pin/revision、旧附件与新修订共存及完成引用严格匹配、8种坏来源/未发布/正文/重复等拒绝、5种重签名绑定谎报、深冻结/getter和游戏/实时/未知protocol。最新全套715项/86文件：archive-record-regression-002-20261116.txt。补guard前full001为714通过，仅保留历史不当最新证据；初次括号语法错误已修、node --check错误留日志。

构建build/p5-archive-record-002；game-archive-record-001三包passed/closed，组合真实normal pin到revision2，新元数据与原3分支20节点冻结附件同包实际下载，独立JSZip CRC/所有entrySHA、metadata immutable recordSHA/原主体/封装绑定与pinned事实核对通过；原库移除后和新PID读同一ZIP，完整链/正常记录一致、0原库open/不变游戏/数据库名。game-archive-record-standalone-001仅backup-only新进程读同一下载物，固定状态/修订/完整链及坏ZIP拒绝，强制0原库open、不创建库/改游戏。两个identity-archive-record-*-20261116.json按各自三包或单独包范围核对源码/bundle/ZIP/loaded一致。

本项运输并审核所选记录，尚未把它们导入实际正常库/Timeline，也不证明全部库收集或跨库原子克隆。下一全内容自动收集/全部设置、受保护跨库导入/成功后配置与询问记录、首载流程与完整E09/31+2/58项最终验收。Q6默认启用已定，缓冲条数问题pending，字节/刷写/积满仍逐条确认。
