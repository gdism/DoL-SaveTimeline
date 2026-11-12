# 持久运行日志JSONL准备

2026-11-13，I01/P3最小接口，完整日志UI/全量包整合/backup-only日志及Q6自动保存仍待。

`prepareRuntimeLogJSONL({maxEntries,maxBytes},{signal})` 显式准备当前游戏命名空间的持久日志。条数1—20000、UTF-8字节1—16MiB是技术允许范围，两个值均须调用方填写，不是默认档位。返回ab2-runtime-log-jsonl-v1、NDJSON MIME、逐行JSON文本/末尾换行、条数、实际UTF-8字节数和SHA-256。每行仍为已有schemaVersion1事件，含环境变化；不是游戏恢复授权或完整游戏状态包。

采用一个readonly事务取得快照，核对events主键/唯一scope-time索引及对象/索引总数，再只遍历当前scope；同namespace历史环境可保留，外namespace不输出，scope与environment.namespace不匹配拒绝。坏行/缺索引/漏索引/超预算/取消/环境变化无部分产物。准备后才完成的写入在下一次准备可见。无自动开启日志、刷写、下载、删除或格式迁移；未刷写输入排除，返回pendingIncluded:false和起止数量。停用日志后仍可显式准备已有持久事件。

游戏/实时工作优先，准备期间到读取边界发现繁忙即拒绝并等待手动重试，不后台循环。仅允许一个准备任务；dispose取消读取并拒绝迟到结果。逻辑条数/字节预算不代表总heap或任意大库计数成本上界。

7新专项和375/375关联检查通过；p3-runtime-jsonl-001/game-runtime-jsonl-001三包及新PID passed/closed，runtime-jsonl-identity-001.json核对源码/ZIP/初始/冷身份。真实readonly快照排除在途新writer/下一次可见，中文换行/字节/SHA、外namespace排除、坏来源行/漏createdAt索引拒绝且还原测试原件、游标处取消无产物、待保存数量及游戏不变；冷进程日志预算未自动启用而持久日志可准备。旧日志实际故障/原输入重试/两次环境变化亦回归。

消除导出分页混入后写记录、漏索引假完整、中文字节错算和顺便刷写待保存输入的风险。尚无实际下载入口、自动节奏、跨环境导入及完整I01验收。
