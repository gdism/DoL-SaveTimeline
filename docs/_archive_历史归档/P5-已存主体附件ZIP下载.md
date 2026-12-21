# 已存主体与附件ZIP的显式准备下载释放

2026-11-16，当前任务限定交付。

新增prepareStoredTimelineDownload / requestStoredTimelineDownload / releaseStoredTimelineDownload / inspectStoredTimelineDownloads。准备调用要求显式maxHandles与maxRetainedBytes，无新增产品默认；异步前按最大ZIP预留句柄和字节，完成缩为实际字节，取消/失败释放预留，dispose取消晚到并回收URL，不自动淘汰旧导出。只在真实用户激活时请求下载，产品明确diskConfirmed:false；准备不触发下载。ObjectURL释放不删除存档，释放失败保留句柄可重试。

单元验证并发最坏字节预留、取消/失败/dispose不产生晚到URL、无用户操作拒绝、显式预算非法/不足及释放失败可重试。首轮夹具漏result.js失败保留，补依赖后通过，不修改产品保护。

本次消除只有内存ZIP没有可点击下载/生命周期预算的交付缺口。这里是公开开发接口和隔离测试按钮，完整管理页按钮/状态与全量导出产品整合仍待；非首载全量、游戏完整克隆或第一版完成。
