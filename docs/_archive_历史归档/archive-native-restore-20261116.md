# ZIP内选定正常存档的受保护准备

2026-11-16，完成状态与全量整合轮第15项。备份/组合公开prepareFullArchiveNativeRestore(bytes,selection,zipBudget,options)，selection必须自持有三个普通自有数据字段archiveSha256/entryId/nativeSha256。先冻结选择，再重新完整检查整个v1所选内容容器，整包SHA/正常entry身份/主体SHA逐一匹配，game/engine版本一致后，才调用已有正常.save转换与恢复前副本准备。ZIP预算显式传入，未新增产品默认。返回operationId后仍需玩家/调用者明确applySessionRestore，准备不应用。

不是完整游戏克隆：不导入槽位、mod、设置、已询问记录或链；单个来源正常主体恢复为当前进度。partial包保持partial并加ARCHIVE_PARTIAL提示；loader差异如实报告、不自动安装修复。SHA用于字节一致而非来源认证。读取全包的CRC/SHA/manifest/全部所选项不因只恢复一个主体而省略。

13项关联（5项选择/竞争测试）与677项/82文件全套通过：archive-native-restore-tests-001-20261116.txt、archive-native-restore-regression-001-20261116.txt。单位验证坏SHA/UUID/缺项/环境拒绝时准备0次，异步选择不可变、getter未执行、取消/销毁后不准备、partial事实保持。

build/p5-archive-native-restore-001、game-archive-native-restore-003三包passed/closed，正常/组合用独立手工ZIP STORE健康原生文件，实际错误主体SHA拒绝，正确选择→完整保护→显式应用/独立原生完整参考/PRNG续玩/undo/K2/页面reload新准备及回执通过，无hooks。仅回溯包未提供此备份API。页面reload不是新PID；identity-archive-native-restore-20261116.json核对当前源码/bundle/ZIP/实际加载身份。

001/002失败原件保留且closed：错误选择已正确TARGET_CHANGED/stateApplied:false，但测试错误要求异步检查前后整份游戏状态冻结；具体变化字段未取证，不伪称某天气字段原因。只读测试修正为history/活动变量对象身份、索引及Owned sentinel不替换，单位仍要求prepare0次；真正应用的完整目标SHA/回执与恢复前保护比较未放宽。

下一完整全量克隆/槽位及设置日志/连续性记录成功后发布、首载同页导入与强制全量、更多独立历史来源/类型/长期与完整E09/31+2/58项验收。未安装/推送发布或扩大数据访问。
