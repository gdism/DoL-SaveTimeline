# 独立两包可选只读连接与脚本路径隔离

2026-11-16，当前任务限定交付。

提供同document版本1的可选只读provider注册/动态发现，游戏命名空间/游戏版本/引擎版本首次读取绑定；备份服务dispose撤销注册并取消自有读，晚结果、环境变化、冲突和不兼容明确拒绝。独立回溯不需要Backup数据库，缺provider不读库；组合仍使用原私有连接，伪造全局AutoBackup2Backup不影响来源读取。协议不是认证或旧writer授权。

实际联测发现两个ZIP都声明script/entry.js，ModLoader把backup与rewind源码按该路径合并。现在各ZIP内部声明script/AutoBackup2-<profile>.js，源程序逐包唯一，保留本地构建entry.js及旧包。001/002失败SHA精确证明合并，003为测试错误强制要求combined pending警告（split的backup-only合法ready/absent），均保留且资源关闭。

544项全套回归通过；build/p5-module-bridge-002、game-split-modules-004实际安装两个独立ZIP、5帧提取/来源绑定/冷节点及窗口一致，两个实际源码和ZIP/新PID身份分别核验。game-optional-bridge-001三包独立/组合通过，独立回溯缺provider时未打开Backup库。全部浏览器/服务关闭。只读协议准备6项单测另通过；新的快照准备5项未计入本项544也未接产品。

消除风险：两个独立包无法合作、脚本同路径混合、缺provider误读数据库或晚结果误接。仍未验证反向实际加载次序/其他版本/动态重载；完整链附件与普通恢复/克隆仍未实现。
