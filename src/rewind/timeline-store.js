// A tab owns only sessions it created. Imported and cold sessions are
// read-only until explicitly resumed as an independent local session.
function timelineStore(host) {
    let opening;
    function open() {
        return opening ??= new Promise((resolve, reject) => {
            const q = host.indexedDB.open(AB2_CONSTANTS.STORAGE.databases.timeline, 2);
            q.onupgradeneeded = () => {
                const db = q.result;
                const heads=db.createObjectStore('stepHeaders',{keyPath:['sessionId','seq']});
                if(db.objectStoreNames.contains('steps')){
                    const old=q.transaction.objectStore('steps');
                    if(old.indexNames.contains('headers'))old.deleteIndex('headers');
                    const cursor=old.openCursor();
                    cursor.onsuccess=()=>{
                        if(!cursor.result)return;
                        heads.add(stepHeader(cursor.result.value));
                        cursor.result.continue();
                    };
                    return;
                }
                db.createObjectStore('sessions', {keyPath:'sessionId'}).createIndex('updatedAt','updatedAt');
                const steps = db.createObjectStore('steps', {keyPath:['sessionId','seq']});
                steps.createIndex('session-anchor',['sessionId','anchorSeq']);
                db.createObjectStore('attachments',{keyPath:'backupId'});
            };
            q.onerror = () => reject(q.error);
            q.onblocked = () => reject(Error('请关闭占用时间线库的旧标签页'));
            q.onsuccess = () => {
                q.result.onversionchange = () => { q.result.close(); opening = null; };
                resolve(q.result);
            };
        }).catch(e => { opening = null; throw e; });
    }
    async function run(names, mode, body) {
        const db = await open();
        return new Promise((resolve,reject) => {
            const tx = db.transaction(names,mode);
            let result, failure;
            tx.oncomplete = () => resolve(result);
            tx.onabort = () => reject(failure || tx.error || Error('时间线事务已取消'));
            const fail = e => { failure = e; tx.abort(); };
            try { body(n => tx.objectStore(n), x => result=x, fail); }
            catch(e) { fail(e); }
        });
    }
    const get = (name,key) => run([name],'readonly',(table,done) => {
        const q = table(name).get(key);
        q.onsuccess = () => done(q.result);
    });
    const range = (id,from=1) => host.IDBKeyRange.bound([id,from],[id,Infinity]);
    function write(session,row) {
        return run(['sessions','steps','stepHeaders'],'readwrite',(table,done,fail) => {
            const sessions = table('sessions'), steps = table('steps');
            const q = sessions.get(session.sessionId);
            q.onsuccess = () => {
                const prior = q.result;
                if ((prior && prior.leaseOwnerId !== session.leaseOwnerId) ||
                    (prior?.headSeq || 0) < row.seq-1) return fail(Error('时间线租约冲突或前序缺失'));
                const heads=table('stepHeaders');
                if (prior?.headSeq >= row.seq) {
                    const tail=range(row.sessionId,row.seq);
                    steps.delete(tail);
                    heads.delete(tail);
                }
                const {display,...body}=row;
                steps.add(body);
                heads.add(stepHeader(row));
                sessions.put({...session,headSeq:row.seq,activeSeq:row.seq,updatedAt:Date.now()});
            };
        });
    }
    const headers=id=>run(['stepHeaders'],'readonly',(table,done)=>{
        const q=table('stepHeaders').getAll(range(id));
        q.onsuccess=()=>done(q.result);
    });
    const bookmark=(id,n,star,note)=>run(['stepHeaders'],'readwrite',(table,done,fail)=>{
        const heads=table('stepHeaders'),q=heads.get([id,n]);
        q.onsuccess=()=>{
            if(!q.result)return fail(Error('步骤已变化'));
            heads.put({...q.result,star:!!star,bookmarkNote:String(note).slice(0,120)});
        };
    });
    const remove=id=>run(['sessions','steps','stepHeaders'],'readwrite',table=>{
        table('sessions').delete(id);
        for(const k of ['steps','stepHeaders'])table(k).delete(range(id));
    });
    const list = () => run(['sessions'],'readonly',(table,done) => {
        const q = table('sessions').index('updatedAt').getAll();
        q.onsuccess = () => done(q.result.reverse());
    });
    return {run,get,write,headers,bookmark,remove,list,range};
}

function stepHeader(r){
    const h={};
    for(const k of ['cnTitle','cnLocation','gameDate','combat','money','envWeather','stats','clothesAlert',
        'bookmarkNote','star','characterInfo','inherited']){
        const v=r.display?.[k];
        h[k]=typeof v==='string'?v.slice(0,512):typeof v==='boolean'||Number.isFinite(v)?v:'';
    }
    h.cnTitle ||= r.title;
    return {...h,sessionId:r.sessionId,seq:r.seq,title:r.title,day:r.day,gameTime:r.gameTime,
        kind:r.kind,badgeKind:r.badgeKind||r.mark||'',linkedBackupId:r.linkedBackupId||r.link||'',
        capturedAt:r.capturedAt,payloadBytes:r.payloadBytes};
}
