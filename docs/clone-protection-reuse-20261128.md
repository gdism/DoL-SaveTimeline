# 复用同次完整保护校验的解析结果

`readCloneImportProtection(..., {includeVerifiedArchives:true})` 可显式取得该次完整verify实际返回的来源/目标视图，版本 `ab2-clone-protected-archives-v1` 并绑定operationId及保护headerSha。默认读取形状保持。每次仍重新读取原件并完成所有摘要/CRC/内容/目标覆盖校验，无跨调用缓存；原字节损坏仍失败，sourceCloneAdmitted继续false。

槽位C、原包C、原包依赖/回执及七表依赖四个消费者，检查新版本/身份/header/内容标记后复用；旧API没有字段时完整回退至原两次inspect，有字段但坏绑定/未知版本时明确拒绝。当前行CAS、队列/依赖和原子回执检查全部保留。结果只在同次私有调用中使用，不信归档内自报的“已验证”字段，也不构成来源认证或克隆授权。

单元验证保护read普通/opt-in均保留2次实际inspector，消费者复用不再重复两次；旧接口fallback仍执行两次，坏字段不fallback，owner/优先级检查不省。相关49项与完整1151/1151（141994.026ms）通过。

`game-protection-reuse-001` 同一冻结原件单次顺序测量：旧read再inspect两包14471.4ms，opt-in完整read7112.7ms，来源/目标解析视图逐字段一致。样例已有预热、未随机顺序，非受控基准，不能承诺普遍2倍速度或大包内存上限。实际两类C移除、0改写/0删除重试、回执查询和七表全审核通过，当前wire/原生保持；原件完整保护保留。三包/加载/全部关闭见 `identity-protection-reuse-20261128.json`。
