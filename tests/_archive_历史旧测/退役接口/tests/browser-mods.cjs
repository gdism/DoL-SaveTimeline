module.exports=async function exerciseModCollector(){
    const sc=window.SugarCube,api=window.AutoBackup2Backup;
    const stringify=JSON._real_stringify.bind(JSON),parse=JSON._real_parse.bind(JSON);
    const before=stringify({history:sc.State.history,variables:sc.State.variables,qc:sc.State.qc,index:sc.State.activeIndex});
    function ensure(value,reason){if(!value)throw new Error(reason);}
    const expected=modUtils.getModListNameNoAlias();
    const inspected=await api.inspectMods();ensure(inspected.ok,'Ordered inspection failed');
    ensure(stringify(inspected.value.entries.map(e=>e.name))===stringify(expected),'Real Loader order not retained');
    const request={packages:true,names:['AutoBackup2-Owned-Fixture-Z','AutoBackup2-Owned-Fixture-A'],missingPolicy:'stop',expectedRevision:inspected.value.revision};
    const collected=await api.collectMods(request);ensure(collected.ok,'Actual fixture package collection failed: '+stringify(collected));
    ensure(collected.value.packages.length===2,'Expected two independent fixture packages');
    const receipts=[];
    for(const pkg of collected.value.packages){
        const entry=collected.value.manifest.entries.find(e=>e.entryId===pkg.entryId);
        ensure(entry&&entry.name.startsWith('AutoBackup2-Owned-Fixture-'),'Package manifest binding missing');
        ensure(pkg.provenance==='repacked','Repack mislabeled as original bytes');
        const sha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',pkg.bytes)),n=>n.toString(16).padStart(2,'0')).join('');
        ensure(sha===pkg.sha256,'Fixture package SHA mismatch');receipts.push({name:entry.name,sha256:sha,bytes:pkg.byteCount,provenance:pkg.provenance,_bytes:Array.from(pkg.bytes)});
    }
    modUtils.getModZip('AutoBackup2-Owned-Fixture-Z').gcReleaseZip();
    const stopped=await api.collectMods(request);ensure(stopped.code==='MOD_PACKAGE_UNAVAILABLE','Missing mod body silently accepted');
    const partial=await api.collectMods(Object.assign({},request,{missingPolicy:'explicit-partial'}));
    ensure(partial.ok&&partial.value.manifest.completion==='partial'&&partial.value.packages.length===1,'Explicit partial failed');
    ensure(partial.value.manifest.entries.find(e=>e.name==='AutoBackup2-Owned-Fixture-Z')?.version==='1.0.0','GC lost still-available metadata');
    const cancelled=new AbortController();cancelled.abort();
    const interrupted=await api.collectMods(request,{signal:cancelled.signal});ensure(interrupted.code==='CANCELLED','Cancelled collection published');
    ensure(before===stringify({history:sc.State.history,variables:sc.State.variables,qc:sc.State.qc,index:sc.State.activeIndex}),'Mod collection mutated game');
    return {status:'passed',order:expected,receipts:receipts,missingStopped:true,explicitPartial:true,metadataAfterGC:true,cancelled:true,gameUnchanged:true};
};
