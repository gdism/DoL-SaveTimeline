// Each chain carries a short passive directory followed by already gzipped
// graph payloads. No base64 expansion or invocation of SugarCube's reviver.
function timelineTransfer(host,store,owner,log) {
    const tools=createByteTools(host), limit=AB2_CONSTANTS.BUDGETS.medium.maxEntryBytes;
    const type='ab2-timeline-v2',legacy='ab2-timeline-v1';
    async function pack(session,end=session.headSeq,badge=null,refs=[],single=false) {
        const rows=[],parts=[];
        const headers=new Map((await store.headers?.(session.sessionId)||[]).map(h=>[h.seq,h]));
        let size=0;
        const id=session.sessionId;
        let numbers=session.nodeCount!=null&&session.nodeCount!==session.headSeq?[...headers.keys()].sort((a,b)=>a-b):
            Array.from({length:end},(_,i)=>i+1);
        if(single||end!==session.headSeq){
            single=true;
            numbers=[];
            for(let n=end;n;){
                numbers.push(n);
                const r=headers.get(n)??await store.get('steps',[id,n]);
                const p=r.parentStepId===undefined?n-1:r.parentStepId;
                if(p&&(!Number.isInteger(p)||p>=n||p<1))throw Error('父链异常');
                n=p;
            }
            numbers.reverse();
            const selected=new Set(numbers);
            refs=refs.filter(x=>selected.has(x.tipSeq));
            session={...session,activeSeq:end,nextSeq:end,headSeq:end,activeBranchId:0,
                branches:{0:{id:0,name:'主干',firstSeq:1,headSeq:end}},nextBranchId:0};
        }
        for(const n of numbers) {
            const row=await store.get('steps',[session.sessionId,n]);
            if(!row||await tools.sha256(row.gzBytes)!==row.sha256)throw Error('时间线损坏 #'+n);
            const {gzBytes,...head}=row;
            if(headers.has(n))head.display=headers.get(n);
            if(n===end&&badge) Object.assign(head,badge);
            if(single){
                head.lane=head.branchId=0;
                if(head.display)head.display={...head.display,lane:0,branchId:0};
            }
            rows.push(head);
            parts.push(gzBytes);
            size+=gzBytes.length;
            if(size>limit)throw budgetError('chainBytes',size,limit);
        }
        return encode(session,end,rows,parts,refs);
    }
    async function encode(session,end,rows,parts,refs=[]){
        const directory=tools.bytes(wireJSON({type,refs,branches:session.branches,session:{...session,nodeCount:rows.length,headSeq:end,activeSeq:Math.min(session.activeSeq,end)},rows}));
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
        const v2=data.type===type;
        if(!v2&&data.type!==legacy||!Array.isArray(rows)||!rows.length||rows.length!==(v2?s.nodeCount:s.headSeq)||
            !Number.isInteger(s.activeSeq)||s.activeSeq<1||s.activeSeq>s.headSeq)throw Error('无效回溯目录');
        const sessionId=host.crypto.randomUUID();
        const seen=new Map();
        for(const [i,r] of rows.entries()){
            const p=seen.get(r.parentStepId),anchor=r.kind==='anchor'?r.seq:p?.anchorSeq;
            r.anchorDistance=r.kind==='anchor'?0:(p?.anchorDistance??64)+1;
            if(!Number.isSafeInteger(r.seq)||r.seq<1||r.seq>s.headSeq||
                (i?(!p||rows[i-1].seq>=r.seq):(r.seq!==1||r.parentStepId!==null))||
                (!v2&&(r.seq!==i+1||r.lane!==0||r.parentStepId!==(i||null)))||
                !anchor||r.anchorSeq!==anchor||!['anchor','delta'].includes(r.kind)||r.anchorDistance>=64||!Number.isSafeInteger(r.payloadBytes)||
                r.payloadBytes<1||offset+r.payloadBytes>raw.length||typeof r.title!=='string'||
                !Array.isArray(r.expired)||!r.expired.every(x=>typeof x==='string')||
                !Number.isInteger(r.depth)||r.depth<1)throw Error('无效回溯步 #'+(i+1));
            seen.set(r.seq,r);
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
        if(!seen.has(s.activeSeq)||!Number.isSafeInteger(s.headSeq)||s.nextSeq!=null&&s.nextSeq!==s.headSeq||
            s.branches&&(Object.entries(s.branches).some(([k,b])=>!Number.isSafeInteger(b.id)||b.id<0||String(b.id)!==k||
                !seen.has(b.headSeq)||(seen.get(b.headSeq).branchId??0)!==b.id)||
                rows.some(r=>!Object.hasOwn(s.branches,r.branchId??0))))throw Error('游标或分支缺失');
        const refs=(v2?data.refs||[]:[]).map(a=>{
            if(!seen.has(a.tipSeq))throw Error('快照引用缺失');
            return {backupId:ids?ids.get(a.backupId):a.backupId,sessionId,tipSeq:a.tipSeq,mode:'ref'};
        }).filter(a=>a.backupId);
        if(offset!==raw.length)throw Error('回溯尾部字节不匹配');
        delete s.hiddenFromList;delete s.hiddenBackupFor;delete s.original;
        return {rows,refs,session:{...s,sessionId,leaseOwnerId:owner,external:external||!!s.external,
            updatedAt:Date.now(),persisted:s.headSeq}};
    }
    async function insert({rows,session,refs=[]}) {
        await store.run(['sessions','steps','stepHeaders','attachments'],'readwrite',table=>{
            for(const ref of refs){
                const a=table('attachments');
                const check=a.get(ref.backupId);
                check.onsuccess=()=>{if(!check.result)a.add(ref)};
            }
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
        const attachment={backupId,sessionId:s.sessionId,tipSeq:n,mode:'ref',createdAt:Date.now()};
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
        log('attachment','verified',{bytes:0,count:n});
    }
    async function linked(backupId) {
        const a=await store.get('attachments',backupId);
        if(a?.mode==='ref'){
            const s=await store.get('sessions',a.sessionId);
            if(s)return {...s,activeSeq:a.tipSeq};
        }
        if(!a?.gzChainBytes)return;
        if(a.sha256!==await tools.sha256(a.gzChainBytes))throw Error('附件校验失败');
        const chain=await unpack(a.gzChainBytes,a.external);
        return insert(chain);
    }
    async function exportFiles(extras,active,headers,includeSessions,signal,scope='all') {
        let count=0,total=0;
        function add(bytes,backupId,live=false){
            total+=bytes.length;
            if(total>AB2_CONSTANTS.BUDGETS.medium.maxArchiveBytes)throw budgetError('timelineBytes',total,AB2_CONSTANTS.BUDGETS.medium.maxArchiveBytes);
            extras.push({kind:type,path:'timeline/'+(++count)+'.bin.gz',bytes,backupId,live});
        }
        const pools=new Map(),links=new Map();
        const currentOnly=includeSessions&&scope==='activeBranch';
        if(currentOnly&&!active)throw Error('当前没有活动时间链');
        if(currentOnly)pools.set(active.sessionId,active);
        else if(includeSessions)for(const s of await store.list())pools.set(s.sessionId,s);
        for(const h of headers){
            signal?.throwIfAborted();
            const a=await store.get('attachments',h.backupId);
            if(currentOnly&&(a?.mode!=='ref'||a.sessionId!==active.sessionId))continue;
            if(a?.mode==='ref'){
                if(!pools.has(a.sessionId))pools.set(a.sessionId,await store.get('sessions',a.sessionId));
                if(!links.has(a.sessionId))links.set(a.sessionId,[]);
                links.get(a.sessionId).push({backupId:h.backupId,sessionId:a.sessionId,tipSeq:a.tipSeq});
            }else if(a?.gzChainBytes&&a.sha256===await tools.sha256(a.gzChainBytes))add(a.gzChainBytes,h.backupId);
        }
        for(const [id,s] of pools){
            signal?.throwIfAborted();
            const live=id===active?.sessionId,source=live?active:s,refs=links.get(id)||[];
            const single=scope==='activeBranch'||!includeSessions&&refs.length===1;
            const tip=!includeSessions&&refs.length===1?refs[0].tipSeq:source.activeSeq;
            add(await pack(source,single?tip:source.headSeq,null,refs,single),null,live&&includeSessions);
        }
        return {type,count,total};
    }
    async function importFiles(files,ids,currentId) {
        let count=0;
        for(const f of files){
            try {
                const chain=await unpack(f.bytes,true,ids);
                const backupId=f.backupId?ids.get(f.backupId):f.live?currentId:null;
                if(!f.backupId){
                    if(backupId&&!chain.refs.some(r=>r.backupId===backupId))chain.refs.push({backupId,sessionId:chain.session.sessionId,tipSeq:chain.session.activeSeq,mode:'ref'});
                    await insert(chain);count++;continue;
                }
                if(backupId){
                    // Persist remapped badge IDs inside the compressed attachment as well.
                    const heads=chain.rows.map(({gzBytes,...head})=>head);
                    const gzChainBytes=await encode(chain.session,chain.session.headSeq,heads,chain.rows.map(r=>r.gzBytes));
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
