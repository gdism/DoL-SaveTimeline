// A future breaking-save-change decision hook; it neither stores nor prompts.
function createFirstExportUpgradePolicy(host, evaluator) {
    const data = createDataTools(host.JSON);
    const keys = ['previousModVersion', 'currentModVersion', 'previousSaveMechanism', 'currentSaveMechanism'];
    function inspect(context) {
        try {
            const input = context === undefined ? {} : data.parsePlain(data.stringify(data.nativeData(context)), 4096);
            if (!input || Array.isArray(input) || typeof input !== 'object' || Object.keys(input).some(key => !keys.includes(key)))
                return failure('REQUEST_INVALID', 'first-export-upgrade', { reason: 'Only version and save-mechanism identifiers are accepted' });
            const facts = {};
            for (const key of keys) {
                const value = input[key] === undefined ? null : input[key];
                if (value !== null && (typeof value !== 'string' || value.length > 128))
                    return failure('REQUEST_INVALID', 'first-export-upgrade', { reason: 'Identifiers must be strings up to 128 characters or null' });
                facts[key] = value;
            }
            if (evaluator === undefined) return ok({ shouldReask: false, reason: 'upgrade-reask-disabled' });
            if (typeof evaluator !== 'function') return failure('UPGRADE_POLICY_INVALID', 'first-export-upgrade');
            const answer = evaluator(Object.freeze(facts));
            // This hook is synchronous. Error/unknown is not permission to prompt.
            if (!answer || typeof answer !== 'object' || Array.isArray(answer))
                return failure('UPGRADE_POLICY_INVALID', 'first-export-upgrade');
            const decision = data.parsePlain(data.stringify(data.nativeData(answer)), 4096);
            if (Object.keys(decision).some(key => !['shouldReask', 'reason'].includes(key)) ||
                    typeof decision.shouldReask !== 'boolean' || typeof decision.reason !== 'string' || !decision.reason || decision.reason.length > 256)
                return failure('UPGRADE_POLICY_INVALID', 'first-export-upgrade');
            return ok({ shouldReask: decision.shouldReask, reason: decision.reason });
        } catch (error) {
            return failure('UPGRADE_POLICY_FAILED', 'first-export-upgrade', { reason: error.message });
        }
    }
    return Object.freeze({ inspect: inspect });
}
