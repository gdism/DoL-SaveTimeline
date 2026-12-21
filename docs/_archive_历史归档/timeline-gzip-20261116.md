# 分块gzip快照运输与有限解压

2026-11-16，当前任务限定交付。

显式encodeTimelineSnapshot(snapshotWire,{maxExpandedBytes,maxCompressedBytes,maxMs},{signal})和decodeTimelineSnapshot同预算使用原生gzip流，按64KiB输入块交付，输出到达时检查累计字节，取消/环境/游戏及实时优先/关闭均拒绝迟到结果。无原生流、UTF8或base64支持返回ENGINE_UNSUPPORTED，不引入同步LZ后备、网络或外部库。

ab2-timeline-gzip-v1严格版本/字段、压缩及展开SHA/实际字节/展开字符、base64规范和元数据摘要；解压按预算与声明长度中较小者限制，低报展开长度重新计算外层摘要也不能绕过输出上限。原生解析/单块内部工作与缓冲不可抢占，预算在工作边界检查；编码字节不代表实际JS堆。SHA是完整性而非来源认证。

这是运输完整性组件，只检查内部快照标识及纯JSON树，不代替严格七表容器/全部依赖审计、正常.save来源绑定、两时点和待落盘截止覆盖。contentVerified:false、attachmentComplete:false始终明示；不自动保存/附加或应用状态，旧记录未更新。

25项压缩/冻结读取审计/三包关联检查通过；未改模块沿用上一561项全套的适用范围，不虚报本次全套数。build/p5-timeline-gzip-001、game-timeline-gzip-001实际三包及两新PID通过/closed，源码/包/加载/冷身份见identity-timeline-gzip-20261116.json。两包均删测试原库后精确压缩/展开，再16节点/3根上下文/3分支窗口全审计；新PID重复精确往返、原库读取零。实际大小样本：[["rewind-only", {"expandedBytes": 1852504, "compressedBytes": 264746, "exactRoundtrip": true}], ["combined", {"expandedBytes": 1863233, "compressedBytes": 266776, "exactRoundtrip": true}]]。不外推海量压缩性能或Android兼容。

取消/优先级/环境/dispose、非法参数访问器/大小/时长、元数据/压缩/展开坏SHA、低报展开长度和无效gzip控制测试均过。
