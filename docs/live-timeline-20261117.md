# 当前全回溯库独立封装

P5/C05/C06/D01 分项，不依赖某一份正常存档的绑定。回溯API prepareLiveTimelineArchive(budgets,options) 和两模块 verifyLiveTimelineArchive(wire,budgets,options) 已接。复用原七表readonly事务截止、owned实时清单、全部闭包/各分支头窗口审核及gzip，不另建快照/记录引擎。

格式 ab2-live-timeline-v1 包含environment、chainWire、recordingFrontierWire、chainCutoffAt、snapshotFrozenAt、scope和recordSha256；sourceAuthenticated:false，scope为all-persisted-timelines-all-branches。五组snapshot/frontier/audit/compression/envelope预算全显式且可改，无新增默认。frontier预算用于捕获，离线整链审计使用audit累计预算。未落盘owned步、未发布/坏祖先、缺节点、重签坏截止/格式/来源、超限及游戏/实时忙/取消/销毁均拒绝，无部分结果。

准备完成仅代表独立库内容已核验，未写入附件库、未导入writer或应用游戏。备份模块只读verify构造仅有内存frozen/compression，不具备capture接口；原库不存在也能逐项审核提供的全部记录/闭包和截止。完整性相对于提供的库和producer frontier，摘要不认证外部来源。后续步继续记录，旧wire不更新。

失败game-live-timeline-001保留：测试把JSON末尾合法空白当损坏，修负例为更改截止仍保留旧SHA，产品source/build未变。未为负例强迫拒绝合法JSON空白。

本次消除当前最新全库只能依附某份正常存档封装的缺口。尚未接全量容器/共用收集，也未实现完整克隆/配置应用/首载或完整E09；下一版本化live库入容器和独立备份同物检查，31+2/58项保留。
