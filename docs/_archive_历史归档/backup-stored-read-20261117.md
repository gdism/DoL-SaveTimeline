# 独立备份模块只读访问原冻结附件

P5/C05/C06 分项：`backup.readStoredTimelineAttachment(selection,budgets,options)`，selection 精确包含 backupId/recordSha256/payloadSha256/revision，六组附件预算显式提供并在IO前冻结。

复用现有 append-once 侧库驱动、完整持久附件核验和纯链审核。服务只给持久读取器传 read 驱动，不暴露 persist/insert/complete，不创建实时 Timeline 库、writer或记录器。构造懒执行；原侧库不存在时只读打开会拒绝创建。先读正常记录、读取侧库、校验记录/正文/完整链、再读正常记录确认来源未变。旧附件不更新，当前 pin 修订按精确选择绑定。游戏/实时优先，取消/销毁/未知协议/坏记录无部分结果。

实际 game-backup-stored-read-001 仅backup-only：先完整检查第2项真实下载的v6，再在新Owned origin直接安装其中原normal/payload/request及sidecar夹具；这是测试准备，不是产品导入。实际完整读回与原wire/侧库SHA一致、ready且固定revision3，所有观测到的产品事务readonly，仅Backup和TimelineAttachments两库，无回溯模块/Timeline库。陈旧选择和取消拒绝，真实侧库损坏拒绝并恢复夹具，游戏不变。独立只读同ZIP检查仍通过，资源closed，当前source/bundle/ZIP/loaded身份一致。

下一接全库收集的显式冻结附件选项，再做完整内容协调/全部设置和受保护克隆/首载。31+2/完整E09/58项仍未结项。Q6已确认1000条待写缓冲，字节、刷写、满处理仍待逐条。
