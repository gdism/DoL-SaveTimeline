# 每步同步类型编码描述符复用

2026-11-16，当前任务限定交付。

类型编码对每个对象只收集一次完整属性描述符和有序可枚举键，删除Object.entries产生的逐属性成对数组及重复ownNames/keys扫描。仍检查隐藏getter、符号、共享/循环、保留键和Date/RegExp/Map/Set/游戏原型扩展，不使用普通JSON复制。

- game-native-baseline-001/rewind-only：独立单帧采集中位2.60ms；34节点冷读一致。
- game-native-baseline-001/combined：独立单帧采集中位2.55ms；34节点冷读一致。
- game-codec-descriptors-001/rewind-only：独立单帧采集中位2.60ms；34节点冷读一致。
- game-codec-descriptors-001/combined：独立单帧采集中位2.50ms；34节点冷读一致。

68个测试文件共538项全套回归通过（仅排除之前已过的单个大存档用例），实际三包配对/逐条冷读、身份/关闭通过。p4-codec-descriptors-001，P4/game-codec-descriptors-001。前后为不同运行时刻的小样本，不承诺稳定提升百分比或近原生验收完成。

消除风险：每步同步编码重复分配、优化破坏真实类型/既有格式。仍需多分钟大状态和历史竞争，以及其他版本/设备。
