# 保护后的物理附件协调接收

`readClonePhysicalAttachmentCoverage`要求v13/v5内容绑定、原快照重建及存储完整性、描述摘要、分类计数一致；旧包未声明物理范围不冒充空库。数据协调先按保护中的固定源wire进行原子暂存，再执行既有bound审核/live/normal/独立库/原生归档/日志。正常原发布状态和孤立不发布规则保留，同ID不同内容拒绝。

原子子步骤的预期importId与receiptSha由源wire/record SHA、环境及原始行摘要确定，返回须精确匹配来源/行数/子ID/子回执并明确仅暂存，才写入统一step-verified事件。空物理快照以零行证明记录，不调用拒绝空包的写入API，也不制造写入回执。workflow只有物理子结果也匹配，才能推进data-verified和当前/配置/首载发布。

物理暂存接收复用该操作显式attachmentBudgets.snapshot，可在已有组件接口调整；各阶段单独计量，不是合计堆上限，ZIP限制保持。失败保留已提交行/回执/保护，返回pending等待人工；新协调实例完整重验并重跑幂等参与者，不自动撤回较新游戏进度。旧1～12不增物理步骤，旧计划哈希保持。

专项41/41通过，覆盖确定性子回执/错误行数与SHA/空快照/提交后回读失败和人工新协调实例续接；完整1244/1244通过（227430ms），无跳过。实际build/p6-clone-physical-001 / game-clone-physical-002通过，identity-clone-physical-20261130.json核对三包source/ZIP/实际加载与全部关闭。

实际已验：源为game-full-physical-002固定SHA原件，源combined profile；目标复用本任务backup-only profile加载combined，强制不同profile和独立origin；保护目标C/native/旧路径，物理子提交后的读回故障不得应用当前/发布source normal，pending期间继续4步；人工零side写接全量、原状态/配置/首载及完整当前，验证新安全副本含较新target；继续4步后历史复核不重放。该源为前一生产构建，尚不是同一最新构建的整套或新PID完整克隆验收；后续仍需补齐。

case001在送入分块阶段CDP响应超限，未进入业务夹具。原因是赋值返回累积全文；宿主改为仅回true，保留旧case，产品构建不变；case002重新隔离验证。已有profile按原管理契约复用，无新增profile或清理。

实际结果：物理子原子提交后回读故障导致父pending，4条side保留、源normal未发布、current未应用；pending期间4/4。人工续接side库0写，4份原normal metadata及正文/4条side等值，原pending2（无side1）保持、孤立不发布、target C和原生槽/旧RT路径保持；完整源current仅应用一次，新安全副本逐wire等于人工前较新target；配置和首载与来源一致。续玩4/4后再次直接核验整个workflow不重放旧current。

这里验证了独立profile中的完整核心克隆和一次受控子故障；来源为前一个构建的v13/v5，不冒称同一最新构建端到端、新PID完整恢复、所有设备/第三方mod/长期历史或完整E09通过。source包装的mod仅保留，不自动安装。管理回执作为本地权限材料明确不迁移，数据范围与缺失/未支持须继续报告。下一项补同构建源/目标和完整克隆pending后的新PID人工续接。
