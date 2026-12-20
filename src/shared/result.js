function ok(value, warnings) {
    return { ok: true, value: value, warnings: warnings || [] };
}
function failure(code, phase, details) {
    return { ok: false, code: code, phase: phase, recoverable: false, details: details || {} };
}

// Carry diagnostic metadata through collection layers without copying save bodies.
function sourceFailureDetails(result) {
    const source = result?.details?.cause || result;
    const details = source?.details || source || {};
    const diagnostic = {};
    for (const [key, value] of Object.entries({code:source?.code, phase:source?.phase,
            reason:details.reason, path:details.path})) {
        if (typeof value === 'string') diagnostic[key] = value;
    }
    if (Number.isSafeInteger(details.frameIndex) && details.frameIndex >= 0) diagnostic.frameIndex = details.frameIndex;
    const ref = details.slotRef;
    if (ref && ['idb','legacy'].includes(ref.backend) && ['auto','manual'].includes(ref.kind) &&
            typeof ref.id === 'string')
        diagnostic.slotRef = {backend:ref.backend, kind:ref.kind, id:ref.id};
    return diagnostic;
}
