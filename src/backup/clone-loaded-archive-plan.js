// Read-only observations. Executing a removal requires fresh coordination and CAS.
function createCloneLoadedArchivePlan(host) {
    const data = createDataTools(host.JSON), bytes = createByteTools(host);
    const fail = (code, message) => { throw Object.assign(Error(message), {code}); };
    const sha = v => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v);
    const equal = (a, b) => data.stringify(a) === data.stringify(b);
    async function compare(source, target, current, binding, input, options) {
        const budget = copyTimelineSnapshotBudget(input || {maxRecords:200000,maxTableEncodedBytes:268435456,maxMs:120000});
        const started = host.performance?.now?.() ?? Date.now(); let count = 0, total = 0;
        function check() {
            options?.check?.(); if (options?.signal?.aborted) fail('CANCELLED', 'Loaded archive planning cancelled');
            if ((host.performance?.now?.() ?? Date.now()) - started > budget.maxMs) fail('CLONE_INVENTORY_BUDGET_EXCEEDED', 'Loaded archive planning time exceeded');
        }
        async function library(value) {
            check(); if (value?.format !== 'ab2-loaded-library-v2' || !sha(value.recordSha256) || !Array.isArray(value.archives) || !Array.isArray(value.entries) || !Array.isArray(value.slots)) fail('CLONE_EXTRA_SCOPE_UNDECLARED', 'Three verified v2 libraries with editable slot scope required');
            const archives = new Map(), entries = new Map(), slots = new Map();
            for (const [rows, key, map] of [[value.archives,'archiveSha256',archives],[value.entries,'loadedSaveId',entries],[value.slots,'slotId',slots]]) {
                for (const row of rows) {
                    check(); if (++count > budget.maxRecords) fail('CLONE_INVENTORY_BUDGET_EXCEEDED', 'Loaded archive planning row budget exceeded');
                    total += bytes.bytes(data.stringify(row)).length;
                    if (total > budget.maxTableEncodedBytes) fail('CLONE_INVENTORY_BUDGET_EXCEEDED', 'Loaded archive planning encoded bytes exceeded');
                    if (typeof row?.[key] !== 'string' || !row[key] || map.has(row[key])) fail('CLONE_INVENTORY_INVALID', 'Missing or duplicate loaded identity');
                    map.set(row[key], row); if (count % 32 === 0) await new Promise(resolve => host.setTimeout(resolve, 0));
                }
            }
            for (const row of archives.values()) if (!sha(row.archiveSha256) || !Number.isSafeInteger(row.byteCount) || row.byteCount < 1 || typeof row.base64 !== 'string') fail('CLONE_INVENTORY_INVALID', 'Unknown loaded original archive');
            for (const row of entries.values()) if (!archives.has(row.archiveSha256) || !sha(row.recordSha256) || row.loadedSaveId !== row.archiveSha256 + ':' + row.entryId) fail('CLONE_INVENTORY_INVALID', 'Loaded mapping has no original archive');
            for (const row of slots.values()) {
                if (!['saved','deleted'].includes(row.status) || !sha(row.recordSha256)) fail('CLONE_INVENTORY_INVALID', 'Unknown editable slot observation');
                if (row.origin && entries.get(row.origin.loadedSaveId)?.recordSha256 !== row.origin.recordSha256) fail('CLONE_INVENTORY_INVALID', 'Editable slot origin mapping missing or changed');
            }
            return {archives, entries, slots};
        }
        check(); if (!sha(binding?.headerSha256) || !sha(binding.sourceArchiveSha256) || !sha(binding.targetArchiveSha256) || typeof binding.operationId !== 'string') fail('CLONE_PROTECTION_INVALID', 'Verified protection binding required');
        const s = await library(source), t = await library(target), c = await library(current), bundles = [];
        for (const [id, row] of t.archives) if (s.archives.has(id) && !equal(row, s.archives.get(id))) fail('IMPORT_CONFLICT', 'Same original archive identity differs');
        for (const [id, row] of t.entries) if (s.entries.has(id) && !equal(row, s.entries.get(id))) fail('IMPORT_CONFLICT', 'Same imported mapping identity differs');
        const byArchive = lib => {const map = new Map(); for (const r of lib.entries.values()) {if (!map.has(r.archiveSha256)) map.set(r.archiveSha256, []); map.get(r.archiveSha256).push(r);} return map;};
        const targetEntries = byArchive(t), currentEntries = byArchive(c), references = new Map();
        for (const row of c.slots.values()) if (row.origin) {
            const archiveId = c.entries.get(row.origin.loadedSaveId).archiveSha256;
            if (!references.has(archiveId)) references.set(archiveId, []);
            references.get(archiveId).push({slotId:row.slotId,status:row.status,recordSha256:row.recordSha256});
        }
        for (const [archiveSha256, original] of t.archives) {
            check(); if (s.archives.has(archiveSha256) || archiveSha256 === binding.sourceArchiveSha256) continue;
            const expected = new Map((targetEntries.get(archiveSha256) || []).map(row => [row.loadedSaveId, row]));
            const observed = new Map((currentEntries.get(archiveSha256) || []).map(row => [row.loadedSaveId, row]));
            const actual = c.archives.get(archiveSha256), dependents = references.get(archiveSha256) || [];
            const status = !actual && !observed.size ? 'already-absent' : !equal(actual, original) || expected.size !== observed.size || [...expected].some(([id, r]) => !equal(r, observed.get(id))) ? 'target-changed' : dependents.length ? 'retained-dependency' : 'eligible';
            bundles.push({archiveSha256,status,entryIds:[...expected.keys()].sort(),referencingSlots:dependents,protectedArchiveBytes:original.byteCount});
        }
        check(); const counts = {eligible:0,retainedDependency:0,targetChanged:0,alreadyAbsent:0};
        for (const row of bundles) counts[{'eligible':'eligible','retained-dependency':'retainedDependency','target-changed':'targetChanged','already-absent':'alreadyAbsent'}[row.status]]++;
        return {format:'ab2-clone-loaded-archive-plan-v1',...data.nativeData(binding),sourceLibrarySha256:source.recordSha256,targetLibrarySha256:target.recordSha256,currentLibrarySha256:current.recordSha256,bundles,counts,rowsChecked:count,encodedRowBytes:total,budget,scope:'loaded-original-archive-bundles',currentObserved:true,crossDatabaseAtomic:false,removalAuthorized:false,recordsRemoved:0,persistentDataWritten:false,stateApplied:false,fullClone:false,limitations:['OBSERVATION_ONLY_REQUIRES_FRESH_CAS','DELETED_SLOT_ORIGINS_RETAIN_DEPENDENCIES','NESTED_ORIGINAL_BYTES_REMAIN_SELF_CONTAINED']};
    }
    return Object.freeze({compare});
}

