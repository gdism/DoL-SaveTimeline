function ok(value, warnings) {
    return { ok: true, value: value, warnings: warnings || [] };
}
function failure(code, phase, details) {
    return { ok: false, code: code, phase: phase, recoverable: false, details: details || {} };
}
