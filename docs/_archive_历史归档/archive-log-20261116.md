# 全量内容容器的操作日志接入

2026-11-16晚间持续轮第1项。显式prepareFullExport请求可增加runtimeLog，接收prepareRuntimeLogJSONL生成的持久快照内容；不自动启用、flush或下载日志。带日志使用packageVersion2，独立logs/rewind.jsonl与logs/rewind.json，两份长度/SHA/条目与选择绑定，v1原输出不改且仍严格兼容。只有日志的显式包可用，零事件不造事件。

日志元数据按当前已实现格式验证，最高20000条/16MiB技术范围沿用现有日志准备；UTF8字节/SHA、每行纯JSON格式、来源namespace、时间/ID顺序和唯一ID全检，32行让出一次，取消/游戏/实时优先。旧schema1仅namespace环境仍可读，已有环境变化记录保留原版本/浏览器；未知字段/脚本复活/重排/重号/错误来源拒绝，不执行输入内容。日志说明不能遮蔽JSONL正文，未知容器版本不容错放行。

pendingIncluded始终false，起止待写数量保留，有待写时LOG_PENDING_EXCLUDED提示；未把未持久事件自动丢弃或称全部日志。durableSnapshot/indexCoverage为来源声明，recordsVerified只证明包内字节和记录符合格式，sourceAuthenticated/durableOriginAuthenticated为false，不以SHA认证来源。导入检查不写日志库、不恢复游戏/mod/设置、不声称完整克隆。

38项archive/profile关联（新增5项）通过；archive-log-tests-002-20261116.txt。全套682项/82文件通过：archive-log-regression-001-20261116.txt。build/p5-archive-log-001及game-archive-log-001三包passed/closed，正常/槽位/mod/显式缺件/真实ZIP下载仍过；组合包3条真实持久日志，backup-only1条明确Owned运输夹具，不能把夹具说成该包已实现运行日志。下载后产品inspect与独立JSZip3.10.1 CRC、所有entrySHA、说明/正文及JSONL条数/摘要核对通过；无冷进程专项外推。身份见identity-archive-log-20261116.json。

下一设置与全部回溯附件整合、完整全量跨库克隆/成功后发布询问记录与配置、首载及完整E09/31+2/58验收。日志自动保存Q6/backup-only真实日志及界面勾选未由本项实现，不新增默认或自动下载。
