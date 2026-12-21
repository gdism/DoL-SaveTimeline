# 槽位 C 移除 pending 的新进程人工接续

build/p6-clone-loaded-extra-cold-001 与 game-clone-loaded-extra-cold-001 实际通过。热阶段先完成父克隆，再触发两槽写入批次第二 put 故障（整批回滚），随后让正文写入成功但 verified 回执 quota，保存真实 pending 和固定计划后关闭进程。

后台保护 ZIP 未改动，包含原 C 的完整会话。实际先保护冷启动后的当前，再恢复原 C，继续四步精确捕获/落盘校验；原 live 节点可读，删除标记、冻结后 D 和原生槽位保持。该场景验证 API 新 PID 边界；玩家 DOM 动作范围见前一分项，不把本 API 路径当作新 DOM 实测。

新增两个测试：提交后读回前出现较新保存，旧 pending 重试拒绝；owner 在 armed 后销毁，不清待处理 C。相关定向17项通过。身份/实际加载/ZIP及全关闭证据：identity-clone-loaded-extra-cold-20261127.json，包含上一分项仅文案修改后的最终源码。完整回归结果见活动规划及 TASK。
