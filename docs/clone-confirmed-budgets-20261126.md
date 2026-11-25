# 克隆导入的已确认预算接口

createCloneTransfer().configure为新操作补齐用户逐条确认的值，均可显式覆盖：
- maxFileBytes：134217728（128 MiB），选择字节前检查，受当前ZIP格式技术上限限制。
- budgets.storageBudget.maxBytes：536870912（512 MiB），用于来源ZIP、目标保护ZIP、完整当前会话的合计编码内容与其保护回读。
- budgets.storageBudget.maxMs：300000（300秒），保护准备/保护回读接口耗时预算；具体组件自己的ZIP/附件/live/loaded预算继续独立限制。
- executionBudget.maxMs：600000（600秒），明确确认后的单次统一执行，不含此前保护准备；重试是另一次显式attempt。

只填缺席；传入64MiB/120秒等显式实验值仍保留。其余ZIP/附件/live/log/loaded与嵌套预算、maxSteps、idlePollMs仍需明确提供，未擅自启用其他缺省。配置时核对根字段、保护/执行技术范围及独立数据；getter不执行。inspect返回保护/执行预算副本，修改副本不会改变请求。准备后参数冻结，冷resume仍使用原workflow，不以新缺省重签旧操作。

这是编码量/操作耗时预算，不保证磁盘空间或实际JS堆上限，不决定历史保留；任一独立预算超限仍明确失败/pending，数据与保护材料保留，不自动回滚新进度。只提供参数接口，不代表128MiB/512MiB最大档位已经实测，也不代表最小首载/导入页面完成。

32项预算/报告/workflow/transfer/export关联通过；原964全套基准复用，新增纯报告/默认值不重复无变化大包和全部故障矩阵。最终build/p6-clone-confirmed-budgets-001、game-clone-confirmed-budgets-001三包/真实新PID全部通过：新请求缺省512MiB/300秒/600秒实际冻结到持久head，明确确认后current回执故障→新步→手动重试只应用一次当前；冷重验不replay、新步/旧节点/三配置/来源首载/nativeC保持。上一3e1559f报告format/原生数独立manifest预期/mod不安装/fullClone:false热冷均核对。identity三包源码/ZIP/实际加载一致，全browser/server关闭。

3c77b23时点限制（执行预算现已由[后续分项](clone-execution-budget-revision-20261126.md)补齐）：configure仅用于新操作；已准备的workflow请求继续冻结。给已有pending操作显式修订执行预算并保留原child/历史的接口尚未实现，不能冒称“现有操作可直接调大后续接”，也不能用新建workflow隐式重放当前来代替。此项为下一核心补齐。
