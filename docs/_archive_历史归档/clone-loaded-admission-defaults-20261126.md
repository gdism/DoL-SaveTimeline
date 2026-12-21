# 独立库存档接收缺省（2026-11-26）

用户逐条确认：新请求loadedSaveBudget缺席字段暂定maxEntries=4096、maxBytes=268435456、maxMs=120000；cloneTransferDefaults集中定义，configure和玩家共用参数表接入，显式覆盖继续可用。累计原ZIP/条目元数据预算不是JS内存或512MiB目标保护预算，不是保留上限。loadedArchiveBudget更深原包核验三项仍未决，不借此默认。

只补新请求缺席，显式null/数组/未知/越界拒绝；已有准备workflow不能configure改写。每项技术上限4096/1GiB/300秒不变，超限原参与者明确报告未完成并保留原数据、保护与回执。29项关联测试通过（P4/tests-loaded-admission-defaults-20261126-001.txt）；1000项全回归为前一提交基准，不冒称此改动后重跑。真实浏览器集成随下一必要入口构建验证，不外推256MiB/4096大库性能。尚未完成第一版。
