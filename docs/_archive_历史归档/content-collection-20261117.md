# 共用所选内容收集入口

P5/B06/H03/I01 分项。备份API collectExportContent(request,options) 将原生当前/全部槽位/正常隐式正文和原记录、已冻结的旧附件、mod选择、当前历史运行设置、两个模块的持久JSONL协调成可直接交给 prepareFullExport 的独立冻结请求。原生当前捕获先于首次异步等待；各读取仍保留原有修订/环境/取消/实时让行检查，所选内容失败不静默漏项。日志使用合计20000条/16MiB默认接纳预算，第二模块只拿剩余量，再核对合计。

这仍是所选内容收集，fullClone:false、latestLiveTimelineIncluded:false、pendingLogsIncluded:false；当前设置仅 historical-runtime-only，mods 在 prepareFullExport 时按既有规则收集。没有执行产品导入或游戏克隆，不冒称首载全量已完整。

失败 game-content-stored-001 保留：组合多次整链验证超过单CDP30秒请求；改用既有观察任务、180秒实验总上限后002通过，未提高产品读取预算或放宽验证。

下一默认日志共享缓冲及可调接口、全部设置、当前最新活库、受保护跨库克隆和首载。31+2/完整E09/58项仍未结项。
