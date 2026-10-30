// Portable evidence supplied by a future prompt controller. Never invents a user action.
function createContinuityCodec(host) {
    const data = createDataTools(host.JSON);
    function reject(message, code) {
        const error = new Error(message); error.code = code || 'CONTINUITY_INVALID'; throw error;
    }
    function object(value, keys) {
        if (!value || typeof value !== 'object' || Array.isArray(value) ||
                Object.keys(value).length !== keys.length || Object.keys(value).some(key => !keys.includes(key)))
            reject('Unexpected continuity fields');
    }
    function identifier(value) {
        if (typeof value !== 'string' || !value.trim() || value.length > 128) reject('Invalid continuity identifier');
    }
    function freeze(record) {
        const input = data.parsePlain(data.stringify(data.nativeData(record)), 16384);
        object(input, ['formatVersion', 'gameId', 'firstExport']);
        if (input.formatVersion !== 1) reject('Unsupported continuity version');
        identifier(input.gameId);
        // Native save namespace is a compatibility boundary, not proof of lineage or provenance.
        if (input.gameId !== host.Config?.saves?.id) reject('Continuity game namespace differs', 'GAME_MISMATCH');
        const answer = input.firstExport;
        object(answer, ['answer', 'answeredAt', 'modVersion', 'saveMechanism']);
        if (!['accepted', 'declined', 'dismissed'].includes(answer.answer)) reject('An actual prompt outcome is required');
        if (typeof answer.answeredAt !== 'string' || !Number.isFinite(Date.parse(answer.answeredAt)) ||
                new Date(answer.answeredAt).toISOString() !== answer.answeredAt) reject('Canonical UTC answer time required');
        identifier(answer.modVersion);
        if (answer.saveMechanism !== null) identifier(answer.saveMechanism);
        Object.freeze(answer);
        return Object.freeze(input);
    }
    return Object.freeze({ freeze: freeze });
}
