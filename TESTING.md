# 本地测试

在仓库根目录运行 `python scripts/build.py`，再运行 `node --test tests/*.test.cjs`。构建输出目录必须为空。可选变量 `AB_BUILD` 指定测试读取的构建子目录，默认使用当前版本号。使用 Node.js 22 或更新版本和 Python 3。`tests/owned-browser-profile.test.cjs` 优先使用 `AB_TEST_ROOT` 下的 `test-runs` 目录，未设置时默认回退到仓库内的 `tests/private/test-runs`。

部分测试依赖未随仓库分发的材料。使用自行取得且版本匹配的本地游戏文件运行 `python tests/extract-jszip.py <HTML路径>`，准备私有 JSZip 测试输入。脚本会检查游戏文件哈希。可通过 `SAMPLE` 指定自有的有效存档文件运行外部 ZIP 测试及时间线浏览器脚本。

## 浏览器集成测试

仅对隔离的浏览器配置和副本运行。不同脚本（如 `scripts/check-rescue.cjs`、`scripts/check-timeline.cjs`、`scripts/verify-ui110.cjs`～`verify-ui121.cjs`、`scripts/assert-ui111.cjs`、`scripts/assert-ui120.cjs`）需要的输入有所区别。文件和目录使用本地绝对路径，勿提交样本、配置或运行记录。

| 变量 | 用途 |
| --- | --- |
| AB_TEST_ROOT、AB_TEST_OWNER | 专用验证目录与隔离身份（`check-timeline.cjs`、`assert-ui*.cjs`、`owned-browser-profile.test.cjs` 均读取 `AB_TEST_ROOT`） |
| AB_GAME_HTML、AB_MODS | 本地游戏 HTML 与模组样本目录（`check-rescue.cjs`、`check-timeline.cjs` 使用） |
| SAMPLE | 外部 ZIP 单测及 `check-timeline.cjs` 使用的自有有效 `.save` 样本路径 |
| AB_ORIGIN_ID | 同一批测试共用的 UUID |
| AB_INDEXEDDB | 测试用的只读 IndexedDB 来源副本 |
| AB_SAMPLE、AB_SAMPLE_SHA256 | 早期对照测试存档及其小写 SHA-256 |
| AB_SAMPLE_TITLE | 能唯一定位测试存档的标题片段 |
| AB_SAMPLE_PASSAGE、AB_REVISED_PASSAGE | 对照流程中预期的初始及推进后剧情页 |
| AB_CDP_LIB | 早期独立测试脚本所需的本地 CDP 工具路径 |
| AB_NODE | 旧版构建使用的 Node 可执行文件 |

部分历史场景还依赖固定的模组组合、历史帧数或测试前置状态，不能保证任意样本都能复现。
