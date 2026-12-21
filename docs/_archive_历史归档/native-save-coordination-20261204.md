# 普通原生存档恢复的回执与保护协调基础

2026-12-04。本次仅完成底层协议和协调能力，玩家普通存档入口仍沿用已有转换路径。

## 已实现

backup专属schema3作业，targetKind为native-save。targetSha256及nativeSha256绑定原.save文本SHA，实际同步捕获的完整状态SHA独立记录。旧schema1完整会话仍要求目标/结果等值，rewind schema2原生条目保留既有引用和结果规则。schema3在settle与读取校验层都拒绝application-compensated，避免把State恢复说成所有加载效果已经撤回。

recovery-service识别独立native-save类型，允许实际状态不同，仍执行完整恢复observer及结果回执确认。准备阶段必须提供独立完整会话compensate方法，绝不回退为再次执行原生加载。apply与compensate要求同步，thenable进入pending，异步补偿不标为已确认。

同次同步原生应用失败时可恢复保护中的完整会话，但storage、DOM、外部mod对象、异步任务等加载副作用仍可能存在。因此保留pending并标记外部效果未确认，禁止自动重放。结果散列或回执失败时保留已应用状态，不做迟到回滚。

## 验证范围

38项关联使用受控应用适配器验证目标与结果不同、原件引用篡改、backup模块绑定、失败后会话恢复但外部事件保留、回执失败不重放、缺独立补偿拒绝、异步结果拒绝，以及旧session/native-entry兼容。它们没有实际调用新的Save.deserialize适配器。

## 下一步

新增纯预览原生文件适配器，准备期间不调用onLoad、不执行revival代码。只在目标完整保护写成/回读、玩家确认和最终状态核对后调用原版Save.deserialize一次。

成功返回可能为undefined、false或null，不能用真假判断。已核对当前引擎，失败固定返回null；非null成功可与末尾onLoad观察值比较。metadata为null的成功需要额外证据。候选方案仅临时标记null元数据，调用结束只撤销仍属于自身的标记，准备不注册hook；观察器只移动自身到原生Set末尾，不手动重放其他hook。标记在渲染期间可见，必须在支持的游戏/mod环境专门验证，尚未定为已验方案。getter、观察器被删除、清理未确认等情况不能报成功。

入口层需用内存operationId能力将apply/retry/release/dispose分发到正确恢复实例，不以持久作业类型冒充内存应用授权。有完整currentSession的导入及克隆继续精确会话恢复；仅有普通.save的已载入槽/文件/归档入口才走原生加载。

需补实际metadata缺失/null/falsy、onLoad改写、吞错、渲染失败、保护失败、回执失败、冷启动不重放、原生槽保持，以及独立环境续玩再存读。未知类型若导致加载后完整snapshot无法编码，保持pending。
