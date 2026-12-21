# M1 所选内容全量ZIP与下载

2026-10-29。本项接入已冻结正常.save及mod内容的ZIP导出接口，不等于M1全部功能或正式界面完成。

## 范围与入口

prepareFullExport(request, options)异步准备，随后由真实用户点击调用requestExportDownload(handle)；releaseExport(handle)或dispose释放对象URL。原生.save导出旧接口保留，下载句柄统一受最多4项限制。

请求必须显式包含requestId（完整UUID）、saves、mods（选项或null）、missingPolicy（stop或explicit-partial）。没有默认替用户勾选内容。saves为已经独立冻结的正常存档文本，不能传活动State/history引用；本构建器不冒充跨源原子采集。

2026-11-01：共同服务入口在首次await前冻结请求；省略continuity时自动读取已验证的持久化首载结果并随包携带，缺记录明确未提供，读取失败明确停止。纯构建器仍不自行读库，显式record/null继续保留原开发接口。现有界面无需自行传记录，启动不因此备份或创建回答；验证见[首载记录持久化](M1-首载记录持久化.md)。

每个save的kind为current、slot或implicit；slot必须有后端化slotRef，implicit必须有backupId及nativeOnly:true，明确本次只导出正常存档主体。可带来源revision/profileRef。未知或基线/设置/日志/链等尚未实现字段明确拒绝，不静默省略后报完成。2026-10-31新增可选`continuity`，携带实际已回答的首载询问记录；不自动创建回答，不包含模组设置，详见[首载状态随包导出](M1-首载状态随包导出.md)。

mods为{packages, names, expectedRevision?}，选择本体总会包含实际加载顺序清单。未选mod本体的正常清单仍保留名称/版本/来源；没有自动安装/排序或联网补包。请求freeze后改变调用方对象，不影响本次已选内容。

## 文件与清单

ZIP32 STORE内按实际内容产生：

```text
manifest.json
saves/current/<内部ID>.save
saves/slots/<内部ID>.save
implicit/<内部ID>.save
mods/manifest.json
mods/packages/<内部ID>.zip
state/continuity.json（显式提供有效记录时）
```

所有文件名由内部UUID生成，原槽名/mod名不拼路径。每份.save保持原生完整文本和合法尾段，不引用另一备份、不混入自定义链；保留原生history/delta。mod ZIP独立标repacked，不冒充原始压缩字节。

manifest为必需，即使只选mod清单也存在。包含包/生产版本、实际创建时间、请求ID、选项、complete/partial、环境、每项实际长度/SHA-256/格式/来源、warnings和missingItems；选择摘要不包含存档正文。根manifest不递归声明自身哈希，准备回执另给manifestSha256；每个实际内容项都列入entries。

完整是相对于本次明确选择的范围，不代表自动收集了全部槽位或所有功能。manifest现在显式含`coverage:{scope:'selected-content',fullClone:false}`及首载记录included/not-provided描述，避免把所选内容完成当作整套克隆完成。坏存档或调用方先前已发现的缺项在stop下不生成包；explicit-partial才允许保留可得内容并记录缺项。没有可导出主体时拒绝空包，首载记录不能单独充当有效主体。取消/SOURCE_CHANGED不降级成partial，未发布半包不会注册下载句柄。

## 验证与限制

原隐式库中的有界原生delta验证提取为无库副作用的NativeSaveValidator，库与归档共用；保留原先坏帧/32Mi字符累计展开检查，不执行恢复表达式。普通manifest使用游戏原始JSON的纯数据边界，不能经过代码复活解析器。

2026-11-01正常saves数量扩为4093项，为根清单/mod清单/首载记录预留3项；压缩文本累计64Mi字符、单份8Mi字符、所选内容96MiB及外层ZIP4096项/128MiB不变，其他mod本体也占总项数。超过能力明确失败，属于技术限额，不是玩家已确认的容量/压缩档位。511小存档独立ZIP及两包515正常存档UI下载已验证，见[全部正常存档采集](M1-全部正常存档采集.md)；这不等于这些上限本身的性能/配额/Android验收。CRC及复制分批让出事件循环，仍有同步编解码。

产品回执只表示download-requested、diskConfirmed:false，并保留partial标志；测试器能在本次目录观测到文件，不扩大产品对任意浏览器落盘的保证。

## 已执行检查

累计50项测试通过，0失败、0跳过。本项新增8项：冻结请求/准确目录与SHA、每份.save在提取的原生引擎中独立加载、缺件stop/partial与内层mod绑定、坏存档/声明缺项、空/重复/不支持输入、必需环境清单、取消/dispose无URL、partial下载回执、危险恢复表达式及访问器不执行。既有仓库全部检查同时通过。

实际游戏0.5.12.13新建独立Edge配置，运行game-archive-001。三包实际加载/脚本哈希通过；仅备份与组合均执行：

- 原生IDB、legacy实际测试槽位只读冻结，正常隐式主体写入后回读验证。
- 所选可得mod范围complete；选择已释放本体时stop；显式partial包含缺项；构建取消不发布；无用户激活不下载。
- 实际点击下载ZIP，独立Node解析器检查全部CRC、目录恰好等于manifest声明、每项真实SHA/长度、三份独立正常.save及一个内层mod的boot/UTF-8内容。
- 复跑真实仓库并发/中止/重载续作验证，验证提取没有破坏原功能；游戏和原生槽位前后签名不变。
- 所属浏览器和服务确认关闭，无玩家配置、原游戏、其他任务或共享索引写入。

测试使用合成存档和无业务脚本的mod，未覆盖原整合包所有mod、完整游戏恢复/渲染、移动端、物理断电、实机配额耗尽或大包性能。2026-10-30高级按钮/下拉/全选已另行接入已完成来源，见[M1高级内容选择](M1-高级内容选择.md)；跨源协调、基线、管理/保留和设置/日志内容仍需后续。Q1-Q6保持待逐条确认，组合隐式条目仍为待补链，不把正常主体导出冒充C05完成。
