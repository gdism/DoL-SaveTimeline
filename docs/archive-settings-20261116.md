# 历史运行设置捕获及全量内容容器接入

2026-11-16晚间持续轮第2项。captureHistoricalConfiguration(options)同步冻结当前历史间隔与完整后台参数，生成schema2当前快照，不开启Settings库、不写持久设置、不应用或自动启动。schema2不伪造revision；原schema1持久快照保留真实revision，原库仍严格只接受schema1。纯参数/摘要校验共用至backup-only，只提供数据校验，没有回溯写入能力。

prepareFullExport可显式携带historicalSettings记录，写入v2 settings/historical.json；独立SHA、namespace、时间、精确字段及参数语义逐层校验。仅设置、日志与设置组合都可用，旧v1和原日志v2兼容；未选日志v2声明not-provided，不伪造空日志。inspectFullArchive只读返回记录及环境兼容状态，不自动应用。旧游戏/引擎环境记录保持原文并标出不兼容，不自行迁移。捕获期间取消、销毁、环境变化拒绝，不输出晚到快照。

当前coverage明确historical-runtime-only，并始终提供SETTINGS_PARTIAL_SCOPE警告；尚未覆盖缓存、策略、日志开关等全部设置，不可称完整模组配置或全量克隆。SHA证明完整性，不认证来源；settingsApplied/sourceAuthenticated/fullClone等事实不虚报。

78项关联通过（archive-settings-tests-003-20261116.txt），全套688项/82文件通过（archive-settings-regression-001-20261116.txt）。新捕获销毁专项首次发现取消分类先于销毁，已修为销毁优先；失败tests-002保留，旧read/save取消分类不变。

构建build/p5-archive-settings-001，game-archive-settings-001三包passed/closed，真实组合包137ms当前捕获且未打开设置库，backup-only为明确Owned运输夹具；两包实际下载经产品inspect及独立JSZip CRC、所有entrySHA和设置摘要复核。game-archive-settings-compat-001同构建三包passed/closed并有两次新PID，补验原schema1存储、并发修改、坏摘要拒绝、环境不兼容只读与显式应用、晚取消回执、冷重启。测试原先假定默认启动等待配置，本次改为先证明confirmed-defaults不自动套用旧设置，再显式清除后台配置用于原有受控实验；未改产品回到等待旧参数。

identity-archive-settings-20261116.json和identity-archive-settings-compat-20261116.json均三包verified：当前源码、bundle、ZIP boot声明脚本和实际loaded identity一致，浏览器及server关闭。此项只做设置捕获/运输，未实现完整设置恢复、首载或跨库克隆。用户另确认日志默认20000条及16MiB，本项仅登记，下一项接可修改默认。
