# v7运行配置记录运输

P5/H03 分项。prepareFullExport 显式接纳 runtimeConfigurations:[record]（1至2个不同模块）。记录来自 captureRuntimeConfiguration；容器版本7，settings/runtime/{backup,rewind}.json，manifest选择、module路径、格式版本、record SHA和完整内容逐项绑定。未选择时仍输出原有版本1至6。旧格式继续严格只读，不能把新字段降级塞入旧版。

inspectFullArchive 返回 runtimeConfigurations（record、coverage、compatible、settingsApplied:false、sourceAuthenticated:false）。逐记录检查来源namespace、schema、有限参数、SHA；缺件/重复/未知/坏摘要/重签路径或覆盖声明/版本降级拒绝，取消不返回部分设置。配置可独立成为所选内容，也可与原存档和固定旧附件同包。manifest仍selected-content/fullClone:false，当前coverage仅 implemented-runtime-parameters，不冒称全游戏克隆、配置持久记忆或跨设备应用。

51关联通过：新v7双模块+固定附件、开始时冻结、独立配置、空/重复/坏SHA/外来源、9种重签损坏、取消及旧v1输出；另旧v1至v6关联继续通过。p5-runtime-configuration-archive-001实际三包game-runtime-configuration-archive-001通过：备份/组合当前记录->v7->产品读回，与宿主独立CRC、全部entry SHA及每条record SHA匹配；回溯独立包仅只读捕获，未强装备份包。无游戏改变，资源closed，identity-runtime-configuration-archive-20261117.json核对当前source/bundle/ZIP/loaded。宿主保存构造ZIP，不称实际点击下载/新PID或产品应用。最终751项/91文件全套通过（archive-runtime-configuration-regression-001-20261117.txt）。

初次关联两个失败来自通用entry字段列表漏module，已仅为v7 runtime-configuration开放该字段，不放宽其他entry/旧版；失败原文保留。下一可选回溯运行配置provider和共用collector的明确选择接入、全部设置成功后应用/持久化、当前最新活库及受保护跨库克隆/首载/完整E09/31+2/58项。
