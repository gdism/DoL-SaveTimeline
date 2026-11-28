# 移除时拒绝未知的当前正常记录依赖

保护后可能出现新的包外记录。正常C移除的事务扫描不能仅看到它有payloadId，就把其他未知保护字段当成不存在。

本次先用实际执行kernel及受控IDB事件时序复现：未知额外字段没有挡住旧逻辑。修复后，事务扫描中的每条normal都先通过已有normal元数据格式检查，并核对主键、发布状态、revision、固定类型与完成附件引用的完整结构。未知字段、未支持的发布状态或依赖格式拒绝整批，尚未发出normal/payload/request变更。

已知共享引用仍按原规则保留payload；没有新增自动删、停录或淘汰策略。这只是结构/引用语义检查，未重新解码所有未选中的正常正文，也不声称对所有当前记录作密码学完整性审核。

相关66项通过，修复前负向证据保留在 `test-native-normal-unknown-red-20261128.txt`。实机 `build/p6-native-normal-unknown-001` / `game-native-normal-unknown-001` 中，正常D加入未审计保护字段后，旧C选择拒绝，正常库delete/put/add合计0；精确还原D后，既有原子回滚、提交后回读失败、人工0写重试、共享D可读与原件/current/native保持仍通过。
