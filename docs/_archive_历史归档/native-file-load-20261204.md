# 普通原生文件的受保护加载

2026-12-04；仅已审计 DoL 0.5.12.13 / SugarCube 2.36.1+34、QC1。

普通 .save 预览保留原始文本，纯数据核验及真实段落检查不调用 onLoad、不执行迁移。玩家确认且完整保护已落盘回读、当前来源仍匹配后，调用游戏原版 Save.deserialize 一次，让原生迁移、onLoad、State 和渲染按原流程执行。普通文件、ZIP所选普通存档及无完整会话附件的独立存档共用该入口；携带完整会话的克隆继续使用独立完整会话恢复协议，未改原生槽位。

原文件 SHA 与加载后完整会话 SHA 分别记录。原生加载会修改 loadTime/loadCount，不能要求与原文件展开结果逐字等值。服务按内存中真实准备能力分流，不能用错误回执的 operationId 获得另一执行能力。页面重载后只能读取旧回执，执行必须重新准备及保护。

原版 deserialize 会吞掉部分异常并返回 null，而合法 metadata 也可能是 null。adapter 注册临时末尾观察者，不替游戏调用其他回调；只在必要时短暂将已观察 metadata null 替换为唯一标记以区分返回值，完成后按完整 descriptor 归属恢复。游戏/第三方钩子主动改 metadata 不被覆写；无法确认清理或完成则拒绝。这个短暂标记可能被第三方渲染代码观察，未审计整合包不能承诺通用兼容。

失败时仅同步补偿当前完整会话并核验；不能保证原生钩子的外部副作用已撤销，所以作业保持 pending，禁止自动重放。渲染错误、QC/环境变化及未知活动段落不冒称成功。

- 14项真实引擎片段 adapter 专项，覆盖 falsy/null/object metadata、动态回调、吞异常、未知revival预览不执行、段落、QC/环境、descriptor与清理失败。
- 两项实际entry分流专项；既有完整会话及native service契约继续回归。
- game-native-file-load-20261204-006：backup-only/combined 玩家普通文件UI、每次onLoad恰一次且无onSave、五帧历史含redo、独立原生加载参考及随机续玩、完整保护撤销、较新进度拒绝、取消、null/false/object及页面重载通过；rewind-only无backup入口。
- game-native-file-load-20261204-007：ZIP精确SHA所选普通存档同一路径通过，重载后的完整会话SHA等于应用结果回执SHA。两轮三包源码、ZIP及加载身份已核验，浏览器/服务器均关闭。
- game001—005失败证据保留：独立参考捕获时间、退到天气初始化前的旧帧会重生种子、wrapper比较路径以及一次诊断循环过重；未剔除天气字段。loadTime差异仅在比较参考时排除，并独立断言本次时间范围和loadCount。
- 非两台物理设备验收，不代表完整E09、任意模组回调或旧游戏版本通过。

完整回归：unit-native-file-full-20261204-002.txt，1303/1303通过，202862ms；6.1sol high只读复核通过。
