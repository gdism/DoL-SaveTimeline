// The inspector reconstructs original rows and checks v5 collection bindings first.
function readClonePhysicalAttachmentCoverage(source){
    const p=source?.storedAttachmentSnapshot,c=p?.normalCoverage,declared=source?.confirmedCollection?.physicalAttachmentCoverage;
    const issue=()=>{throw Object.assign(Error('Verified original physical snapshot and v5 collection coverage required'),{code:'CLONE_SOURCE_INCOMPLETE'});};
    if(!p){if(source?.manifest?.packageVersion>=13||source?.confirmedCollection?.physicalAttachmentsIncluded)issue();return null;}
    const sha=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v),keys=['bound','staged','unbound','orphan','pendingNormalRecords','pendingWithoutSidecar'],fields=['scope','recordSha256','wireSha256','sidecarRows','localOperationReceiptsExcluded'];
    if(!sha(p.recordSha256)||!sha(p.wireSha256)||p.format!=='ab2-stored-attachment-snapshot-v1'||p.scope!=='all-physical-sidecar-payload-rows'||!p.snapshot?.environment||['namespace','gameVersion','engineVersion'].some(k=>typeof p.snapshot.environment[k]!=='string'||!p.snapshot.environment[k])||!source.manifest?.storedAttachmentSnapshot||fields.some(k=>source.manifest.storedAttachmentSnapshot[k]!==c?.[k])||source.manifest?.packageVersion!==13||source.confirmedCollection?.physicalAttachmentsIncluded!==true||p.originalSnapshotReconstructed!==true||p.storageIntegrityVerified!==true||!Array.isArray(p.snapshot?.rows)||p.snapshot.rows.length!==p.sidecarRows||p.snapshot.recordSha256!==p.recordSha256||!c||!declared||c.scope!=='all-physical-sidecar-payload-rows'||fields.some(k=>c[k]!==declared[k]||['recordSha256','wireSha256','sidecarRows','localOperationReceiptsExcluded'].includes(k)&&c[k]!==p[k])||!c.counts||!declared.counts||keys.some(k=>!Number.isSafeInteger(c.counts[k])||c.counts[k]<0||c.counts[k]!==declared.counts[k])||keys.slice(0,4).reduce((n,k)=>n+c.counts[k],0)!==p.sidecarRows||c.counts.pendingNormalRecords!==c.counts.staged+c.counts.pendingWithoutSidecar)issue();
    return {...c,counts:{...c.counts}};
}
function describeClonePhysicalAttachmentCoverage(p){
    if(!p)return '来源未声明物理附件范围，不能认定为空。';
    const keys=['bound','staged','unbound','orphan','pendingNormalRecords','pendingWithoutSidecar'],c=p.counts,integer=v=>Number.isSafeInteger(v)&&v>=0;
    if(p.scope!=='all-physical-sidecar-payload-rows'||!integer(p.sidecarRows)||!integer(p.localOperationReceiptsExcluded)||!c||keys.some(k=>!integer(c[k]))||keys.slice(0,4).reduce((n,k)=>n+c[k],0)!==p.sidecarRows||c.pendingNormalRecords!==c.staged+c.pendingWithoutSidecar)return '物理附件范围尚未核验，不能认定为空。';
    return '物理附件 '+p.sidecarRows+' 条：已绑定 '+c.bound+'、暂存 '+c.staged+'、无完成声明 '+c.unbound+'、孤立 '+c.orphan+'。来源原有待完成正常记录 '+c.pendingNormalRecords+' 份（其中尚无附件 '+c.pendingWithoutSidecar+' 份），原发布状态保留；暂存或孤立内容未改报为正常已完成备份。'+(p.localOperationReceiptsExcluded?'本地操作回执 '+p.localOperationReceiptsExcluded+' 条不迁移。':'');
}
// Summarizes an already verified source; it is not an application receipt.
function createCloneCoverageReport(source, policy) {
    if (source?.contentVerified !== true || source.confirmedCollection?.contentBindingsVerified !== true ||
            policy?.extraRecords !== 'keep' || policy?.collisionPolicy !== 'reject-different')
        throw Object.assign(Error('Verified source and explicit supported clone policy required'), { code: 'CLONE_SOURCE_INCOMPLETE' });
    const physical=readClonePhysicalAttachmentCoverage(source);
    const manifest = source.manifest, logs = source.runtimeLogs, entries = manifest.entries;
    const limitations = ['NATIVE_SAVES_USE_INDEPENDENT_LIBRARY', 'MOD_PACKAGES_RETAINED_NOT_INSTALLED',
        'IMPLEMENTED_MODULE_SETTINGS_ONLY', 'TARGET_EXTRA_RECORDS_KEPT', 'PER_PARTICIPANT_CONSISTENCY'];
    if(source.confirmedCollection.rewindPresence)limitations.push('REWIND_PERSISTENCE_VERIFIED_ABSENT');
    if (!source.loadedLibrary) limitations.push('SOURCE_LOADED_LIBRARY_NOT_DECLARED');
    if(!physical)limitations.push('PHYSICAL_ATTACHMENT_SCOPE_NOT_DECLARED');
    if(physical?.counts.pendingNormalRecords)limitations.push('ORIGINAL_PENDING_ATTACHMENTS_PRESERVED');
    if(physical?.counts.orphan||physical?.counts.unbound)limitations.push('UNPUBLISHED_PHYSICAL_ATTACHMENTS_RETAINED');
    if (manifest.warnings.length) limitations.push('SOURCE_WARNINGS_RETAINED_IN_MANIFEST');
    const logRejections = logs.map(p => ({ module: p.scope.split('|')[0],
        rejectedEvents: p.pendingCutoff?.rejectedEvents ?? null,
        unreportedRejectedEvents: p.pendingCutoff?.unreportedRejectedEvents ?? null }));
    if (logRejections.some(p => p.rejectedEvents > 0)) limitations.push('SOURCE_SESSION_LOG_REJECTIONS_PRESENT');
    return {
        format: 'ab2-clone-coverage-v1', sourceArchiveSha256: source.sha256,
        sourceInventory: 'producer-declared-content-bindings-verified', sourceAuthenticated: false,
        consistency: 'per-participant-verified-during-attempt',
        counts: { nativeSaveEntriesArchived: source.saves.length,
            current: entries.filter(e => e.kind === 'current-save').length,
            slots: entries.filter(e => e.kind === 'slot-save').length,
            implicitRecords: source.implicitRecords.length, storedAttachments: source.timelineAttachments.length,
            ...(physical?{physicalAttachmentRows:physical.sidecarRows,pendingNormalRecords:physical.counts.pendingNormalRecords}:{}),
            sourceLoadedLibraryEntries: source.loadedLibrary?.entryCount ?? null,
            sourceEditableSlots: source.loadedLibrary?.slotCount ?? null,
            logEvents: logs.reduce((n, p) => n + p.entries, 0),
            modPackagesRetained: entries.filter(e => e.kind === 'mod-package').length },
        sourceLoadedLibrary: source.loadedLibrary ? 'included' : 'not-declared',
        ...(physical?{physicalAttachmentCoverage:physical,physicalAttachmentDestination:'original-rows-with-local-atomic-import-receipt'}:{}),
        sourceWarningCount: manifest.warnings.length, sourceMissingItemCount: manifest.missingItems.length,
        sourceSessionLogRejectionCounters: logRejections,
        nativeSaveDestination: 'independent-loaded-save-library',
        settingsScope: 'implemented-runtime-parameters',
        ...(source.confirmedCollection.rewindPresence?{rewindPresence:source.confirmedCollection.rewindPresence}:{}),
        sourceContinuity: source.continuity === null ? 'record-absent' : 'record-present',
        inquiryRequiredAfterSuccessfulPublication: source.continuity === null,
        targetExtraRecords: 'kept', modsInstalled: false, nativeSlotsWritten: false,
        wholeGameCloneVerified: false, limitations
    };
}
