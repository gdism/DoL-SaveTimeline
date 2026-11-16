# 备份模块的完整链附件只读核验

2026-11-16晚间持续轮第6项。backup.verifyPortableTimelineAttachment(wire,normalText,budgets,options)共享既有normal绑定、gzip解压和七表逐项完整审计，核对正常主体、双时点、截止记录、所有可读取分支与节点/原生窗口，不信附件自报complete或摘要。只返回校验事实，不创建Timeline/原正常库、获取writer、导入或应用状态。sourceAuthenticated/fullGameClone/stateApplied/persistentDataWritten/writerCapabilitiesImported保持false。

共享读取需要的纯类型/差分/schema/虚拟repository与frozen/compression/binding/attachment定义，预算校验原封抽到shared/timeline-read-budgets.js。没有把Timeline存储工厂、recorder或自动历史控制器带入backup-only。虚拟repository仅使用冻结只读driver，无写能力对外暴露。预算仍调用者明确提供，没有新增未决缺省；输入冻结、精确schema、所有来源/SHA/时点、取消/销毁/环境及游戏/实时优先检查沿用原实现，未知优先级拒绝。

新增4项单位覆盖：原表全清后直接及backup服务完整审计、0 DB、坏/重签名截止/正常时点/complete拒绝、getter预算/优先级/未知protocol、在途取消和dispose。关联最终45项：portable-timeline-tests-003-20261116.txt；原53读取关联另见001。全套704项/84文件：portable-timeline-regression-002-20261116.txt。

构建build/p5-portable-timeline-001，game-portable-timeline-001三包passed/closed；组合健康3+分支15+节点附件在原Timeline/正常库移除后，新backup公开入口与原rewind入口计数一致，坏截止摘要拒绝；新PID再次同样验证，未重建原库。identity-portable-timeline-20261116.json三包源码/bundle/ZIP/loaded一致。backup-only实际验证本次只涵盖独立加载与无提前写入，真实附件payload调用专项尚待，不能把组合实测外推到独立包；只读单位无DB证据独立保留。

失败保留：首次全套独立timeline-snapshot测试VM漏载抽出的budget，capture提前失败后测试无限等ready。只读定位并核对runner19524/child50376精确文件后，仅结束该子进程让原runner保留失败001；补独立fixture依赖与原等待测试5秒timeout，新45关联及全套002通过。默认CIM访问曾被拒绝，按本任务限定只读审批查询成功，不改系统权限或终止其他进程。

下一完整附件接入全量容器并强化backup-only真实payload核验、完整设置/受保护跨库克隆/首载与31+2/完整E09/58项最终验收；Q6默认启用已定，缓冲/刷写/积满仍逐条确认，不安装/发布或扩大清理。
