# 当前全回溯库可选连接与统一收集

P5/D01/C06分项。新只读协议 Symbol.for('AutoBackup2.live-timeline-provider') version 1，回溯模块发布 prepareLiveTimelineArchive；备份模块提供 prepareConnectedLiveTimelineArchive。预算在首次异步操作前独立复制，保留显式五组修改接口，不产生新产品默认；绑定当前document、namespace、游戏与引擎版本。迟到、撤销、替换、冲突、环境变化、取消或未知协议明确失败。原有历史/日志与运行配置协议保持兼容。

collectExportContent可显式选择liveTimelineBudgets。同步采集当前正常存档，随后按调用选择收集配置等内容，再准备当前全库并在备份模块本地重新验证全部闭包；成功后返回用于v8的liveTimeline及准确截止/counts。所选当前库不可用不能静默省略，包括partial策略。未选仍保留旧行为，仍为selected-content/fullClone:false；正常主体时点和链稍后冻结时点分别保留，旧冻结附件不更新。

首版关联测试的命名/参数误配及隔离VM缺真实copyReconstructionBudget依赖导致002/003失败，均保留证据；修正测试并加载实际timeline-repository定义后004通过，没有放宽产品校验。此新live协议的独立双ZIP正反加载及新PID尚未实测，不复用旧runtime协议结果冒称通过。

尚未实施：从此全量容器跨库写回、全部设置成功后应用与持久记忆、首载同页导入/强制全量，以及完整E09/31+2/58项验收。这里不是实际全游戏克隆，也不是点击下载或安装发布。
