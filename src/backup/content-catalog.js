// Scope definitions only. A catalogue entry is never evidence that its content was collected.
function backupContentCatalog() {
    return Object.freeze([
        ['environment', '游戏环境信息', true],
        ['current-progress', '当前进度与完整会话', false],
        ['all-game-slots', '全部游戏槽位', false],
        ['all-implicit-backups-and-stored-attachments', '全部隐式备份与已保存附件', false],
        ['all-mod-metadata-and-available-packages', 'mod信息与可取得本体', false],
        ['whole-live-timeline', '当前完整回溯库', false],
        ['module-settings', '模组设置', false],
        ['durable-and-frozen-pending-operation-logs', '操作日志（含已冻结待写内容）', false],
        ['independent-loaded-save-library', '已载入存档库', false]
    ].map(([id,label,alwaysIncluded])=>Object.freeze({id,label,alwaysIncluded,requiredForFullExport:true})));
}

// Caller supplies an already copied request. Availability policy stays in the runtime plan.
function backupFullContentSelection(v) {
    return {requestId:v.requestId,native:{includeCurrent:true,includeCurrentSession:true,includeImplicitRecords:true,includeStoredAttachments:true,includePhysicalAttachments:true,attachmentBudgets:v.attachmentBudgets},mods:{packages:true,names:'all'},logModules:['backup','rewind'],historicalSettings:true,configurationModules:['backup','rewind'],persistentConfigurationModules:['backup','rewind'],liveTimelineBudgets:v.liveTimelineBudgets,runtimeLogBudget:v.runtimeLogBudget,missingPolicy:'stop'};
}

function backupContentDescription(scope) {
    if (scope === 'full') return backupContentCatalog().map(item=>item.label).join('、');
    if (scope === 'native-bodies') return '当前进度、全部游戏槽位和全部隐式正常存档主体；不含独立完整会话、mod、设置、日志或回溯链';
    if (scope === 'selected') return '仅勾选的正常存档主体、mod与已实现模块组件；不是全量克隆';
    throw new Error('Unknown backup content scope');
}

// Component choices describe implemented AutoBackup settings, not arbitrary installed mods.
function backupSelectableComponents() {
    const rows = [];
    for (const module of ['backup','rewind']) {
        const name = module === 'backup' ? '备份模块' : '回溯模块';
        for (const [kind,label,category] of [
            ['logs','操作日志（含冻结待写内容）','durable-and-frozen-pending-operation-logs'],
            ['runtime','当前运行配置','module-settings'],
            ['persistent','已保存配置快照与激活记录','module-settings']
        ]) rows.push(Object.freeze({key:'component:'+kind+':'+module,kind,module,category,label:name+' · '+label+'（准备时核验）'}));
    }
    return Object.freeze(rows);
}
