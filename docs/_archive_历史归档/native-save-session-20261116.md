# 普通原生.save的完整受保护恢复准备

2026-11-16，完成状态与全量整合轮第8项。

备份包/组合包新增prepareNativeSaveRestore(text, options)，先把完整原生文件的history或delta转换为内部完整会话，再复用现有保护副本、最后同步票据核对、显式applySessionRestore、应用完整验证、回执及补偿/撤回机制。准备不会自动应用。保留全部历史/future、index、expired、QC、PRNG及已审计类型；逐帧让出事件循环并检查游戏/实时优先、取消/dispose/环境。原生输入8Mi压缩字符、32Mi解码及内部64Mi会话等既有解析技术限制仍在，不是新增保留策略。

只支持已审计0.5.12.13 / SugarCube2.36.1+34，state.loadedVersion须存在并匹配，实际应用继续受既有QC=1/PRNG模式/全passage等约束。未知revival不执行、不跳过，源版本缺失或不同拒绝；不调用Save.deserialize/onLoad迁移、不声称安装mod或完成全量克隆。delta先通过已审计typed.fromNativeData，再交原生deltaDecode，避免把类型标记当普通数组扩差分。完整history逐帧恢复类型。

658项/80文件全套通过（native-save-session-regression-002-20261116.txt）；类型/future/index/PRNG/expired、原生delta等价结构、未知代码不执行、取消/环境/游戏让行均通过。不同输入表示可能对象键顺序不同，单元按结构比较；每份目标与原输入的SHA、实际应用最终字节比较并未放宽。

实际build/p2-native-save-session-002、game-native-save-session-007三包passed/closed，identity-native-save-session-20261116.json核对当前源码/bundle/ZIP/loaded。backup-only及combined健康原生文件均与保留undefined字段的独立原生参考逐字节相同，真实保护副本对应准备后的当前状态；原生续玩/PRNG、受新保护的undo、K2陈旧拒绝、取消及页面重载新准备/实际应用和持久回执通过，save/load回调0。rewind-only本项仅独立启动/备份API缺席验证。页面重载不是新进程，不外推冷进程。

失败原件001—006全部保留：001测试把转换前状态当保护时点；002/003目标参考的原生JSON reviver删除undefined字段（不是只差键序），后以raw结构独立恢复undefined/Map/Set并调整安全typed与delta顺序；004未记录最后返回值不能直接归因；005全过；006证实应用目标SHA/回执均一致，但断言标记并不存在原始文件（独立lz检查false），测试改为真实推进使标记进入原生历史并保留future。006也记录await后游戏已继续变化；产品契约在同步应用边界严格完整比较，异步回执等待不冻结游戏。007两个实际模式await后SHA也相同，但不把这一偶然稳定当冻结承诺。

下一接reuse.pageSize50可调缺省；继续普通文件/共用容器产品入口、链/设置日志与受保护跨环境全量克隆、首载及完整E09/31+2/58项；其余预算、写满策略和兼容清单仍保留。
