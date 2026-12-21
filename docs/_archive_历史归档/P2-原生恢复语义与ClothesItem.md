# P2 原生恢复语义与ClothesItem有限适配

执行依据是最新P1真实类型与P2恢复语义要求。本分项提供有限类型适配和真实原生语义探针，没有暴露可直接应用状态的产品API，尚未接完整保护后恢复及补偿。

## 新健康来源与类型

旧真实20帧存档可用于类型/持久保护实验，但原生Save.deserialize时已发生npcPregnancyUpdater缺变量及Corrupted variables错误，不能作为健康游戏恢复验收。001/002记录该边界；003在健康新状态采集时拒绝未知原型，004定位为ClothesItem，均保留原证据。

当前游戏0.5.12.13正常Start→Start2/variablesStart2→Orphanage Intro原生流程得到健康状态。测试用实际原生play建立历史，再原生goTo/show保留未来帧，没有伪造State或忽略历史。未改游戏配置/帧上限，游戏既有5帧上限生效。

内部moment/session明确识别本版本已审计ClothesItem类：仅公开字段、constructor填充props和默认值，无继承、私有字段、原型方法。要求当前真实构造器规范源精确相符、原型链和自有constructor描述符相符、没有额外原型/构造器成员。代码中的规范源仅用于比较，不执行。

编码使用内部ab2-game-object有限类型标记dol-clothes-item-v1；解码只以Object.create(已核验原型)和独立递归字段重建，不调用构造器、不eval，不接受存档指定任意原型或构造器文本。对象数据仍受保留键/访问器/循环共享/深度限制。未识别类、改类、扩展原型和子类拒绝，普通.save默认数据工具不因此放宽；改变游戏机制后的适配需重新审计。

## 选定实验语义

完整会话的原生历史与当前渲染后活动变量是两层。实验先State.unmarshalForSave解码后的完整nativeState，再Engine.show重绘选中历史入口，最后回填独立active.variables及当前PRNG pull，完整会话再采集必须与原wire精确一致。重绘会运行原生passage事件及宏；不是Save.deserialize，不预设onLoad/onSave都触发或都不触发。所选样本qc=1，非1的QC处理与其他原生版本尚未验收。

只有最终短暂同步保护边界内才能应用这套动作；探针当前只在自有测试浏览器执行，没有替代安全副本持久化、最终K2比较、持久修改待办或补偿。

原生页面显示Play Time墙钟，导致字面文本随时间变化。对照仅规范化这个已定位字段，不宽泛忽略状态或错误。旧样本001/002的页面错误如实保留；健康005要求初始/重绘/继续页面均零错误、原生重绘与重复同初态继续的规范化文本一致。

## 验证与剩余

30项相关检查通过clothes-item-tests-001.txt（原28+2），包括实际类原型/字段/undefined/无构造默认化/独立性、拒绝篡改与getter不执行。私人构造器测试输入位于tests/private，不入Git；运行这些真实引擎测试仍需原有私人测试输入。

build/p2-clothes-item-001，game-restore-semantics-005三包passed/自有browser与server closed，源码重建bundle/包SHA/实际加载身份一致。健康原生5帧/index3/未来1帧，完整wire精确等值，分别比较84452、84662、84812个类型值（各新游戏随机初始化独立）。重绘及同初态继续均一致，页面零错误，所选样本onSave/onLoad=0；不推及所有自动保存配置或第三方mod。

没有实际受保护恢复API、持久application-attempted、修改后补偿、长期负载、每步差分或E09验证。本分项消除健康新状态的ClothesItem类型缺口并确定有限原生语义；P2/G01/G02及最小回溯里程碑均未完成。

后续进展：受保护完整会话恢复开发API已独立实现并验证，见[受保护完整会话恢复](P2-受保护完整会话恢复.md)。本文件记录本分项当时的验证边界；不以其历史“尚未接通”覆盖新分项状态，普通文件/ZIP/槽位和完整产品整合仍未完成。
