# 完整当前会话运输与实际恢复（2026-11-20）

当前活动层缺口实际见证f5dcdb4之后，新增v11自包含条目state/current.ab2session.json。正常.save保持原生格式；完整session保留当前活动变量、审计类型/原型、PRNG和全部原生历史/未来/index/expired/QC。两份在首次await前同一同步调用内捕获，不把打包完成时点冒作点击时点。

选择currentSession={wire,nativeSha256,capturedAt}，清单descriptor绑定原生current UUID+SHA、session SHA及截止时间；收集receipt v3新增真实currentSessionIncluded，索引包含descriptor。强制克隆收集和目标保护都要求完整current。旧v1—10保留原生语义，没有新覆盖不能补造；旧current准备明确CURRENT_ACTIVE_OVERLAY_NOT_INCLUDED。

严格完整codec和环境检查后，对两份全部原生历史按原生codec的native-wire projection逐帧比较，并精确校验index/expired/QC/PRNG种子及启用状态。正常.save将已审计ClothesItem公开字段写为普通对象，内部session保留类型标签；不能直接拿两种内部表示逐字比较，也不忽略具体字段。完整原始session原字节运输；未知类型/脚本、改字段/错来源/缺件/超限拒绝。

所选ZIP current和独立库current优先进入完整受保护prepare；没有完整prepare能力明确拒绝，绝不偷偷native降级。槽位/普通.save维持已有路径。独立库保存原ZIP，current读回严格重新验证，合法codec wire不再交给plain metadata解析。准备和实际应用仍分开，不写原生槽位。

## 必要验证

- 基础903项/119文件全回归通过；其后已定位类型投影和opaque-wire两处实际失败并各修正，最终31项及23项必要定向验证通过，未为最后局部修正重跑不变完整套。新增ClothesItem保留原型且篡改公开字段仍拒绝。
- 最终build/p5-current-session-004三包实际启动，源码/ZIP/加载身份均一致；仅回溯包产品源码未变。
- 独立目标game-current-session-target-002：实际5步骤数据协调、原生C槽不变、目标完整保护、直接完整准备、已载入current实际恢复，应用瞬间及await后的完整SHA等于源、独有标记保留；4次续玩每步持久。
- 新PID：前次续玩节点原摘要冷重建；重新从保留原ZIP准备/实际完整恢复、再4步，新旧路径均可读、原生C槽保持；不是仅重启读取冒充实际恢复。全部browser/server已关闭。
- source001/002拒绝不同内部类型表示，target001在加载已验证wire复制时拒绝；失败与构建原件保留。未将失败说成通过或清除证据。

## 仍待

统一当前/全部配置/成功后连续首载状态持久发布、冷启动配置采用和失败恢复；必要玩家入口与已载入独立保存/删除；目标C的remove分支/明确选择；完整E09及31+2/最终58。不是整套克隆第一版完成，不安装mod或覆盖原生槽位。原非空正常库/侧附件/旧loaded七条整体验收沿用前次证据，不重复生成。
