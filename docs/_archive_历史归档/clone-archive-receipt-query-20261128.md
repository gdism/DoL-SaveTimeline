# 按完整保护查询原包原子回执

`inspectCloneLoadedArchiveExtras(id, components, {loadedArchiveBudget, includeRemovalReceipts:true, removalReceiptBudget?})` 在已校验来源/目标保护和当前库依赖清单上，附带本保护对应的原子移除回执摘要。默认不查回执，旧行为保持。

查询不升级数据库：v1没有回执表就返回空；v2只读游标。模型暂定扫描预算20000行、16 MiB编码元数据、120秒；`removalReceiptBudget`使用 `maxRecords/maxTableEncodedBytes/maxMs`，可改。扫描计量包含其他保护的行；超限拒绝完整报告，不截断、不清理记录，避免把漏查冒称没有旧操作。

每个匹配回执的精确选择、完整映射ID集合、removalId和receiptSha均从重新校验的保护推导，逐字段核对。未知/错保护/重复/坏摘要拒绝整份报告。返回原包ID、条数和“当前观察为缺席/被引用/存在或变化”；不回传正文、不授予删除许可，不将查到回执视作本次执行核验。显式核验仍走原受保护API；相同原件重新导入后，旧操作继续拒绝重删。
