function createStoredAttachmentImportReceipt(host){
    const data=createDataTools(host.JSON),bytes=createByteTools(host),copy=v=>data.nativeData(v),hash=v=>bytes.sha256(bytes.bytes(data.stringify(v))),issue=message=>{throw Object.assign(Error(message),{code:'IMPORT_RECEIPT_INVALID'});};
    const exact=(v,keys)=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k)),sha=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v),uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
    async function make(sourceWireSha256,sourceRecordSha256,environment,rows,check){
        const entries=rows.map(r=>({backupId:r.backupId,recordSha256:r.recordSha256,wireSha256:r.wireSha256,normalPayloadSha256:r.normalPayloadSha256}));
        const body={format:'ab2-stored-attachment-import-receipt-v1',sourceWireSha256,sourceRecordSha256,environment:copy(environment),entries},importId=await hash(body);check?.();const sealed={...body,importId};return {...sealed,receiptSha256:await hash(sealed)};
    }
    async function verifyRow(input,key,check){
        const row=copy(input),r=row?.receipt;
        if(!exact(row,['backupId','format','receipt'])||row.backupId!==key||row.format!=='ab2-stored-attachment-import-receipt-row-v1'||!exact(r,['format','sourceWireSha256','sourceRecordSha256','environment','entries','importId','receiptSha256'])||r.format!=='ab2-stored-attachment-import-receipt-v1'||!['sourceWireSha256','sourceRecordSha256','importId','receiptSha256'].every(k=>sha(r[k]))||key!=='stored-sidecar-import:'+r.importId||!exact(r.environment,['namespace','gameVersion','engineVersion'])||Object.values(r.environment).some(v=>typeof v!=='string'||!v.length||v.length>256)||!Array.isArray(r.entries)||!r.entries.length||r.entries.length>1000000)issue('Unknown local sidecar import receipt');
        let prior='';for(const e of r.entries){check?.();if(!exact(e,['backupId','recordSha256','wireSha256','normalPayloadSha256'])||!uuid(e.backupId)||e.backupId<=prior||!['recordSha256','wireSha256','normalPayloadSha256'].every(k=>sha(e[k])))issue('Unknown or duplicate sidecar import receipt entry');prior=e.backupId;}
        const {receiptSha256,importId,...body}=r;if(await hash(body)!==importId||await hash({...body,importId})!==receiptSha256)issue('Local sidecar import receipt checksum differs');check?.();return r;
    }
    return Object.freeze({make,verifyRow});
}
