# 回溯内容的可选只读连接

P5/B06/H03/I01 分项，解决完整内容收集必须手工跨公共全局拼装的缺口。

备份API新增 `captureConnectedHistoricalConfiguration(options)` 和 `prepareConnectedRuntimeLogJSONL(budget,options)`。回溯模块向同document发布版本1只读provider，按namespace/gameVersion/engineVersion匹配。可先加载任意一包，另一包晚到后按调用时发现；多provider冲突不猜选，撤销/环境变化/取消/替换后的迟到结果拒绝，不把缺席变成空内容成功。预算在IO前独立复制，provider及registry getter不执行。连接不认证外部来源，不授予writer/import/恢复/安装能力，不强装备份或回溯对方。

当前只连接已实现的历史运行配置和持久JSONL；配置仍 historical-runtime-only，日志仍 pendingIncluded:false，未自动启用/刷写。完整设置及当前活库最新链尚待整合。

失败保留：最初profiles及其他独立VM loader漏新依赖，补共用fixture后完整通过；未知registry getter执行被专项发现，改静态描述符检查；split001在旧探针主动dispose后再求连接，正确拒绝，移热检查到销毁前后002通过，没有放宽撤销规则。旧identity helper误把BeforeRestart业务字段当PID对象，保留原helper，新增validate-build-20261117.py只排除该已知业务字段，真实Restart身份仍全部严格核验。

下一共用内容协调与已确认默认日志。Q6默认启用、1000条/8MiB、空闲5秒、满缓冲保留旧日志/拒绝新详情计数提示、写失败5秒自动尝试均已定；组合缓冲容量归属另问待答，不能擅自翻倍。完整克隆/首载/E09/31+2/58仍未结项。