function createCloneLoadedArchiveInspection(host, api, isDisposed, providedStore) {
    const data = createDataTools(host.JSON), bytes=createByteTools(host), issue = (code, message) => {throw Object.assign(Error(message), {code});};
    const value = r => {if (!r?.ok) issue(r?.code || 'CLONE_INVENTORY_FAILED', r?.details?.reason || 'Loaded archive inspection refused'); return r.value;};
    async function inspect(id, input, options) {
        try {
            const b = data.nativeData(input), keys = ['zipBudget','attachmentBudgets','liveTimelineBudgets','runtimeLogBudget','loadedSaveBudget','workingSlotBudget','storageBudget'];
            if (!b || Object.keys(b).length !== keys.length || keys.some(k => !Object.hasOwn(b,k))) issue('REQUEST_INVALID', 'Complete clone component budgets required');
            for (const key of keys) copyCloneAdmissionBudgetPatch(host, {[key]:b[key]});
            const inventoryBudget = options?.inventoryBudget === undefined ? undefined : copyTimelineSnapshotBudget(data.nativeData(options.inventoryBudget));
            if(options?.includeRemovalReceipts!==undefined&&typeof options.includeRemovalReceipts!=='boolean')issue('REQUEST_INVALID','Explicit boolean removal receipt request required');
            const includeReceipts=options?.includeRemovalReceipts===true,receiptBudget=includeReceipts?copyTimelineSnapshotBudget(data.nativeData(options?.removalReceiptBudget??{maxRecords:20000,maxTableEncodedBytes:16777216,maxMs:120000})):null;
            const nested = data.nativeData(options?.loadedArchiveBudget); copyCloneAdmissionBudgetPatch(host, {loadedArchiveBudget:nested});
            const document = host.document, environment = data.stringify([host.Config?.saves?.id,host.StartConfig?.version,host.engineVersion]);
            const check = () => {
                if (isDisposed()) issue('MODULE_DISPOSED', 'Loaded archive inspection owner disposed');
                if (options?.signal?.aborted) issue('CANCELLED', 'Loaded archive inspection cancelled');
                if (document !== host.document || environment !== data.stringify([host.Config?.saves?.id,host.StartConfig?.version,host.engineVersion])) issue('ENVIRONMENT_MISMATCH', 'Loaded archive inspection environment changed');
                const p = host.rewindReadPriority;
                if (p != null && (!p.ok || p.value?.version !== 1 || typeof p.value.realtimeBusy !== 'boolean')) issue('PRIORITY_UNAVAILABLE', 'Known realtime priority required');
                if (!host.Engine?.isIdle?.() || p?.value.realtimeBusy) issue('OPERATION_BUSY', 'Game and realtime recording have priority');
            };
            check(); const pb = {...b,loadedLibraryBudgets:data.nativeData(b),loadedArchiveBudget:nested}; delete pb.loadedSaveBudget; delete pb.workingSlotBudget;
            const protectedCopy = value(await api.readCloneImportProtection(id,pb,{signal:options?.signal,includeVerifiedArchives:true})); check();
            if (protectedCopy.phase !== 'protection-ready' || protectedCopy.protectionVerified !== true || protectedCopy.operationId !== id) issue('CLONE_PROTECTION_INVALID', 'Verified ready protection required');
            const decode = a => {if (!a?.wire) issue('CLONE_EXTRA_SCOPE_UNDECLARED', 'Verified loaded library required');const v = data.parse(a.wire);data.validateNativeTree(v);if (v.recordSha256 !== a.recordSha256) issue('HASH_MISMATCH', 'Loaded library binding changed');return v;};
            const read = async raw => {const r = value(await api.inspectFullArchive(raw,b.zipBudget,{signal:options?.signal,attachmentBudgets:b.attachmentBudgets,liveTimelineBudgets:b.liveTimelineBudgets,loadedLibraryBudgets:data.nativeData(b),loadedArchiveBudget:nested}));check();if (r.contentVerified !== true) issue('CLONE_PROTECTION_INVALID', 'Content-verified archive required');return r;};
            const {source,target} = await cloneProtectionArchives(protectedCopy,read,check), h = protectedCopy.header;
            if (source.sha256 !== h.sourceArchiveSha256 || target.sha256 !== h.protectionArchiveSha256 || source.confirmedCollection?.contentBindingsVerified !== true) issue('CLONE_PROTECTION_INVALID', 'Protected source or target identity differs');
            const sourceLibrary = decode(source.loadedLibrary), targetLibrary = decode(target.loadedLibrary);
            if (sourceLibrary.format !== 'ab2-loaded-library-v2' || targetLibrary.format !== 'ab2-loaded-library-v2') issue('CLONE_EXTRA_SCOPE_UNDECLARED', 'Explicit frozen editable slot scopes required');
            const current = value(await api.prepareLoadedLibrarySnapshot(b,{signal:options?.signal,loadedArchiveBudget:nested}));check();
            const result = await createCloneLoadedArchivePlan(host).compare(sourceLibrary,targetLibrary,decode(current),{operationId:id,headerSha256:h.recordSha256,sourceArchiveSha256:h.sourceArchiveSha256,targetArchiveSha256:h.protectionArchiveSha256},inventoryBudget,{signal:options?.signal,check});check();
            if(includeReceipts){
                const started=host.performance?.now?.()??Date.now(),guard=()=>{check();if((host.performance?.now?.()??Date.now())-started>receiptBudget.maxMs)issue('CLONE_INVENTORY_BUDGET_EXCEEDED','Atomic receipt lookup time exceeded');};
                const scan=await (providedStore||createLoadedSaveStore(host)).listRemovalReceipts(id,receiptBudget,options?.signal,guard);guard();
                if(!Array.isArray(scan?.rows)||!Number.isSafeInteger(scan.scanned)||scan.scanned<scan.rows.length||scan.scanned>receiptBudget.maxRecords||!Number.isSafeInteger(scan.encodedBytes)||scan.encodedBytes<0||scan.encodedBytes>receiptBudget.maxTableEncodedBytes)issue('CLONE_PARTICIPANT_UNVERIFIED','Bounded atomic receipt scan required');
                const bundles=new Map(result.bundles.map(v=>[v.archiveSha256,v])),receipts=[],seen=new Set(),hash=v=>bytes.sha256(bytes.bytes(data.stringify(v)));
                for(const row of scan.rows){
                    guard();const ids=row?.archiveSha256s;
                    if(!Array.isArray(ids)||!ids.length||ids.length>4096||new Set(ids).size!==ids.length||ids.some(v=>!bundles.has(v))||data.stringify(ids)!==data.stringify(ids.slice().sort()))issue('REMOVAL_RECEIPT_INVALID','Unknown protected original bundle receipt');
                    const body={format:'ab2-loaded-archive-removal-v1',protectionId:id,headerSha256:h.recordSha256,sourceArchiveSha256:h.sourceArchiveSha256,targetLibrarySha256:targetLibrary.recordSha256,archiveSha256s:ids,entryIds:ids.flatMap(k=>bundles.get(k).entryIds).sort()},removalId=await hash(body),receiptBody={...body,removalId},expected={...receiptBody,receiptSha256:await hash(receiptBody)};guard();
                    if(data.stringify(row)!==data.stringify(expected)||seen.has(removalId))issue('REMOVAL_RECEIPT_INVALID','Atomic receipt differs from verified complete protection');seen.add(removalId);
                    const statuses=ids.map(k=>bundles.get(k).status),currentObservation=statuses.every(v=>v==='already-absent')?'absent-observed':statuses.includes('retained-dependency')?'dependency-retained':'present-or-changed';
                    receipts.push({removalId,receiptSha256:expected.receiptSha256,archiveSha256s:ids.slice(),entryCount:expected.entryIds.length,currentObservation,frozenSelectionVerified:true});
                }
                guard();Object.assign(result,{removalReceiptsIncluded:true,removalReceipts:receipts,removalReceiptRowsScanned:scan.scanned,removalReceiptEncodedBytes:scan.encodedBytes,removalReceiptBudget:receiptBudget,receiptReadIsExecutionVerification:false});
            }
            return ok(result);
        } catch (e) {return failure(typeof e.code === 'string' ? e.code : e.name && e.name !== 'Error' ? e.name : 'CLONE_INVENTORY_FAILED','inspect-clone-loaded-archive-extras',{reason:e.message,recordsRemoved:0,partialResultReturned:false,persistentDataWritten:false,stateApplied:false,fullClone:false});}
    }
    return Object.freeze({inspect});
}
