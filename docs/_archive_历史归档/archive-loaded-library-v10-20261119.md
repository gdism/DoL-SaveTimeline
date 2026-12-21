# v10统一ZIP：已载入存档库条目

`prepareFullExport`新增明确选择`loadedLibrary:{wire,budgets,validationBudget}`。wire是ab2-loaded-library-v1完整独立库快照，budgets为调用者原有六组预算；validationBudget为显式`{maxDepth,maxBytes,maxMs}`，不设产品默认。该选择升级容器为v10；旧v1—v9兼容及selected-content/fullClone:false语义保留，不根据旧包缺此字段补造独立库覆盖。

v10保存`loaded/library.ab2loaded.json`、独立清单选择及state/path/scope/recordSha256/wireSha256/archiveCount/entryCount绑定。原ZIP/来源映射/附件原字节随wire收录；可单独选整个独立库（包括明确空库），无需加入无关live库。不等于自动收集所有当前内容，也不等于已经应用全量克隆。

接收`inspectFullArchive`需要调用者options中的loadedLibraryBudgets和loadedArchiveBudget；包内发送者预算不能提高接收权限。严格核对库wire、全部原包/条目闭包及清单数量/双SHA。v10已确认清单receipt也绑定新条目和选择；若无receipt仍按明确所选内容处理，不扩大克隆准入。

递归来源使用模块私有capability维护深度、累计验证原ZIP字节和全程耗时；嵌套验证沿用同一范围，不每层重置，拒绝伪造context。预算冻结且在finally释放深度；累计字节不回退。字节指实际参与验证的原ZIP编码字节，不是展开后对象/真实JS堆上限。maxDepth技术范围1—32、maxBytes1—1GiB、maxMs1—600000，均由调用方明确提供，可通过接口修改；未定产品默认仍待确认。

接收只读，不创建已载入库、不执行脚本、不加载游戏。验证后的loadedLibrary.wire可交给既有独立库原子导入API，仍与整套当前进度/设置/链/日志应用分开。

## 当前验证与限制

20关联/877全回归116文件已通过。关联001发现真实selection分支遗漏及空文件guard顺序问题后修正，002全部通过，失败记录保留。实际源/目标验证结果在本任务TASK提交检查点及后续证据补充；本段不把静态/单元通过当实际接收完成。

实际producer001遇测试CDP一次返回过大，失败证据保留，browser/server已关闭；仅测试取回改为131072字节分块、保留总长度/SHA及独立CRC/每条/内原ZIP SHA验证，不修改产品或全局通道限制。

强制共用收集入口和恢复前目标保护还需接入独立库，统一跨库回执/失败恢复、配置启停/首载状态成功后发布、独立保存/删除及最小入口仍待；完整原生UI后置，31+2/完整E09/58不缩减。

## 最终实际验证补充

复核发现两项新预算可能晚于await才复制；新增2个负例在修正前复现失败，修正后22关联/879全回归116文件通过。最终构建build/p5-archive-loaded-002三包实际加载及源码/构建/ZIP/加载SHA一致；接收公共API在await后被调用方修改预算也保持初始限额。

统一强制收集/目标保护及其他ZIP恢复/导入组件仍需透传并验证v10的新预算；当前未接的入口不会自动放宽。所选当前进度及全量配置/跨库发布不在本分项实际应用范围。
