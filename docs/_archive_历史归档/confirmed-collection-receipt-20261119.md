# 共用内容清单的可运输覆盖记录

强制`prepareCloneContentExport`现在生成v9：confirmedCollection保存采集范围、原生存档计数、存档位置起止核对事实、持久日志/已实现设置范围，绑定requestId、环境、selection、所有实际条目SHA和continuity声明。接收端严格校验记录形状/摘要/实际内容；缺当前、槽位数量不符、正常元数据/原附件未齐、模块配置/日志/历史配置/全库链/全部可取mod选择缺失均拒绝该覆盖声明。共同清单只定义一次，导出不自动降级为部分包。

本记录是生产端声明，经校验确认内容绑定，不是来源认证，也不能独立证明源设备包外没有其他文件。读取结果producerDeclaredInventory:true/sourceAuthenticated:false/fullGameClone:false。仍明确只含持久日志、已实现设置；待写日志详情未含，不冒称完整游戏克隆或导入成功。v1—v8维持原兼容读取且confirmedCollection:null，不能由“条目看似齐全”补造旧包全量采集事实。

新5项测试覆盖可变输入冻结、v8兼容、15种重签名破坏、7种缺类别构建、重签覆盖摘要仍不可用缺类伪造、访问器/取消。13项关联通过；完整842/842、110文件通过。build/p5-collection-receipt-001对应game-collection-receipt-producer-002真实三包；组合包真实1当前+1legacy槽+3正常原记录（1固定）、全库链、双模块设置/日志及mod同包，独立CRC和每项SHA通过。game-collection-receipt-consumer-001在独立backup-only目标实际读取该包，未写Timeline库、未应用游戏，内容绑定通过。两个identity-collection-receipt-*文件验证源/ZIP/加载身份，各进程/服务关闭。

producer001断言基线放在新夹具创建前，原生save改变状态使末端不变断言失败；已保留，002仅把基线移到夹具完成后重验，产品源码不变。历史提取并发准备未在此解决；不将本分项当统一受保护导入/恢复后续玩。下一步继续槽位参与者、待写日志及跨库应用/配置连续状态成功后发布。
