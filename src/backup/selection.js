// No storage or default policy. Only choices made against this inventory survive refresh.
function createBackupSelection() {
    let items = [], selected = new Set();
    function replace(next) {
        const previous = new Map(items.map(item => [item.key, item]));
        selected = new Set(next.filter(item => item.available && selected.has(item.key) &&
            previous.get(item.key)?.revision === item.revision).map(item => item.key));
        items = next.slice();
        for(const item of items)if(item.requires&&!selected.has(item.requires))selected.delete(item.key);
        if (!selected.has('mod-info')) for (const item of items) if (item.group === 'mods') selected.delete(item.key);
    }
    function choose(key, value) {
        const item = items.find(item => item.key === key);
        if (!item?.available) return false;
        if(value&&item.requires&&!choose(item.requires,true))return false;
        if (value) selected.add(key); else {
            selected.delete(key);
            for(const child of items)if(child.requires===key)selected.delete(child.key);
        }
        if (value && item.group === 'mods') selected.add('mod-info');
        if (key === 'mod-info' && !value) for (const body of items) if (body.group === 'mods') selected.delete(body.key);
        return true;
    }
    function state(group) {
        const available = items.filter(item => item.available && (!group || item.group === group));
        const count = available.filter(item => selected.has(item.key)).length;
        return { disabled: !available.length, checked: !!available.length && count === available.length,
            indeterminate: count > 0 && count < available.length, count: count, total: available.length };
    }
    return Object.freeze({
        replace: replace, choose: choose, state: state,
        chooseAll: function (value, group) { for (const item of items) if (!group || item.group === group) choose(item.key, value); },
        items: () => items.slice(), has: key => selected.has(key),
        snapshot: () => items.filter(item => item.available && selected.has(item.key)).map(item => Object.assign({}, item,
            item.slotRef ? { slotRef: Object.assign({}, item.slotRef) } : {}))
    });
}

function enumerateBackupChoices(api){
    const backends=['idb','legacy'];
    return typeof api.enumerateSlotRevisions==='function'?
        api.enumerateSlotRevisions(backends):api.enumerateSlots(backends);
}
async function verifySelectedSlotRevisions(api,saves){
    const selected=saves.filter(s=>s.kind==='slot');
    if(!selected.length)return true;
    const result=await enumerateBackupChoices(api);
    if(!result.ok)return false;
    const key=ref=>JSON.stringify([ref.backend,ref.kind,ref.id]);
    const slots=new Map(result.value.slots.map(row=>[key(row.slotRef),row]));
    return selected.every(s=>{
        const row=slots.get(key(s.slotRef));
        return row?.status===(typeof api.enumerateSlotRevisions==='function'?'observed':'readable')&&!!s.sourceRevision&&row.revision===s.sourceRevision;
    });
}
