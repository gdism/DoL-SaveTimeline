// @ts-check

function resolveGameHost() {
    return {
        get rewindReadPriority() {
            const api = /** @type {any} */ (window).AutoBackup2Rewind;
            if (!api) return null;
            return typeof api.inspectReadPriority === 'function'
                ? api.inspectReadPriority()
                : { ok: false, code: 'PRIORITY_UNAVAILABLE' };
        },
        get location() {
            return window.location;
        },
        get ClothesItem() {
            return typeof ClothesItem === 'undefined' ? /** @type {any} */ (window).ClothesItem : ClothesItem;
        },
        get State() {
            return typeof State === 'undefined' ? window.SugarCube && window.SugarCube.State : State;
        },
        get Engine() {
            return typeof Engine === 'undefined' ? window.SugarCube && window.SugarCube.Engine : Engine;
        },
        get Config() {
            return typeof Config === 'undefined' ? window.SugarCube && window.SugarCube.Config : Config;
        },
        get storage() {
            return typeof storage === 'undefined' ? window.SugarCube && window.SugarCube.storage : storage;
        },
        get Save() {
            return typeof Save === 'undefined' ? window.SugarCube && window.SugarCube.Save : Save;
        },
        get Story() {
            return typeof Story === 'undefined' ? window.SugarCube && window.SugarCube.Story : Story;
        },
        get idb() {
            return typeof idb === 'undefined' ? undefined : idb;
        },
        get DoLSave() {
            return typeof DoLSave === 'undefined' ? window.DoLSave : DoLSave;
        },
        get LZString() {
            return typeof LZString === 'undefined' ? undefined : LZString;
        },
        get StartConfig() {
            return typeof StartConfig === 'undefined' ? undefined : StartConfig;
        },
        get JSON() {
            return JSON;
        },
        get structuredClone() {
            return window.structuredClone && window.structuredClone.bind(window);
        },
        get crypto() {
            const provider = window.crypto;
            if (typeof provider?.randomUUID === 'function' || typeof provider?.getRandomValues !== 'function') {
                return provider;
            }
            // In insecure contexts getRandomValues may be available without randomUUID.
            return {
                get subtle() {
                    return provider.subtle;
                },
                randomUUID() {
                    const bytes = new Uint8Array(16);
                    provider.getRandomValues(bytes);
                    bytes[6] = (bytes[6] & 15) | 64;
                    bytes[8] = (bytes[8] & 63) | 128;
                    const hex = Array.from(bytes, n => n.toString(16).padStart(2, '0')).join('');
                    return [
                        hex.slice(0, 8),
                        hex.slice(8, 12),
                        hex.slice(12, 16),
                        hex.slice(16, 20),
                        hex.slice(20),
                    ].join('-');
                },
            };
        },
        get performance() {
            return window.performance;
        },
        get TextEncoder() {
            return window.TextEncoder;
        },
        get indexedDB() {
            return window.indexedDB;
        },
        get localStorage() {
            return window.localStorage;
        },
        get IDBKeyRange() {
            return window.IDBKeyRange;
        },
        get Blob() {
            return window.Blob;
        },
        get URL() {
            return window.URL;
        },
        get document() {
            return window.document;
        },
        get jQuery() {
            return window.jQuery;
        },
        get navigator() {
            return window.navigator;
        },
        get AbortController() {
            return window.AbortController;
        },
        get TextDecoder() {
            return window.TextDecoder;
        },
        get ReadableStream() {
            return window.ReadableStream;
        },
        get CompressionStream() {
            return window.CompressionStream;
        },
        get DecompressionStream() {
            return window.DecompressionStream;
        },
        get btoa() {
            return window.btoa && window.btoa.bind(window);
        },
        get atob() {
            return window.atob && window.atob.bind(window);
        },
        get setTimeout() {
            return window.setTimeout && window.setTimeout.bind(window);
        },
        get clearTimeout() {
            return window.clearTimeout && window.clearTimeout.bind(window);
        },
        get modUtils() {
            return window.modUtils;
        },
        get engineVersion() {
            const version = window.SugarCube && window.SugarCube.version;
            return version && typeof version.toString === 'function' ? version.toString() : null;
        },
    };
}
