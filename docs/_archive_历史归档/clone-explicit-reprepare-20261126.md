# 克隆未应用当前进度的显式重新准备

reprepareCloneWorkflowCurrent只处理已知safety-ready/application-refused/application-compensated的原child。ready父保护、原源ZIP/current/header SHA与原child持久计划重新核验，已应用返回CURRENT_ALREADY_APPLIED，application-armed/recovery-pending或未知结果拒绝。操作与run共用同workflow WebLock和本地互斥。

先释放可释放的旧内存句柄（冷重启已丢失可接受），追加current-repreparing；重新捕获完整当前安全副本，建立新child不可变父子计划，再以CAS追加current-reprepared及新pointer。保留旧child/安全副本/原事件；接口自身不应用当前进度，之后仍需显式run与原恢复服务K2核对。新pointer发布失败保留原pointer、追加pending且不应用任一准备。事件发布提取共用函数，减少重复。

18项data/plan/workflow关联通过；后补新child发布故障后9项workflow定向通过。复用943全回归/126文件基准，不冒称再次全套。实际build/p6-clone-reprepare-001、game-clone-reprepare-001：current-armed前注入真实IDB配额故障形成未应用child，真实新PID丢失内存句柄，先run拒绝；再显式重准备，核对旧副本SHA未变、新副本wire等于当时完整current，随后显式恢复/两类配置/实际续玩。最终三包/新PID全部通过：旧句柄丢失先拒绝，显式新child与新完整安全副本核对通过，旧副本SHA保留；实际恢复/两类配置至core-verified、4步/前次节点/原事件/原生C保持；identity-clone-reprepare-20261126.json三包源码/ZIP/实际加载一致，browser/server全关闭。

下一继续已确认首载记录来源优先、旧包缺记录不补问的真实可运输状态及成功发布，必要玩家入口与非空整套跨设备验收；不改原生槽位、不自动重放、不缩减31+2/完整E09/58，第一版未完成。
