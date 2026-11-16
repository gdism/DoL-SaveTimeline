# 完整链附件接入全量内容容器

2026-11-16晚间持续轮第7项。prepareFullExport可显式携带timelineAttachments:[{backupId,wire,budgets}]，对应所选implicit必须nativeOnly:false。新packageVersion4按backupId/主体entryId/主体SHA绑定附件路径、封装SHA、正常采集/存储时点、链截止和全部计数；这些事实来自完整normal绑定/gzip/七表节点与原生窗口审计，不信输入complete标记。v1/v2/v3原输入/检查兼容，v4可同包带日志set和部分历史设置。单模块旧runtimeLog在v4归一成set记录。

导出前和inspectFullArchive时都重新审核附件全部可读分支；预算由调用者明确提供，导出每附件budgets，读取通过options.attachmentBudgets同步冻结。不能采用文件中自带预算扩大读取准入；外层ZIP耗时通过共享reader检查点累计。只有显式选nativeOnly:true且不选该附件才是正常主体导出；缺件/坏链/预算不足不允许explicit-partial自动丢附件或退为只有主体。

只读结果timelineAttachments含wire与完整校验事实，为后续受保护导入准备；当前不写正常库/Timeline、不授予writer、不应用游戏/配置或连续性，不把selected-content complete称全量克隆。现阶段容器仍缺完整隐式原始记录/固定状态等克隆元数据、独立最新全库快照收集协调及全部设置；不能靠选择一份旧附件冒称导出时点的全库最新记录。旧附件保持原冻结点。

57项关联通过（archive-attachment-tests-002-20261116.txt，新增5项覆盖v4主体/附件/log/settings、显式预算/冻结、不得降级、6种重签名/深截止拒绝和取消）。全套709项/85文件：archive-attachment-regression-001-20261116.txt。构建build/p5-archive-attachment-001。

game-archive-attachment-003三包passed/closed：组合真实健康3分支20节点附件与对应正常主体实际ZIP下载，独立JSZip CRC/全部entrySHA、正常主体与envelope绑定核对通过；原库移除后产品全包及detached reader一致，坏ZIP拒绝，页面当前进度/数据库名不变，新PID同一下载物再读通过。组合首读有1次原库open尝试被spy阻止，尚无栈证据归因，不能称首读0 DB调用；冷读0次。库没有被重建，reader纯内存driver另有单位证明，不以这些事实推定观测尝试来自何模块。

game-archive-attachment-standalone-001仅backup-only新进程加载同一实际下载物（不是在独立包构造运输夹具）：完整3分支20节点全包审计及detached核对、坏ZIP拒绝通过，强制0原Timeline/Backup open、数据库名/当前游戏不变、不含rewind模块。补齐前项独立包真实payload核验缺口；不是实际导入或克隆恢复。identity-archive-attachment-20261116.json三包与identity-archive-attachment-standalone-20261116.json独立包均源码/bundle/ZIP/loaded verified。

下一完整隐式记录与全部配置/最新全库内容协调、受保护跨库克隆/成功后询问记录、首载流程及完整E09/31+2/58项。Q6默认启用已定，待写条数问题pending，字节/刷写/积满仍逐条确认。未安装/发布、不扩大清理。
