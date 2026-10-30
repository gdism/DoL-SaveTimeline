# AutoBackup 模块化开发

目标：最新31项及两项新增要求；已完成M0基础，正在实施M1。仅备份、仅回溯、组合三种源码分别打包，无必须安装的第三个公共mod。

## 当前可用

三个最小程序提供 inspectGame / status / dispose。备份模块另提供 captureNativeSave({historyDepth:'all'})，只返回包含完整原生历史的 .save 文本；调用方必须明确选择范围，目前不代替产品默认值。
启动和检查不写数据库、不创建备份、不记录回溯、不改原生帧上限、不联网。
这是开发程序，不是可替代1.0.0的功能完整发行版。

编解码支持 Date、Map、Set、RegExp、undefined 等值；实际运行状态中的函数、访问器、循环/共享引用返回明确失败。旧文件的函数恢复表达式可原样保留并重新封装，读取时不执行；尚未验收这些旧文件的完整恢复。
M0完成时14项隔离测试通过；0.5.12.13 游戏副本中的三个包通过 Loader 实际加载、源码哈希和模块独立启动检查。实际游戏检查排除了原嵌入mod，未覆盖 Android、正式UI或回溯。
详见 [M0实施记录](docs/M0-实施记录.md)。

M1新增 enumerateSlots(['idb','legacy']) 与 readSlot(slotRef, expectedRevision)：按后端枚举真实槽位，逐槽返回正常.save文本、长度和SHA-256。选择时保存清单中的revision，导出读取时传回；槽位变化、损坏和缺元数据均明确报错。清单外层ok表示已生成报告，必须另查backends和slots中每项状态；不能把含失败项的报告当完整成功。
新增8项测试通过，累计22项；实际游戏的独立配置中，IDB手动槽、legacy自动槽及手动slot0的合成样本读取通过，游戏及槽位不变，onSave/onLoad均未触发。详见 [M1槽位读取记录](docs/M1-槽位读取.md)。

隐式库新增 storeNativeSave / listImplicit / readImplicit，以及 prepareNativeExport / requestNativeDownload / releaseNativeExport。写入单份已冻结.save，事务提交后回读验证，再发布；相同请求幂等，未验证条目保持暂存。无回溯包可生成ready条目，组合包当前只能生成待补链主体并单独导出正常.save。
累计34项测试通过；真实IndexedDB并发/中止、重载续作、损坏拒绝与实际下载SHA核对通过。详见 [M1隐式库与导出](docs/M1-隐式库与导出.md)。

mod清单与可取本体新增 inspectMods / collectMods，保持实际加载顺序，明确repacked/缺件状态及partial决定。累计42项测试通过，实际Loader无业务脚本测试包重新打包及GC缺件检查通过。详见 [M1 mod采集](docs/M1-mod采集.md)。

prepareFullExport / requestExportDownload / releaseExport可将本次明确选择的冻结.save与mod内容导出完整ZIP；必需清单、每项SHA、缺件stop/明确partial及取消均已接入。累计50项测试通过，实际浏览器的槽位→隐式主体→ZIP下载及独立解析核对通过。详见 [M1全量ZIP](docs/M1-全量ZIP.md)。

高级小按钮已接入原生侧栏，支持槽位/现存隐式正常主体/mod信息及本体的选择、分组与总全选三态、revision变化提示、取消和明确缺件决定。准备后需要再次点击下载；启动不枚举或创建备份，不持久化选择。累计54项自动检查通过；三包实际加载、两个备份包的键盘/窄屏及真实ZIP下载核验通过，使用隔离合成数据和受控无剧情DOM场景。详见 [M1高级内容选择](docs/M1-高级内容选择.md)。

当前进度已接入 inspectCurrentProgress 和一次性token，captureNativeSave同步检查Engine空闲、绑定来源、防输入/重复进入，失败/取消清理后才进行异步归档。累计63项自动检查通过；两个备份包在真实引擎的125帧合成来源中完成UI导出、实际ZIP下载及独立解析，缺件决定时不会重新采集已固定文本。它不是全局Engine锁、跨源原子读或完整游戏恢复证明；基线、设置/日志仍禁用。详见 [M1当前进度采集保护](docs/M1-当前进度采集保护.md)。

setImplicitPinned提供正常隐式条目的固定/取消固定，核对详情revision、原子比较元数据和正文、提交后回读；旧版本、暂存或损坏拒绝修改。累计69项检查通过，真实IndexedDB并发/中止及重载持久化通过。侧栏设置中的二级隐式管理页已接通分页、已加载页面筛选、详情回读、固定和正常.save准备/真实点击下载，隔离102条样本及关闭资源清理通过。删除、全库筛选和保留策略尚未完成。详见[M1隐式备份管理](docs/M1-隐式备份管理.md)。

运行 node --test tests/*.test.cjs。
构建 python scripts/build.py --out 新输出目录；拒绝覆盖已有输出。

## 尚未决定

Q1基线时点/范围、Q2附件范围/更新时间、Q3首次发布形式、Q4默认开关和数值、Q5高级选择记忆与默认、Q6自动日志节奏均未确定。
M1的基线、手动隐式流程、进一步协调、隐式管理/保留及其他内容源整合仍未完成；M2—M6尚未实施，58项计划验收并未因此通过。
