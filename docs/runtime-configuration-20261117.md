# 已实现运行参数的只读快照

H03/P5 分项。两模块新增 captureRuntimeConfiguration(options)，覆盖日志启用/自动保存状态、可调间隔、共享及局部待写上限和是否跟随共享；回溯包再含历史提取参数/逐帧间隔、锚点/单节点重建policy、已校验缓存限制和实时/历史自动启用状态。未配置项保留null，不发明窗口/自动提交/写满等尚未确认默认。

新runtime-configuration记录schemaVersion1，精确module、module|namespace来源、游戏/引擎版本、捕获时刻和SHA256。参数在首次await前独立冻结；异步哈希期间取消/销毁/环境变化拒绝迟到结果。getter不执行、未知字段/非canonical数据/坏摘要拒绝。无持久revision、sourceAuthenticated:false，不把哈希当来源认证。capture仅捕获开始时参数，不因哈希期间用户改参数而偷换快照。

coverage implemented-runtime-parameters，当前不写配置库/游戏/设置，也未加入全量ZIP或执行跨环境应用；不是完整设置页面、未实现功能的预设或全游戏克隆。localLimits保留当前模块显式启用预算；usesSharedLimits=true时实际容量跟随sharedLimits，后续应用必须按此语义，不能把两份共享额度相加。

验证12关联及747全套/90文件通过。p5-runtime-configuration-001实际三包game-runtime-configuration-001核对当前policy/完整历史参数/日志默认与独立SHA、取消；调用期间0数据库open，游戏不变，browser/server全部closed。identity-runtime-configuration-20261117.json核对当前source/bundle/ZIP/loaded。本构建未重复默认日志故障/新PID案例；其产品逻辑未变，但不把上一构建实测说成当前重跑。

下一版本化ZIP运输/可选模块发现与明确所选清单接入、全部设置成功后应用、当前最新活库及受保护跨库克隆/首载/完整E09。完整31+2/58项仍未结项。
