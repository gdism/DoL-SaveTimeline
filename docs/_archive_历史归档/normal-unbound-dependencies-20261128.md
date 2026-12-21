# 正常C候选的暂存侧链依赖

在正常C只读核对中，附件不存在的声明不再用来推断物理侧链不存在。每个目标保护C normal身份，只要当前没有已验证的完成附件，都直接只读检查其同ID侧链：正常主体缺席时检查 orphan，主体仍在但无 attachmentRef 时检查 unbound。

实际读到侧链后，核对存储记录及线文本摘要、完整可移植链和 normal 正文绑定；不因有一行记录就信任完整性。未变化、未固定的 native-only normal 若已有暂存侧链，返回 `retained-dependency`，不再列 eligible，`payloadMayBeReleased:false`。已变化仍报告变化，固定策略仍保留；同源已存在身份不作为目标C候选。各项追加侧链读取及其正文受既有可调行数、字节、耗时和附件预算限制。

结果追加 `counts.retainedDependency`、每项 `unboundAttachmentObserved`/`unboundAttachmentRecordSha256`、`additionalSidecarChecks`。旧 `orphanAttachmentChecks` 只统计主体缺席的核对；整体格式仍是只读观察，不授予移除权限。

这不是全附件库覆盖。非候选ID的独立暂存附件、未发布normal及其他未绑定内容仍在覆盖范围之外；尤其不将未知当空，不把暂存附件冒称已进入原保护包。本项不改变全量导出内容、首载强制全量或旧ZIP独立选项，不增加删除或保留策略。
