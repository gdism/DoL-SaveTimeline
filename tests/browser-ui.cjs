// Runs exclusively in check-game's fresh browser and synthetic, task-owned slots.
module.exports = async function exerciseBackupUI(stage) {
    const api = window.AutoBackup2Backup, sc = window.SugarCube, stringify = JSON._real_stringify.bind(JSON);
    const byId = id => document.getElementById('ab2-backup-' + id);
    function ensure(value, reason) { if (!value) throw new Error(reason); }
    const rows = () => Array.from(byId('panel').querySelectorAll('input[data-key]'));
    const row = key => rows().find(node => node.dataset.key === key);
    function choose(key, value) { const input = row(key); ensure(input && !input.disabled, 'Unavailable choice: ' + key); if (input.checked !== value) input.click(); }
    const signature = () => stringify({ history: sc.State.history, variables: sc.State.variables, index: sc.State.activeIndex, qc: sc.State.qc,
        expired: sc.State.expired, seed: sc.State.prng.seed, pull: sc.State.prng.pull });
    const slotSignature = async () => stringify({ idb: await idb.getAllSaves(), details: await idb.getSaveDetails(), legacy: sc.storage.get('saves') });
    async function settled() {
        const until = performance.now() + 25000;
        while (byId('refresh').disabled && performance.now() < until) await new Promise(resolve => setTimeout(resolve, 30));
        ensure(!byId('refresh').disabled, 'UI operation did not settle');
    }
    if (stage === 'initial') {
        ensure(document.querySelectorAll('#ab2-backup-ui').length === 1, 'Backup UI missing or duplicate');
        ensure(byId('main').disabled && byId('panel').hidden && rows().length === 0, 'Startup made a selection or read inventory');
        ensure(!(await indexedDB.databases()).some(database => database.name === 'AutoBackup2.Backup'), 'Startup opened backup database');
        ensure(byId('advanced').previousElementSibling === byId('main'), 'Small button is not adjacent');
        return { status: 'passed', noStartupInventoryOrDatabase: true, noDefaultChoice: true, adjacentButtons: true };
    }
    if (stage === 'current') {
        const name='AutoBackupOwnedCapture',element=document.createElement('tw-passagedata');
        element.setAttribute('tags','');element.textContent='Owned inert capture fixture';
        const Passage=sc.Story.get('Start').constructor;ensure(sc.Story.add(new Passage(name,element)),'Owned inert passage registration failed');
        const history=Array.from({length:125},(_,n)=>({title:name,pull:n+1,variables:{saveId:987654,saveName:'Owned current',value:n,ironmanmode:false}}));
        sc.State.unmarshalForSave({history:history,index:124,idx:1,seed:'owned-current-seed',expired:['owned-expired']});
        ensure(sc.Engine.isIdle(),'Engine not idle before owned current capture');
        let onSave=0,onLoad=0,attempted=0,nested;
        const saved=()=>onSave++,loaded=()=>onLoad++,originalAllowed=sc.Config.saves.isAllowed;
        sc.Save.onSave.add(saved);sc.Save.onLoad.add(loaded);
        const trigger=document.createElement('button');trigger.hidden=true;trigger.onclick=()=>attempted++;document.body.appendChild(trigger);
        try {
            const before=signature();
            sc.Config.saves.isAllowed=()=>{trigger.click();nested=api.captureNativeSave({historyDepth:'all'});return originalAllowed();};
            const inspected=api.inspectCurrentProgress();ensure(inspected.ok,'Owned current inspect failed: '+stringify(inspected));
            const capture=api.captureNativeSave({historyDepth:'all',token:inspected.value.token});
            ensure(capture.ok&&capture.value.summary.historyCount===125,'Owned real engine capture lost history');
            ensure(nested.code==='CAPTURE_BUSY'&&attempted===0,'Synchronous DOM/reentry guard failed');
            trigger.click();ensure(attempted===1,'Synchronous guard leaked after capture');
            sc.Config.saves.isAllowed=originalAllowed;
            ensure(before===signature()&&onSave===0&&onLoad===0,'Owned current capture activated or changed game');
            const selection=api.inspectCurrentProgress();sc.State.variables.changedAfterSelection=true;
            const stale=api.captureNativeSave({historyDepth:'all',token:selection.value.token});
            ensure(stale.code==='SOURCE_CHANGED'&&!stale.value,'Changed active variables exported from stale choice');delete sc.State.variables.changedAfterSelection;
            window.__ab2CurrentUI=true;
            return {status:'passed',historyCount:125,nativeInputGuard:true,reentryRejected:true,guardReleased:true,staleChoiceRejected:true,onSave:onSave,onLoad:onLoad,sourceUnchanged:true};
        } finally {sc.Config.saves.isAllowed=originalAllowed;sc.Save.onSave.delete(saved);sc.Save.onLoad.delete(loaded);trigger.remove();}
    }
    if (stage === 'select') {
        ensure(!byId('panel').hidden, 'Keyboard did not open panel');
        ensure(document.activeElement === byId('refresh'), 'Opening did not focus first enabled control');
        const source = await api.readSlot({ backend: 'idb', kind: 'manual', id: '1' }); ensure(source.ok, 'Owned source missing');
        const hidden = await api.storeNativeSave({ requestId: crypto.randomUUID(), text: source.value.text, profileRef: null,
            sourceBackend: 'idb', sourceSlotRef: { backend: 'idb', kind: 'manual', id: '1' }, captureRevision: source.value.revision });
        ensure(hidden.ok, 'Owned hidden fixture not created');
        window.__ab2UIHiddenId = hidden.value.backupId;
        byId('refresh').click(); await settled();
        ensure(rows().length > 5 && rows().every(input => !input.checked), 'Refresh auto-selected content');
        if(window.__ab2SelectComponentsUI) {
            ensure(Number(byId('log-max-entries').value)===20000&&Number(byId('log-max-bytes').value)===16777216,'Confirmed editable log budgets differ');
            for(const key of ['component:logs:backup','component:runtime:backup','component:persistent:backup'])choose(key,true);
            byId('main').click();await settled();
            ensure(byId('main').textContent==='下载 ZIP','Pure component selection failed '+byId('message').textContent);
            for(const input of rows())if(input.checked)choose(input.dataset.key,false);
            window.__ab2PureComponentsPrepared=true;
        }
        choose('slot:idb:manual:1', true);
        ensure(byId('all').indeterminate && !byId('all').checked, 'Partial state missing');
        byId('all').click(); ensure(byId('all').checked && !byId('all').indeterminate, 'Select all missing');
        ensure(rows().filter(input => input.disabled).every(input => !input.checked), 'Select all included unavailable source');
        choose('mod-info', false);
        ensure(rows().filter(input => input.dataset.key.startsWith('mod:')).every(input => !input.checked), 'Metadata cancel kept bodies');
        ensure(byId('message').textContent.includes('已取消 mod 信息及本体'), 'Dependency cancellation not explained');
        choose('mod:AutoBackup2-Owned-Fixture-A', true); ensure(row('mod-info').checked, 'Body did not require manifest');
        byId('all').click(); if (byId('all').checked) byId('all').click();
        ensure(!byId('all').checked && !byId('all').indeterminate && byId('main').disabled, 'Clear all did not disable empty export');
        for (const details of byId('panel').querySelectorAll('details')) details.open = true;
        const focused = row('slot:idb:manual:1'); focused.focus(); focused.click();
        ensure(document.activeElement.dataset.key === focused.dataset.key && byId('panel').querySelector('details[data-group="slots"]').open,
            'Render lost keyboard focus or open details');
        byId('main').click(); ensure(byId('refresh').disabled, 'Preparation did not freeze controls');
        byId('cancel').click(); await new Promise(resolve => setTimeout(resolve, 100));
        ensure(byId('main').textContent === '备份' && byId('message').textContent.includes('已取消'), 'Cancelled old work replaced status or published download');
        // Change one owned legacy fixture after selection and require revision rejection.
        choose('slot:idb:manual:1', false); choose('slot:legacy:auto:auto', true);
        const original = sc.storage.get('saves'), changed = sc.storage.get('saves'); changed.autosave.title = 'Changed after UI selection';
        ensure(sc.storage.set('saves', changed), 'Owned stale fixture update failed');
        byId('main').click(); await settled();
        ensure(byId('message').textContent.includes('SOURCE_CHANGED') && byId('main').textContent === '备份', 'Stale slot produced export');
        byId('refresh').click(); await settled();
        ensure(!row('slot:legacy:auto:auto').checked, 'Changed revision stayed selected after refresh');
        ensure(sc.storage.set('saves', original), 'Owned fixture restore failed');
        byId('refresh').click(); await settled();
        choose('slot:idb:manual:1', true); choose('slot:legacy:auto:auto', true);
        const broken = sc.storage.get('saves'); broken.autosave.state.history[0] = null;
        ensure(sc.storage.set('saves', broken), 'Owned invalid fixture write failed');
        byId('main').click(); await settled();
        ensure(!byId('partial').hidden && byId('message').textContent.includes('legacy / auto / auto'), 'Unreadable selected slot was omitted without a decision');
        byId('partial').click(); await settled();
        ensure(byId('main').textContent === '下载 ZIP' && byId('message').textContent.includes('缺件包已准备'), 'Explicit missing-slot partial not prepared');
        ensure(sc.storage.set('saves', original), 'Owned invalid fixture restore failed');
        byId('refresh').click(); await settled();
        for (const input of rows()) if (input.checked) choose(input.dataset.key, false);
        choose('slot:idb:manual:1', true); choose('implicit:' + hidden.value.backupId, true);
        if(window.__ab2CurrentUI)choose('current',true);
        let frozenLogIntervalMs=null;
        if(window.__ab2SelectComponentsUI) {
            frozenLogIntervalMs=api.inspectAutomaticRuntimeLogging().value.intervalMs;
            for(const key of ['component:logs:backup','component:runtime:backup','component:persistent:backup'])choose(key,true);
        }

        choose('mod:AutoBackup2-Owned-Fixture-Z', true); choose('mod:AutoBackup2-Owned-Fixture-A', true);
        window.__ab2UIBefore = { game: signature(), slots: await slotSignature() };
        byId('main').click(); await settled();
        ensure(!byId('partial').hidden && byId('message').textContent.includes('AutoBackup2-Owned-Fixture-Z'), 'Missing body not named or no explicit decision');
        ensure(byId('main').textContent === '备份', 'Missing body silently published complete ZIP');
        if(window.__ab2SelectComponentsUI)ensure(api.configureAutomaticRuntimeLogging({intervalMs:frozenLogIntervalMs+1000}).ok,'Owned runtime parameter change failed');

        if(window.__ab2CurrentUI){
            ensure(window.__ab2UIBefore.game===signature(),'Current freeze changed source');
            sc.State.history[124].variables.value=999;sc.State.variables.value=999;
            window.__ab2UIBefore.game=signature();
        }
        byId('partial').click(); await settled();
        ensure(byId('main').textContent === '下载 ZIP' && byId('message').textContent.includes('缺件包已准备'), 'Explicit partial not prepared');
        ensure(window.__ab2UIBefore.game === signature() && window.__ab2UIBefore.slots === await slotSignature(), 'UI changed game or native slots');
        return { status: 'passed', triState: true, dependencyLinked: true, focusAndExpansionRetained: true, staleSourceRejected: true,
            refreshDroppedChangedSelection: true, cancellationPublishedNothing: true, frozenLogIntervalMs,pureComponentsPrepared:!!window.__ab2PureComponentsPrepared, missingSlotExplicitPartial: true, explicitPartial: true, gameAndSlotsUnchanged: true };
    }
    if (stage === 'downloaded') {
        ensure(byId('message').textContent.includes('已向浏览器请求下载'), 'Product did not report download request');
        ensure(byId('message').textContent.includes('请在下载列表确认落盘'), 'UI claimed unobserved disk success');
        const filename = byId('message').textContent.match(/[0-9a-f-]{36}\.zip/)?.[0]; ensure(filename, 'Download filename absent');
        ensure(window.__ab2UIBefore.game === signature() && window.__ab2UIBefore.slots === await slotSignature(), 'Download changed game or slots');
        return { status: 'passed', filename: filename, diskConfirmedByProduct: false };
    }
    throw new Error('Unknown UI stage');
};
