# 正常主体与压缩链的冻结字节配对

2026-11-16，当前任务限定交付。

prepareNormalChainBinding(selection,chainWire,{maxNormalChars,maxChainChars,maxMs},{signal})沿既有私有/版本化可选provider读取正常隐式库，不直接强开其他模块库。固定backupId/recordSha256/payloadSha256/revision，核对正常元数据SHA、原生格式与正文SHA/UTF8长度，再结束重读完整记录/正文确认未变。显式绑定封套ab2-normal-chain-byte-binding-v1保存正常来源修订/槽位/profileRef及实际两份字节摘要，storedAt只表示正常记录存储时间，不冒称点击时点。

verifyNormalChainBinding(bindingWire,normalText,chainWire,budget,{signal})可无provider和原库离线核对元数据摘要、原生正常文本和两份具体字节。大小/时间、取消/游戏实时优先、环境与dispose围栏保留；dispose撤销迟到结果，provider实际读取消依赖传入signal，本项不声明dispose立即中止所有读取。

只证明字节配对；chainTransportVerified:false、sourceAuthenticated:false、sameSourceAtCutoffVerified:false、attachmentComplete:false。压缩解析/闭包审计仍须另执行，不自动持久化绑定或把正常条目升级含链完成，不接管旧writer。缺provider明确不可准备，保留正常数据。

最终573项全套通过。build/p5-normal-chain-binding-001、game-normal-chain-binding-002三包及两冷PID通过/closed，源码/ZIP/实际及新PID身份见identity-normal-chain-binding-20261116.json。组合包真实配对/陈旧选择/错配拒绝后，删除测试BackupDB与TimelineDB；字节配对和16节点/3上下文/3窗口离线审计通过，新进程重复通过且不重建原库。仅回溯缺provider无Backup库IO；backup-only仅独立启动，本API属于回溯模块，不把其启动当绑定功能验收。

重要限制：健康实际当前保存失败CODEC_UNSUPPORTED_TYPE，unsupported object prototype，路径$.history[0].variables.wardrobe.upper[0]，phase capture-current。真实绑定以独立inert原生正常存档验证，不冒称健康ClothesItem完整原生备份已支持。001首次失败和所有资源关闭证据保留；002先记录精确类型错误，只有该已知类型限制才使用夹具，其他错误不掩盖。新5项初测因fixture缺全局TextEncoder全部失败，修正为host.TextEncoder后通过，日志保留。

下一必须审计正常原生采集对已知真实类型的兼容及实际加载，不能直接用moment内部标记替代游戏原生格式；同时继续P5真实双时点截止/待保存覆盖/附件写入导入和完整恢复。
