// Each chain carries a short passive directory followed by already gzipped
// graph payloads. No base64 expansion or invocation of SugarCube's reviver.
function timelineTransfer(host,store,owner,log) {
    const tools=createByteTools(host), limit=AB2_CONSTANTS.BUDGETS.medium.maxEntryBytes;
    const type=AB2_CONSTANTS.STORAGE.protocol.timelineKind;
    async function pack(session,end=session.headSeq,badge=null) {
        const rows=[],parts=[];
        const headers=new Map((await store.headers?.(session.sessionId)||[]).map(h=>[h.seq,h]));
        let size=0;
        for(let n=1;n<=end;n++) {
            const row=await store.get('steps',[session.sessionId,n]);
            if(!row||await tools.sha256(row.gzBytes)!==row.sha256)throw Error('时间线损坏 #'+n);
            const {gzBytes,...head}=row;
            if(headers.has(n))head.display=headers.get(n);
            if(n===end&&badge) Object.assign(head,badge);
            rows.push(head);
            parts.push(gzBytes);
            size+=gzBytes.length;
            if(size>limit)throw budgetError('chainBytes',size,limit);
        }
        return encode(session,end,rows,parts);
    }
    async function encode(session,end,rows,parts){
        const directory=tools.bytes(wireJSON({type,session:{...session,headSeq:end,activeSeq:Math.min(session.activeSeq,end)},rows}));
        const prefix=new Uint8Array(4);
        new DataView(prefix.buffer).setUint32(0,directory.length);
        const bytes=new Uint8Array(await new Blob([prefix,directory,...parts]).arrayBuffer());
        return graphStream(bytes,false,limit);
    }
    async function unpack(bytes,external=false,ids=null){
        const raw=await graphStream(bytes,true,limit);
        let offset=4+new DataView(raw.buffer,raw.byteOffset).getUint32(0);
        const data=passiveJSON(new TextDecoder().decode(raw.subarray(4,offset)));
        const {session:s,rows}=data;
        if(data.type!==type||!Array.isArray(rows)||!rows.length||rows.length!==s.headSeq||
            !Number.isInteger(s.activeSeq)||s.activeSeq<1||s.activeSeq>s.headSeq)throw Error('无效回溯目录');
        const sessionId=host.crypto.randomUUID();
        let anchor=0;
        for(const [i,r] of rows.entries()){
            if(r.kind==='anchor')anchor=i+1;
            if(r.seq!==i+1||r.lane!==0||r.parentStepId!==(i||null)||!anchor||r.anchorSeq!==anchor||
                !['anchor','delta'].includes(r.kind)||i+1-anchor>=64||!Number.isSafeInteger(r.payloadBytes)||
                r.payloadBytes<1||offset+r.payloadBytes>raw.length||typeof r.title!=='string'||
                !Array.isArray(r.expired)||!r.expired.every(x=>typeof x==='string')||
                !Number.isInteger(r.depth)||r.depth<1)throw Error('无效回溯步 #'+(i+1));
            r.sessionId=sessionId;
            r.gzBytes=raw.slice(offset,offset+=r.payloadBytes);
            if(await tools.sha256(r.gzBytes)!==r.sha256)throw Error('差分校验失败 #'+r.seq);
            if(ids&&(r.linkedBackupId||r.link||r.display?.linkedBackupId)){
                r.linkedBackupId=ids.get(r.linkedBackupId||r.link||r.display?.linkedBackupId)||null;
                r.link=r.linkedBackupId||'';
                if(!r.link){r.mark='';r.badgeKind=null}
                if(r.display)Object.assign(r.display,{linkedBackupId:r.link,badgeKind:r.badgeKind||r.mark||''});
            }
        }
        if(offset!==raw.length)throw Error('回溯尾部字节不匹配');
        delete s.hiddenFromList;delete s.hiddenBackupFor;delete s.original;
        return {rows,session:{...s,sessionId,leaseOwnerId:owner,external:external||!!s.external,
            updatedAt:Date.now(),persisted:s.headSeq}};
    }
    async function insert({rows,session}) {
        await store.run(['sessions','steps','stepHeaders'],'readwrite',table=>{
            table('sessions').add(session);
            const steps=table('steps');
            for(const row of rows){
                const {display,...body}=row;
                steps.add(body);
                table('stepHeaders').add(stepHeader(row));
            }
        });
        return session;
    }
    async function attach(s,h) {
        const backupId=h.backupId,n=s.activeSeq;
        const mark=h.protection?'protection':'snapshot';
        const badge={mark,link:backupId,badgeKind:mark,linkedBackupId:backupId};
        const gzChainBytes=await pack(s,n,badge);
        const attachment={backupId,sessionId:s.sessionId,upToSeq:n,createdAt:Date.now(),
            byteLength:gzChainBytes.length,sha256:await tools.sha256(gzChainBytes),gzChainBytes};
        await store.run(['attachments','steps','stepHeaders'],'readwrite',(table,done,fail)=>{
            const steps=table('steps'),q=steps.get([s.sessionId,n]);
            q.onsuccess=()=>{
                if(!q.result)return fail(Error('保护点已变化'));
                steps.put({...q.result,...badge});
                const heads=table('stepHeaders'),h=heads.get([s.sessionId,n]);
                h.onsuccess=()=>heads.put({...h.result,badgeKind:mark,linkedBackupId:backupId});
                table('attachments').add(attachment);
            };
        });
        log('attachment','verified',{bytes:gzChainBytes.length,count:n});
    }
    async function linked(backupId) {
        const a=await store.get('attachments',backupId);
        if(!a?.gzChainBytes)return;
        if(a.sha256!==await tools.sha256(a.gzChainBytes))throw Error('附件校验失败');
        const chain=await unpack(a.gzChainBytes,a.external);
        return insert(chain);
    }
    async function exportFiles(extras,active,headers,includeSessions,signal) {
        let count=0,total=0;
        function add(bytes,backupId,live=false){
            total+=bytes.length;
            if(total>AB2_CONSTANTS.BUDGETS.medium.maxArchiveBytes)throw budgetError('timelineBytes',total,AB2_CONSTANTS.BUDGETS.medium.maxArchiveBytes);
            extras.push({kind:type,path:'timeline/'+(++count)+'.bin.gz',bytes,backupId,live});
        }
        if(includeSessions) for(const s of await store.list()){
            signal?.throwIfAborted();
            const live=s.sessionId===active?.sessionId;
            add(await pack(live?active:s),null,live);
        }
        for(const h of headers) {
            signal?.throwIfAborted();
            const a=await store.get('attachments',h.backupId);
            if(!a?.gzChainBytes)continue;
            if(a.sha256===await tools.sha256(a.gzChainBytes))add(a.gzChainBytes,h.backupId);
            else log('attachment','skipped',{message:'附件校验不符，保留主体'});
        }
        return {type,count,total};
    }
    async function importFiles(files,ids,currentId) {
        let count=0;
        for(const f of files){
            try {
                const chain=await unpack(f.bytes,true,ids);
                const backupId=f.backupId?ids.get(f.backupId):f.live?currentId:null;
                if(!f.backupId)await insert(chain);
                if(backupId){
                    // Persist remapped badge IDs inside the compressed attachment as well.
                    const heads=chain.rows.map(({gzBytes,...head})=>head);
                    const gzChainBytes=await encode(chain.session,heads.length,heads,chain.rows.map(r=>r.gzBytes));
                    const a={backupId,sessionId:chain.session.sessionId,upToSeq:chain.session.activeSeq,external:true,
                        createdAt:Date.now(),byteLength:gzChainBytes.length,sha256:await tools.sha256(gzChainBytes),gzChainBytes};
                    if(!await store.get('attachments',backupId))
                        await store.run(['attachments'],'readwrite',table=>table('attachments').add(a));
                }
                count++;
            }catch(e){log('import','chain-skipped',{message:e.message})}
        }
        log('import','chains',{count,skipped:files.length-count});
        return count;
    }
    return {attach,linked,exportFiles,importFiles,pack,unpack,insert};
}
