# M1 mod清单与可取得本体

2026-10-29。本项是只读Loader适配，不自动安装、排序、下载或联网补包。仍为开发版接口。

inspectMods按已核对的getModListNameNoAlias实际加载顺序列出名称、版本、来源及元数据状态，返回加载清单的SHA-256 revision。此revision只描述加载清单，不证明整个运行环境在同一原子时点冻结。

collectMods要求显式packages、names（'all'或选定名称数组）、missingPolicy（stop或explicit-partial），可传expectedRevision；本体选择必然附带完整加载清单。逐个取得reader及reader.zip，分别处理失败，不用排序后的名称集合替代顺序。

当前Loader公开接口未提供可独立核验的原始压缩字节。本次只把实际可读文件重新写为ZIP并标repacked；byteSha256对应导出字节，contentSha256未知为null，不用Loader内部xxhash冒充SHA-256。不支持的ModPack标incompatible-api，GC或缺件标unavailable，原有元数据保留。

JSZip文件使用internalStream分块读取，检查展开量并支持取消，不一次性无界解压。初始技术上限为2048个mod、每包2048项、单文件32MiB、每包展开64MiB、本次包字节累计96MiB；超限明确失败，不等于玩家已确认的容量默认。实际更大包的兼容/性能尚未验收。

内层重打包和后续外层ZIP使用本任务ZIP32 STORE容器：UTF-8名称、CRC32、中央目录，无外部运行依赖；最多4096项、128MiB，拒绝重复/绝对/穿越/反斜线/控制字符路径及链接文件。CRC/复制按批让出事件循环，SHA另行真实计算；STORE不引入跨存档差分或玩家压缩档位。

检查boot.json名称/版本与实际加载信息一致；复制后核对文件引用/目录和reader仍一致，末尾重读加载清单revision。每份输出为独立字节。此检查不能证明其他mod对内存ZIP数据的任意原地改写都被原子冻结；跨来源协调仍待后续。取消或SOURCE_CHANGED不会降级成partial。

缺元数据或选中本体失败时，stop返回缺项且不宣称完整；explicit-partial返回completion:'partial'及missingItems。仅元数据仍可单独取得；缺件决定不能后台替用户接受。

新增8项测试通过，累计42项。独立JSZip 3.10.1解析器核对ZIP的CRC、UTF-8、二进制/空文件及真实SHA；另测路径/数量/取消、顺序、GC、不兼容、身份/清单变化、流式限额。

实际游戏0.5.12.13新建Edge配置中，两个无业务脚本的任务测试mod完成流式重打包；导出字节交Node侧固定哈希JSZip解析器核对并保留证据。释放一个测试ZIP后，名称/版本/加载顺序仍在；完整采集拒绝，显式partial保留另一份，取消拒绝发布，游戏签名不变。

game-mods-001测试器误以为实例constructor提供loadAsync，原失败记录保留；产品无此假设，修正为Node独立字节解析，复用未变构建。测试JSZip提取自固定游戏，保留原字节与哈希，只放tests/private，不进入Git或产品。

正式高级界面、全量ZIP整合、基线和完整恢复仍未完成；原整合包所有mod、ModPack、Android、大包/性能及自动网络运行监测均未据此宣称全部验收。

后续进展：所选正常.save与mod内容的ZIP整合已完成，见[M1全量ZIP](M1-全量ZIP.md)；上述本项完成时的范围记录保留。
