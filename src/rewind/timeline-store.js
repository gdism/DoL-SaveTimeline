// A tab owns only sessions it created. Imported and cold sessions are
// read-only until explicitly resumed as an independent local session.
function timelineStore(host) {
    let opening;
    function open() {
        return opening ??= new Promise((resolve, reject) => {
            const q = host.indexedDB.open(AB2_CONSTANTS.STORAGE.databases.timeline, 1);
            q.onupgradeneeded = () => {
                const db = q.result;
                db.createObjectStore('sessions', {keyPath:'sessionId'}).createIndex('updatedAt','updatedAt');
                const steps = db.createObjectStore('steps', {keyPath:['sessionId','seq']});
                steps.createIndex('session-anchor',['sessionId','anchorSeq']);
                // Covering index: listing never clones payload bytes.
                steps.createIndex('headers',['sessionId','seq','title','day','gameTime','kind','mark','link']);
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
        return run(['sessions','steps'],'readwrite',(table,done,fail) => {
            const sessions = table('sessions'), steps = table('steps');
            const q = sessions.get(session.sessionId);
            q.onsuccess = () => {
                const prior = q.result;
                if ((prior && prior.leaseOwnerId !== session.leaseOwnerId) ||
                    (prior?.headSeq || 0) < row.seq-1) return fail(Error('时间线租约冲突或前序缺失'));
                if (prior?.headSeq >= row.seq) steps.delete(range(row.sessionId,row.seq));
                steps.add(row);
                sessions.put({...session,headSeq:row.seq,activeSeq:row.seq,updatedAt:Date.now()});
            };
        });
    }
    const headers = id => run(['steps'],'readonly',(table,done) => {
        const rows = [], q = table('steps').index('headers').openKeyCursor(range(id));
        q.onsuccess = () => {
            if (!q.result) return done(rows);
            const [,seq,title,day,gameTime,kind,badgeKind,linkedBackupId] = q.result.key;
            rows.push({seq,title,day,gameTime,kind,badgeKind,linkedBackupId});
            q.result.continue();
        };
    });
    const list = () => run(['sessions'],'readonly',(table,done) => {
        const q = table('sessions').index('updatedAt').getAll();
        q.onsuccess = () => done(q.result.reverse());
    });
    return {run,get,write,headers,list,range};
}
