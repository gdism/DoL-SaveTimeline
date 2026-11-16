# 整链复用验证三限默认

2026-11-16，完成状态与全量整合轮第11项。用户分别确认每条候选历史链的maxReads20000、maxPayloadBytes256MiB、maxMs120000，均留修改接口。自动历史configure省略reuse组、reconstructionBudget组或其中字段时补已确认值；显式值/已存快照不改，null/未知/非法严格拒绝。初始控制器尚无完整配置，诊断改historicalConfiguration，下一独立接默认启动；不能继续声称三限未定。

这是逐条候选链完整窗口校验的累计账户，涵盖元数据、完整锚点/差分/上下文读取；时间包括异步等待、检查点拒绝，不是精确抢占；编码正文不是实际内存。与单节点2000次/64MiB/60秒、50条分页/100页查找分开。达到任一预算明确未覆盖，原数据/实时记录保留，候选不凭完成标记跳过验证。

54项关联、661项/80文件全套通过；reuse-budget-tests-001-20261116.txt与reuse-budget-regression-001-20261116.txt。build/p3-reuse-budget-001及game-reuse-budget-001三包/两新PID passed/closed；实际省略三限后值正确，三类库存/实时让行/冷复用无重复建链。identity-reuse-budget-20261116.json核对源码/bundle/ZIP/实际加载。小规模路径未证明10000帧或256MiB实际成本。

下一零配置后台启动及冷重启/优先级验证，再正常.save玩家恢复入口/完整全量克隆/首载与设置日志；31+2/E09/58项未结项，其他预算/写满策略不代决。
