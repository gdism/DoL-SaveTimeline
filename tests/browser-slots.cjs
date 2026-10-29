// Executed only by --slots inside the runner's newly-created, owned browser origin.
module.exports = async function exerciseOwnedSlots() {
    const sc=window.SugarCube, api=window.AutoBackup2Backup;
    const parse=JSON._real_parse.bind(JSON), stringify=JSON._real_stringify.bind(JSON);
    function ensure(value,reason){if(!value)throw new Error(reason);}
    async function hash(text){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))),n=>n.toString(16).padStart(2,'0')).join('');}
    function stateIdentity(){return stringify({history:sc.State.history,variables:sc.State.variables,index:sc.State.activeIndex,
        expired:sc.State.expired,qc:sc.State.qc,seed:sc.State.prng.seed,pull:sc.State.prng.pull});}
    ensure((await idb.getAllSaves()).length===0,'Owned IDB game slots not empty');
    const existing=sc.storage.get('saves');
    ensure(existing===null || existing.autosave===null && existing.slots.every(s=>s===null),'Owned legacy slots not empty');
    ensure(sc.Story.domId==='degrees-of-lewdity','Unexpected legacy storage layout');
    const make=()=>({id:sc.Config.saves.id,idx:7,title:'Owned M1 fixture',date:123456,metadata:{saveId:54321,saveName:'Owned fixture'},
        state:{index:1,seed:'fixture-seed',expired:['old'],history:[
            {title:'Start',pull:1,variables:{saveId:54321,value:1,special:new Date('2020-01-01T00:00:00.000Z'),bag:new Set([1,2])}},
            {title:'Start',pull:3,variables:{saveId:54321,value:2,special:new Date('2020-01-02T00:00:00.000Z'),bag:new Set([2,3])}}
        ]}});
    const idbFixture=make(), details=Object.assign({},idbFixture);delete details.state;
    await idb.setItem(1,idbFixture.state,details);
    ensure((await idb.getItem(1))?.slot===1,'Owned IDB fixture write not verified');
    const slots=Array(sc.Save.slots.length).fill(null);
    ensure(slots.length>0,'No legacy slot capacity');slots[0]=make();
    ensure(sc.storage.set('saves',{autosave:make(),slots:slots}),'Owned legacy fixture write failed');
    let onSave=0,onLoad=0;
    const saveObserver=()=>{onSave++;},loadObserver=()=>{onLoad++;};
    sc.Save.onSave.add(saveObserver);sc.Save.onLoad.add(loadObserver);
    try {
        const beforeState=stateIdentity();
        const beforeIDB=stringify({saves:await idb.getAllSaves(),details:await idb.getSaveDetails()});
        const beforeLegacy=stringify(sc.storage.get('saves'));
        const inventory=await api.enumerateSlots(['idb','legacy']);
        ensure(inventory.ok,'Slot inventory failed');
        ensure(inventory.value.backends.every(b=>b.status==='available'),'Backend unavailable');
        const readable=inventory.value.slots.filter(s=>s.status==='readable');
        ensure(readable.length===3,'Expected exactly three readable fixtures');
        const receipts=[];
        for(const item of readable){
            const r=await api.readSlot(item.slotRef,item.revision);
            ensure(r.ok && r.value.status==='readable','Selected fixture read failed: '+stringify(r));
            const wire=parse(LZString.decompressFromBase64(r.value.text));
            ensure(wire.id===sc.Config.saves.id && wire.idx===7 && wire.metadata.saveId===54321,'Fixture identity/metadata mismatch');
            ensure(wire.state.history.length===2 && wire.state.index===1 && wire.state.seed==='fixture-seed','Fixture history mismatch');
            ensure(wire.state.history[1].variables.value===2 && wire.state.history[1].pull===3,'Fixture frame mismatch');
            ensure(wire.state.history[1].variables.special[0]==='(revive:date)' && wire.state.history[1].variables.bag[0]==='(revive:set)','Fixture special types lost');
            ensure(wire.state.history.every(m=>!Object.hasOwn(m,'baddies')),'Encoded IDB traces retained');
            ensure(await hash(r.value.text)===r.value.sha256,'Output SHA mismatch');
            receipts.push({slotRef:item.slotRef,sha256:r.value.sha256,bytes:r.value.byteCount,historyCount:2});
        }
        const afterIDB=stringify({saves:await idb.getAllSaves(),details:await idb.getSaveDetails()});
        const stable=beforeState===stateIdentity() && beforeIDB===afterIDB && beforeLegacy===stringify(sc.storage.get('saves'));
        ensure(stable && onSave===0 && onLoad===0,'Read-only game/backend invariant failed');
        return {status:'passed',backends:inventory.value.backends,receipts:receipts,gameAndSlotsUnchanged:stable,onSave:onSave,onLoad:onLoad,
            nativeFullGameRestore:'not-executed',fixtureScope:'synthetic data in owned origin only'};
    } finally {sc.Save.onSave.delete(saveObserver);sc.Save.onLoad.delete(loadObserver);}
};
