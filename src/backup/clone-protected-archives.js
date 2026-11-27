// Only consume a fresh result from the verified protection reader. Never cache across calls.
async function cloneProtectionArchives(protectedCopy,inspect,check) {
    check?.();const admitted=protectedCopy.verifiedArchives;
    if(admitted===undefined){const source=await inspect(protectedCopy.sourceBytes);check?.();const target=await inspect(protectedCopy.protectionBytes);check?.();return {source,target,reused:false};}
    const h=protectedCopy.header,keys=['format','operationId','headerSha256','source','target'],sha=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
    if(!admitted||typeof admitted!=='object'||Object.keys(admitted).length!==keys.length||keys.some(k=>!Object.hasOwn(admitted,k))||admitted.format!=='ab2-clone-protected-archives-v1'||protectedCopy.protectionVerified!==true||admitted.operationId!==protectedCopy.operationId||admitted.operationId!==h?.operationId||admitted.headerSha256!==h.recordSha256||!sha(h.recordSha256)||!sha(h.sourceArchiveSha256)||!sha(h.protectionArchiveSha256)||admitted.source?.sha256!==h.sourceArchiveSha256||admitted.target?.sha256!==h.protectionArchiveSha256||admitted.source.contentVerified!==true||admitted.target.contentVerified!==true)throw Object.assign(Error('Fresh verified protection archive result differs from its header'),{code:'CLONE_PROTECTION_INVALID'});
    check?.();return {source:admitted.source,target:admitted.target,reused:true};
}
