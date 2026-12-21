# 日志共享待写缓冲与容量接口

I01/I02 分项。组合包和分别加载的备份/回溯包在同document/game共享默认1000条/8MiB UTF-8待写容量。单包同上限。configureRuntimeLogBuffer({maxEvents,maxBytes})调整合计容量（1..10000条、1024..16MiB技术接纳范围）；现有enableRuntimeDiagnostics预算仍可作为每模块更小附加限制。inspectRuntimeDiagnostics().value.sharedBuffer显示总量和参数。这与导出20000条/16MiB、持久保留和实际JS堆上限不同。

任一共享或局部限制先满时保留原事件，拒新详情并累计rejectedEvents。缩小容量不得丢现有积压；有刷写时拒重配。两模块刷写共用互斥，写入且读回验证后才释放容量。dispose不从共享队列删除事件，同模块后续实例可接管原始ID/缺口计数；旧owner尚有IO时拒接管，多个活owner冲突不猜选。document或游戏变化拒绝未知pool；getter不执行；构造/inspect未启用路径不创建数据库/定时器。

验证12关联、739全套/89文件通过；包含不同IIFE、合计条数/字节、同时刷写、缩小/冲突/getter、dispose接管原始ID。p5-shared-log-buffer-001三包实机game-shared-log-buffer-001通过：默认值正确、调小总量4条后组合两模块合计4、拒新且不挤旧、拒缩、刷写读回后归零、恢复默认。identity-shared-log-buffer-20261117.json核对当前source/bundle/ZIP/loaded，全部资源closed。

本分项暂仍显式启用/刷写；下一接默认启用、空闲5秒自动重试、持久缺口摘要与持续原因提示。容量接口已保留，不以此声称第一版或完整日志页面完成。页面关闭仍可能损失未落盘日志，不能承诺内存跨进程保留。
