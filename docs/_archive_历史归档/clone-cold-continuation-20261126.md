# 已知冷采用配置的克隆续接（分项）

在runCloneWorkflow重试时，仍跳过已经持久证明成功的current应用；有效配置组件只额外认可源包或原保护包中真实active记录的冷采用中间态。

必须同时满足：startup phase applied且不在途、真实adopt回执activationRevision/activationSha256与已校验active原行一致、当前持久active精确等于源或保护包原行、当前有效设置整套等于已知候选（共享容量仍只允许候选已知值）。不满足则保留CONFIGURATION_CHANGED，不以相同版本/相近参数/仅一个revision猜测。不接受未知第三份持久记录或任意人工设置变化。

startup inspect新增activationSha256，来自实际adopt成功回执，不冒用早先读取的selection SHA；原自动事件/空闲让行/不轮询不变。持久配置普通快照/原激活记录不被覆盖为当前有效参数，最后两模块全部settings严格回读来源当时值。

26关联通过，含来源冷激活、已知C激活先采用后源行接收、错phase/hash/revision/原行/人工更改拒绝、真实adopt SHA来源及原协调/操作日志围栏。复用943全回归126文件基准，不冒称重跑全套。backup最小操作日志补充冷证据/执行attempt和journal等有限元数据，无正文。

实际第一组game-clone-cold-001三包及新PID通过：真实current回执故障、新步后重试、仅一次current-armed；新PID源激活6100→显式续接源有效6200成功，新步和旧路径/原事件/原生C保持、进程关闭。最终build/p6-clone-cold-002/game-clone-cold-002采用完整源/保护候选识别，最终三包及新PID完整通过：新步/原事件/原生C/前次路径保留，core-verified续接成功，identity-clone-cold-20261126.json核对三包源码/ZIP/实际加载一致，browser/server全关闭。

下一：旧准备句柄重启丢失后的显式重新准备（不自动重放）；已确认来源真实首载记录优先、旧包缺询问记录不补问的真实状态运输/成功发布、必要玩家入口/非空整套克隆验收。第一版未完成，31+2/完整E09/58保留。
