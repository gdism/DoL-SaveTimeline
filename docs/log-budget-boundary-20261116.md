# 20000条 / 16MiB日志真实边界及阶段响应观测

2026-11-16晚间持续轮第9项是可靠性/性能验收增量，不改产品代码或默认。复用build/p5-archive-record-002（当前715项/86文件回归），backup-only独立实际IDB中构造明确Owned元数据夹具，包含中文与转义换行；并非20000次真实游戏事件，不含存档正文，不触发尚未确定的默认日志启动/刷写。

恰20000条JSONL、UTF8 16777216字节可通过默认prepareRuntimeLogJSONL、runtimeLogs v3容器准备和产品inspect；字节+1（仍20000条）与条数+1都LOG_EXPORT_LIMIT且无部分产物。拒绝后20001条仍在，未自动删除或截断。此后测试仅删除本case登记的Owned IDs，最终日志0条、仍未启用logger、原pending/当前游戏不变，未碰原正常库或Timeline。测试删除夹具不是产品保留/淘汰策略。没有强制GC，也未证明浏览器LevelDB立即回收磁盘。

game-log-budget-boundary-001 passed/closed：实际显式点击下载ZIP 16779182字节，独立JSZip CRC、所有entrySHA/manifestSHA、20000行来源/UTF8/SHA核对通过，释放URL。没有把浏览器download-requested冒称产品已确认磁盘；工具确实读回下载字节。identity-log-budget-boundary-20261116.json核对当前源/bundle/ZIP/loaded一致。

初次全流程16ms ticker最大488.3ms混合夹具构造/批量写入/删除，不能当纯产品导出卡顿。为分清归属，game-log-budget-boundary-metrics-001第二次同规格通过，逐阶段计入末尾尚未触发timer的间隔，未再下载第二份16MiB ZIP，URL同样释放；identity-log-budget-boundary-metrics-20261116.json一致。

| 观测 | 第1次 | 分阶段第2次 |
| --- | --- | --- |
| 默认采集 | 1738.8ms | 1484.5ms |
| 容器准备 | 3879.2ms | 4209.2ms |
| 产品全包核验 | 3715ms | 4022.6ms |
| 混合ticker最大gap | 488.3ms | 416.9ms |

第2次阶段最大gap：夹具构造150ms、20k批量写416.9ms、产品默认采集91.8ms、容器准备96.9ms、产品核验97.4ms、字节超限检查35ms、条数超限检查17.3ms、夹具删除162.1ms。ticker是整个页面该阶段的调度观测，仍包含游戏/浏览器/GC，不是独占mod CPU、输入延迟或SLA；两次不能外推其他设备、Android或并行玩家/实时记录下表现。极限预算约百毫秒gap保留为后续分块/让行优化与并行复验风险，未宣称近原生流畅。

heap观测第1次约163.5MB→159.5MB、第2次172.6MB→267.3MB，包含夹具数组/编码/Blob/游戏和GC时机，pureModHeap:false，不据此断言泄漏、已释放到基线或实际内存上限。两次都只有当前任务原profile池，没有新增每案例browser-profile目录，唯一实际ZIP与两份摘要/阶段报告保留。
