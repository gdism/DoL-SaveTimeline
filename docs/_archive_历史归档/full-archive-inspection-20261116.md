# 共用所选内容容器只读导入检查

2026-11-16，完成状态与全量整合轮第6项。

备份包与组合包新增inspectFullArchive(bytes, budget, options)；显式四限沿用共用ZIP读取，无产品实验默认。支持当前packageVersion=1的selected-content容器，逐项核对整包CRC/SHA、manifest/全部文件集合、原生.save与所选current/slot/implicit来源及摘要、mod清单顺序/修订/所选包、嵌套repacked包的boot身份和字节、首载已询问记录游戏命名空间绑定，以及缺件/partial事实。未知版本/字段/种类、不一致或未声明文件拒绝，不信任自报完整标记。

只读检查无库写入、状态应用、设置迁移或mod安装；返回contentVerified及具体环境版本比较，始终fullGameClone:false、sourceAuthenticated:false。当前格式只含已接通内容，完整链/设置日志整合和整个游戏克隆仍待；不能将完整性校验等同兼容性或恢复许可。

新增版本1只读inspectReadPriority，resolveGameHost获取可选回溯队列忙闲而不授写能力；检查点发现游戏/实时忙即OPERATION_BUSY，未知连接协议拒绝。没有回溯模块也可独立检查。取消/dispose/整次耗时不发布部分结果，预算不是实际堆上限。

652项全套/79文件通过，full-archive-inspection-regression-001-20261116.txt；关联33项含改写后重新生成合法CRC/SHA的坏原生/摘要/来源/嵌套身份/遗漏条目/虚假完成及wrong-game首载记录、取消/未知优先级。夹具失败001/002均保留，修正服务/环境/slot选择而未放宽格式。

下一受保护导入应用与共用清单的链/设置日志接入，首载强制全量及跨环境克隆/完整E09/31+2/58项继续，未决预算/写满逐条确认。
