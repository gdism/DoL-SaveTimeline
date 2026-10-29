function createByteTools(host) {
    function bytes(text) {
        if (typeof text !== 'string' || !host.TextEncoder) throw new Error('UTF-8 encoder unavailable');
        return new host.TextEncoder().encode(text);
    }
    async function sha256(value) {
        if (!host.crypto || !host.crypto.subtle) throw new Error('SHA-256 unavailable');
        const hash = await host.crypto.subtle.digest('SHA-256', value);
        return Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join('');
    }
    return Object.freeze({ bytes: bytes, sha256: sha256 });
}
