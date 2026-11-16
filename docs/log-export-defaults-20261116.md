# 已确认日志导出双预算的可修改默认

用户逐条确认已保存日志默认接纳20000条、16MiB UTF-8正文。显式prepareRuntimeLogJSONL可省略预算或其中一项，仅缺失字段补默认；显式较小值保持，null、undefined字段、getter、未知/符号字段、非整数或超技术范围仍拒绝且不读取。默认集中在defaultRuntimeLogExportBudget，调用参数是修改接口；每次调用同步复制，不受调用后修改影响。

现有runtimeLog packet可原样送入prepareFullExport，实际组合包下载采用省略预算准备的真实持久日志。此预算限制一次导出接纳，不是日志保留数、游戏步数或实际堆限制；任一超限LOG_EXPORT_LIMIT且无部分文本，不截断冒称完整、不删除。读取日志不自动enable/flush/download，待写计数原样，Q6自动节奏未由此确定。

关联56通过，log-export-defaults-tests-002-20261116.txt；首次跨realm deepStrictEqual原型差异仅修测试数据传输归一化，原tests-001保留。全套690项/82文件，log-export-defaults-regression-001-20261116.txt。构建build/p5-log-export-defaults-001，game-log-export-defaults-jsonl-001三包/两新PIDpassed/closed：真实只读快照并发写入隔离、下一次含新增、显式较小双预算拒绝、坏来源/索引缺口、游标取消、待写与游戏不变。game-log-export-defaults-archive-001三包passed/closed，组合真实持久日志默认准备后ZIP下载、产品只读检查与独立CRC/全部entrySHA/JSONL核对通过；backup-only仍Owned运输夹具。两个identity-log-export-defaults-*-20261116.json核对源码/bundle/ZIP/loaded三包一致。

下一补backup-only真实最小日志，继续完整设置/全部附件与全量跨库克隆/首载。31+2、完整E09及58项最终验收未完，不外推20000行/16MiB最大规模性能专门实测。
