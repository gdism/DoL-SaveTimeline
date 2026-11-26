# 已载入存档独立可变槽位与完整运输（2026-11-26）

范围：跨设备克隆核心的独立存取删接口。原生存档页面完整复制、最小玩家槽位入口与全部31+2/58验收仍待；不写原生IDB/legacy槽位，不安装mod。

## 表示与接口

`AutoBackup2.LoadedSlots` v1单表保存独立槽位。新槽UUID；导入映射的可变副本沿用完整loadedSaveId并绑定原recordSha256。保存前同步冻结原生完整.save和完整内部会话，保留活动层；异步校验后单事务核对观察到的原SHA再更新修订。保存/覆盖不调用原生save/load hooks。

备份模块API：`saveLoadedSlot(selection,title,budget,components,options)`、`deleteLoadedSlot`、`readLoadedSlot`、`listLoadedSlotOverrides`、`prepareLoadedSlotRestore`。selection为slotId及观察到的recordSha256，新本地槽为null。prepare只创建并校验完整安全副本/目标能力，仍需原有明确applySessionRestore；迟到或变化拒绝，不悄悄覆盖当前进度。

删除把可变槽位变为空标记、清除该行正文，不回退显示原导入存档；原始ZIP和来源映射继续保留，保证旧来源和附件闭包，不是物理销毁原ZIP。标记可显式重新保存。列表接口目前只列覆盖行，完整页面需与原不可变列表合并，不能冒称原生页面完成。

## 全量及保护运输

没有可变库仍输出ab2-loaded-library-v1；存在可变库使用v2，追加slots与slotsFrozenAt。整个当前v12 ZIP的loaded-library条目声明其具体格式，清单格式必须与验证正文一致，旧读取器不识别则明确拒绝。不存在/不可观察不冒充空库。

槽位和原包/映射分别冻结并标记；不宣称跨数据库同一原子截止。所有原包及映射和槽位原生/内部会话均校验后才接收。原包/映射事务、槽位事务分别原子，整组依赖跨库协调与重验；v2成功仅在双方完整回读后报告componentTransactionsVerified，loadedLibraryAtomic为false。冲突不覆盖，部分提交保留真实事实并等待手动处理。

完整会话字符串包含已审计类型标记，v2外层只用不执行reviver的原解析及JSON树检查；正文交既有native/session校验，其他元数据继续严格plain检查。不执行包内脚本，不放宽未知原型。

## 验证与失败

定向40项通过。v2真实类型标记修复后30项通过；全套首次1030通过，修复后1031项中旧history-batch固定20tick测试有一次时序失败，原阈值隔离11项通过，单并发最终完整复测1031/1031通过，未修改原阈值。

源001实际导出暴露原plain解析拒绝嵌入session标记，完整保留；修复后build/p6-editable-slots-002与source002三包通过，实际4820683字节全量包含3个可变槽位（1空标记、2完整存档），原正常库/旧侧附件为空；不是非空全集综合验收。Node独立CRC/逐条/可变行SHA通过；原生槽不变，配额前失败和提交后回读失败真实事实已验。目标001只因测试辅助保护读预算层级错误失败，夹具修正不放宽产品检查。

目标002三包/真实新PID通过：3条源记录精确回读，空标记不复活；目标导入映射的覆盖/删除后原ZIP仍可读取；完整保护wire与所选完整session精确应用，热冷均能继续实际推进4步，原生C不变。source002/target002两份identity核对当前src=build002=ZIP=实际加载，全部浏览器/服务关闭。
