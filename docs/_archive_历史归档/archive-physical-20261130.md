# v13 物理附件容器运输

已实现可选 `storedAttachmentSnapshot: {wire,budget}`：`prepareFullExport` 构建v13，`inspectFullArchive`重建并校验原始物理快照。不是全量克隆入口接齐，也没有发布正常记录、恢复游戏或写回原生槽。

容器索引 `attachments/stored/index.json` 使用 `ab2-stored-attachment-archive-index-v1`，保留原快照结构、各行元数据、字段顺序与摘要，以null占位原wire，并用有序wirePaths引用正文。正常绑定附件引用既有 `attachments/<UUID>.ab2chain.json`；额外物理附件放 `attachments/stored/<UUID>.ab2chain.json`。每个正文只写一次，读包后恢复原wire字符串并校验原始快照及每行SHA，不能用索引自报通过代替内容验证。

严格核对格式、选择、kind、路径、正文引用、重复/遗漏行、额外正文、完整环境和描述摘要。只读核验预算来自调用者 `storedAttachmentBudget`，未单独指定时复用显式 `attachmentBudgets.snapshot`；包内不能扩大预算。ZIP已有4096项／128MiB及构建96MiB内容限制保持，快照预算更大不保证外层可装下。

旧1～12分支保持；v13所选持久设置是可选字段，不伪造不存在的设置。共用confirmed collection/完整收集的v13语义下一项再接；当前强制导出/保护覆盖检查仍有效，旧协调器/coverage对物理快照明确CLONE_COMPONENT_UNSUPPORTED，避免静默只接bound。原始快照只证明存储完整性，链可回放/原正常主体缺席/来源认证和跨库原子仍分别报告。

下一步共用收集及目标保护（pending/staged/unbound/orphan保留原发布状态），再接保护后的协调接收和统一回执，之后同构建整套恢复/重启/故障。旧ZIP独立选择项只登记，未清理或变更原游戏。
