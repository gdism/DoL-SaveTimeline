// Summarizes an already verified source; it is not an application receipt.
function createCloneCoverageReport(source, policy) {
    if (source?.contentVerified !== true || source.confirmedCollection?.contentBindingsVerified !== true ||
            policy?.extraRecords !== 'keep' || policy?.collisionPolicy !== 'reject-different')
        throw Object.assign(Error('Verified source and explicit supported clone policy required'), { code: 'CLONE_SOURCE_INCOMPLETE' });
    if(source.storedAttachmentSnapshot)throw Object.assign(Error('Physical attachment snapshot execution is not integrated yet'),{code:'CLONE_COMPONENT_UNSUPPORTED'});
    const manifest = source.manifest, logs = source.runtimeLogs, entries = manifest.entries;
    const limitations = ['NATIVE_SAVES_USE_INDEPENDENT_LIBRARY', 'MOD_PACKAGES_RETAINED_NOT_INSTALLED',
        'IMPLEMENTED_MODULE_SETTINGS_ONLY', 'TARGET_EXTRA_RECORDS_KEPT', 'PER_PARTICIPANT_CONSISTENCY'];
    if (!source.loadedLibrary) limitations.push('SOURCE_LOADED_LIBRARY_NOT_DECLARED');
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
            sourceLoadedLibraryEntries: source.loadedLibrary?.entryCount ?? null,
            sourceEditableSlots: source.loadedLibrary?.slotCount ?? null,
            logEvents: logs.reduce((n, p) => n + p.entries, 0),
            modPackagesRetained: entries.filter(e => e.kind === 'mod-package').length },
        sourceLoadedLibrary: source.loadedLibrary ? 'included' : 'not-declared',
        sourceWarningCount: manifest.warnings.length, sourceMissingItemCount: manifest.missingItems.length,
        sourceSessionLogRejectionCounters: logRejections,
        nativeSaveDestination: 'independent-loaded-save-library',
        settingsScope: 'implemented-runtime-parameters',
        sourceContinuity: source.continuity === null ? 'record-absent' : 'record-present',
        inquiryRequiredAfterSuccessfulPublication: source.continuity === null,
        targetExtraRecords: 'kept', modsInstalled: false, nativeSlotsWritten: false,
        wholeGameCloneVerified: false, limitations
    };
}
