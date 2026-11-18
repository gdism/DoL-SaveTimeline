# 混合v8正常主体保护准备

修复prepareFullArchiveNativeRestore遗漏转交调用者liveTimelineBudgets，现与attachmentBudgets并列传入完整inspectFullArchive。仍要求整包SHA/entryId/nativeSHA准确选择、游戏/引擎兼容、严格全包核验与恢复前完整副本；不允许省预算或因只选正常主体跳过已声明当前库的完整性检查。实际应用仍走原显式确认，不自动写配置/链/槽位/连续状态。

16关联及779全套/96文件通过；新增真实v8夹具验证独立预算缺失/不足拒绝且只成功准备一次。build/p5-live-native-001、game-live-native-001的独立backup-only读取前序game-connected-live-001原ZIP（当前.save+双配置+20节点全库），成功保存并回读usable安全副本、释放准备权，当前游戏不变、0原Timeline open且未建Timeline；identity-live-native-20261118.json source/bundle/ZIP/loaded通过，browser/server closed。此次仅备份实际重跑，组合共用实现未重跑、不宣称实际apply或完整克隆。

下一：运行配置应用/持久化与整套跨库保护协调、首载/完整E09/31+2/58仍待。
