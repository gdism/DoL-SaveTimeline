# 全量内容容器同包收录两模块日志

2026-11-16晚间持续轮第5项。显式prepareFullExport请求可传runtimeLogs数组，backup/rewind各最多一份；不和旧runtimeLog混用，原v1/v2读写兼容。新容器packageVersion3明确模块选择、逐模块scope/两路径、累计UTF8字节/条数及预算。JSONL及说明格式沿用已实现schema1，每模块完整SHA/内容/namespace/路径核验。

runtimeLogBudget是可修改接口，缺省总预算20000条、16MiB，可只提供一项，其余补默认。合计限制是两模块之和，不给每模块各一份额度；UTF8字节计算，任一超限LOG_EXPORT_LIMIT且无部分容器，即使explicit-partial也不擅自丢一个模块。默认数值沿用用户逐条确认，不改变保存/保留日志或实际堆限制。

inspectFullArchive严格支持v1/v2/v3，不写入/恢复日志库、不自动enable/flush/download，不把模块内容声明或摘要当来源认证。v3返回runtimeLogs列表，runtimeLog为null；v2原runtimeLog返回保留并另提供同一内容列表。待写日志仍在每份packet中明确排除且按模块警告。两模块快照分别显式采集，没有跨模块同一事务截止保证；模块选择不等于所有来源日志齐全，fullGameClone仍false，全部设置/附件/克隆/首载未完。

关联48通过，archive-multi-log-tests-002-20261116.txt（新增5项，含冻结、精确累计UTF8/条数、双输入/重复/坏来源、12种重签名覆盖声明拒绝与取消）。全套700项/83文件通过，archive-multi-log-regression-001-20261116.txt。构建build/p5-archive-multi-log-001，game-archive-multi-log-001三包passed/closed：backup-only真实backup日志单模块v3，组合真实backup+rewind双模块同ZIP，正常/槽位/mod/缺件/取消/用户手势仍过；落盘后产品inspect和独立JSZip CRC/全部entrySHA/两份JSONL来源/累计预算交叉通过。identity-archive-multi-log-20261116.json三包源码/bundle/ZIP/loaded一致；本项没有冷进程专项外推，上一项日志库冷读取证据独立保留。

下一将完整附件和只读核验接入全量容器、完整设置/受保护跨库克隆与首载。Q6默认启用已确认，待写缓冲/刷写/积满策略仍逐条确定；31+2、完整E09和58项最终验收未完成。
