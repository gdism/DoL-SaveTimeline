# 全部正常存档及原冻结附件的统一收集

P5/A04/B06/C05/C06 分项。

`collectAllNativeSaves({includeCurrent:false,includeStoredAttachments:true,attachmentBudgets:B})` 在首次IO前复制六组显式预算；附件选项自动要求并返回完整 `implicitRecords`，同时返回 `timelineAttachments`，每项含 backupId/wire/budgets/storedRecord，均独立冻结。旧的不选附件调用保持仅正常主体；只选metadata仍走第1项能力。空库可返回空数组，导出请求应省略空的可选选择项。

原记录 attachmentState:absent 时无需侧附件读取；其余状态必须完整读回已保存且不可变的附件。缺失、坏损、不支持、取消、来源修订变化都失败，不返回部分结果、不重新冻结或降为仅主体。正常来源仍前后库存复核，不是全库同一时刻快照。附件累计文本受已有96Mi字符限制，后续ZIP总条目/96Mi正文等技术限额仍执行，不擅自截断或扩容。

返回 scope 仍 all-native-saves，attachmentCoverage 明确 stored-implicit-attachments。它保留每份附件自己的旧截止点，不包含该附件之后的全部实时历史；当前活库最新全量快照还需独立接入，不能声称全量克隆。

实际 build/p5-collect-stored-001 / game-collect-stored-001 仅backup-only：从第2项同一真实v6下载物安装Owned原正常/侧库夹具，产品只读收集原record、固定revision3及完整原冻结链，再构建新v6，产品完整检查通过；宿主独立JSZip CRC与全部entry SHA通过，旧wire/原record不变。真实坏侧库使整个收集失败，无native-only降级，夹具恢复，游戏不变、无Timeline。全部资源closed，单profile身份匹配。

下一完整内容协调（当前活库、日志、全部设置）及受保护克隆/首载、完整E09/31+2/58项。Q6缓冲1000条/8MiB与空闲5秒已定，满缓冲及写失败仍待逐条。
