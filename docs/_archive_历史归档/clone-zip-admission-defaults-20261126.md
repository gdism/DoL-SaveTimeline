# 完整ZIP准入缺省

已确认单内部条目128MiB、一次完整包校验120秒，并沿用同一ZIP整体128MiB与4096内部项的确认范围。新createCloneTransfer.configure可省略zipBudget，按缺席补maxEntries=4096/maxArchiveBytes=134217728/maxEntryBytes=134217728/maxMs=120000；文件读取与ZIP解析仍是各自字段，可显式覆盖。当前格式STORE限定保留，不因此支持任意压缩格式。

null/未知/非正整数/超技术范围拒绝，不将非法显式值改成默认；不改已有操作。attachment/live/loaded等其他未决预算仍显式，不能用实验值补造。

30项控制器/玩家UI/严格ZIP关联检查通过，含整组缺席冻结、显式覆盖和无IO拒绝；完整983基准沿用，浏览器随下一新文件入口集成，不宣称已重跑。本项仅补正式缺省，不是首载、新文件UI或完整克隆已完成。
