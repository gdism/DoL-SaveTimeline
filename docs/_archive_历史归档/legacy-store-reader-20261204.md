# AutoBackup 1.0.0 旧自有库：只读读取基础

仅完成 T55 的来源适配基础，不是旧库迁移完成。原生 legacy 槽位、旧ZIP识别、旧自有数据库是不同用例。

源码契约：DoLAutoBackup / backups，IndexedDB schema1、keyPath id、无索引；fallback为 localStorage 的 dolAutoBackup.backups.v1 单个JSON数组。implicit记录为 id、ts、days、passage、saveName、size、app、mode、text 九字段。1.0.0源码只发现.save导出，未发现ZIP导出；不据此推断其他所谓旧ZIP的格式。

readLegacyBackupPage(query, options) 要求明确 backend:'idb' 或 'localStorage'，可选 after（数值ID）、limit、maxBytes、maxMs。默认10条、16 MiB、120秒，接口可改，上限100条、64 MiB、600秒。两来源分别观察，不因IDB失败自动转localStorage，也不合并同名ID。分页不是全库冻结。

缺少IDB时中止创建；未知schema或布局拒绝，不升级。事务只读，取消/超时/blocked后关闭连接，迟到连接也关闭。localStorage仅getItem，不调用旧代码的写入、淘汰、清空或fallback。localStorage本身为单个文档，须整体读取/解析后分页，整体文档也受本次字节预算约束。

记录结构可识别时返回opaque原文及record/native SHA，标记observed；结构未知的行明确列invalid。**不解析原生正文、未验证可加载性、namespace未知、未迁移。** opaque正文没有套用新解析器8 Mi字符上限；大于该上限的旧行仍可在读取预算内观察，未来正文核验须另行报告解析预算。

pageEncodedBytes只累计可观察原始记录及坏行诊断，在digest封装前计量；byteAccounting明确该范围。它不是整个IDB IO量或实际JS内存上限；一行到达后才可判大小。未知字段不被复制进迁移目标，原记录保留。

下一步：按observed record SHA精确重读，再用已审计原生校验器验证正文；之后设计原子追加、幂等回执、冲突零覆盖和冷重启运输。完整clone receiver条件未放宽，原生槽写回及回溯新开发仍暂停。
