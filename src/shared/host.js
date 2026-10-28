function resolveGameHost() {
    return {
        get State() { return typeof State === 'undefined' ? undefined : State; },
        get Config() { return typeof Config === 'undefined' ? undefined : Config; },
        get Save() { return typeof Save === 'undefined' ? undefined : Save; },
        get Story() { return typeof Story === 'undefined' ? undefined : Story; },
        get idb() { return typeof idb === 'undefined' ? undefined : idb; },
        get LZString() { return typeof LZString === 'undefined' ? undefined : LZString; },
        get StartConfig() { return typeof StartConfig === 'undefined' ? undefined : StartConfig; },
        get JSON() { return JSON; },
        get engineVersion() {
            const version = window.SugarCube && window.SugarCube.version;
            return version && typeof version.toString === 'function' ? version.toString() : null;
        }
    };
}
