# 全部正常存档连同原记录收集

归属 A04/B06/C01/P5，本项不声明完整全量克隆或首载流程完成。

`collectAllNativeSaves({includeCurrent:true,includeImplicitRecords:true})` 在原来全部正常正文之外，返回 `implicitRecords`。每项是原库已校验的完整 record，保留原 ID、来源、固定状态、修订、时间及附件引用，独立复制并递归冻结；可直接传给 `prepareFullExport`。不重构元数据，不更新旧附件，不应用记录。库为空时返回空数组，构建请求须省略空的可选选择项。

原调用省略或显式 false 时行为保持。未知值拒绝；正文读取接通 owned 取消 signal；来源起止复核、坏源失败及无部分结果保留。附件仍明确未收录、nativeOnly:true，此接口不是全库原子快照。

失败保留：001旧输入位置不存在（无profile）；002沙箱拒绝本机CDP（已关闭）；003探针误从外层读backupId，实际是record.backupId，修探针后004通过。最终同构建，未削弱产品校验。
