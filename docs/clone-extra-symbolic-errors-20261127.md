# 槽位 C 故障原因使用符号码

修复局部 `e.code || e.name` 把浏览器 DOMException 数值 code 当作故障原因或最外层错误码的问题。现在只接受非空字符串 code，否则采用符号 name；普通未知 Error 使用模块错误码。成功、CAS、写入、取消、人工重试和回执格式不变。

真实 DOMException 单元反例先得到 22 和 18，修复后为 QuotaExceededError 和 SecurityError。旧失败回执中的数值 code 仍按原校验读取，可人工接续，不重写历史。28/28 定向测试通过。

最终完整回归1107/1107通过。build/p6-clone-extra-errors-001、game-clone-extra-errors-002三包实际启动通过；backup-only和combined实测DOMException.code=18，返回SecurityError字符串，当前完整会话不变，未新建CloneRecovery/CloneLoadedExtraRemoval/LoadedSlots库。源码/ZIP/加载和全部关闭身份为identity-clone-extra-errors-20261127.json。001的数值输出曾用预期常量，保留；002改为读取实际对象字段，以002为准。此smoke不能替代已单独完成的C恢复和冷启动验收。
