// @ts-check

/**
 * UTF-8 encoding and SHA-256 helpers with portable fallback when SubtleCrypto is unavailable.
 * @param {any} host
 */
function createByteTools(host) {
    /** @param {string} text */
    function bytes(text) {
        if (typeof text !== 'string' || !host.TextEncoder) {
            throw new Error('UTF-8 encoder unavailable');
        }
        return new host.TextEncoder().encode(text);
    }

    /**
     * @param {ArrayBuffer | ArrayBufferView} value
     * @returns {Promise<string>}
     */
    async function sha256(value) {
        if (typeof host.crypto?.subtle?.digest !== 'function') {
            return portableSha256(value);
        }
        const hash = await host.crypto.subtle.digest('SHA-256', value);
        return Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join('');
    }

    return Object.freeze({ bytes, sha256 });
}

/**
 * SHA-256 for hosts without SubtleCrypto. Never masks an error from an available provider.
 * Consumes the input directly and pads in a separate one- or two-block tail.
 * @param {ArrayBuffer | ArrayBufferView} value
 * @returns {string}
 */
function portableSha256(value) {
    const data = ArrayBuffer.isView(value)
        ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
        : value instanceof ArrayBuffer
            ? new Uint8Array(value)
            : null;
    if (!data) {
        throw new TypeError('SHA-256 requires bytes');
    }

    return ab2DigestBlocks().finish(data);
}

// Only feed complete 64-byte blocks before the last slice.
function ab2DigestBlocks() {
    let processed = 0;
    const k = [
        0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
        0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
        0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
        0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
        0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
        0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
        0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
        0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
    ];
    const h = new Uint32Array([
        0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
        0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
    ]);
    const w = new Uint32Array(64);
    /**
     * @param {number} v
     * @param {number} n
     */
    const ror = (v, n) => (v >>> n) | (v << (32 - n));

    /**
     * @param {DataView} bytes
     * @param {number} offset
     */
    function block(bytes, offset) {
        for (let i = 0; i < 16; i++) {
            w[i] = bytes.getUint32(offset + 4 * i);
        }
        for (let i = 16; i < 64; i++) {
            const x = w[i - 15];
            const y = w[i - 2];
            w[i] = w[i - 16] + (ror(x, 7) ^ ror(x, 18) ^ (x >>> 3)) + w[i - 7] + (ror(y, 17) ^ ror(y, 19) ^ (y >>> 10));
        }
        let a = h[0];
        let b = h[1];
        let c = h[2];
        let d = h[3];
        let e = h[4];
        let f = h[5];
        let g = h[6];
        let last = h[7];
        for (let i = 0; i < 64; i++) {
            const t = last + (ror(e, 6) ^ ror(e, 11) ^ ror(e, 25)) + ((e & f) ^ (~e & g)) + k[i] + w[i];
            const u = (ror(a, 2) ^ ror(a, 13) ^ ror(a, 22)) + ((a & b) ^ (a & c) ^ (b & c));
            last = g;
            g = f;
            f = e;
            e = (d + t) | 0;
            d = c;
            c = b;
            b = a;
            a = (t + u) | 0;
        }
        h[0] += a;
        h[1] += b;
        h[2] += c;
        h[3] += d;
        h[4] += e;
        h[5] += f;
        h[6] += g;
        h[7] += last;
    }

    function update(data) {
        if (data.length % 64) throw Error('unaligned block');
        const view = new DataView(data.buffer, data.byteOffset, data.length);
        for (let i=0;i<data.length;i+=64) block(view,i);
        processed += data.length;
    }
    return {update,finish(data) {
    const length = data.length;
    const remaining = length % 64;
    const view = new DataView(data.buffer, data.byteOffset, length);
    for (let i = 0; i < length - remaining; i += 64) {
        block(view, i);
    }

    const tail = new Uint8Array(remaining < 56 ? 64 : 128);
    const end = new DataView(tail.buffer);
    tail.set(data.subarray(length - remaining));
    tail[remaining] = 128;
    end.setUint32(tail.length - 8, Math.floor((processed + length) / 0x20000000));
    end.setUint32(tail.length - 4, (processed + length) * 8);
    for (let i = 0; i < tail.length; i += 64) {
        block(end, i);
    }

    return Array.from(h, n => n.toString(16).padStart(8, '0')).join('');
    }};
}

/**
 * Format a byte count for human-readable status messages.
 * @param {number} bytes
 * @returns {string}
 */
function ab2FormatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KiB`;
    return `${(bytes / 1048576).toFixed(1)} MiB`;
}

/**
 * Streamingly compute the SHA-256 hex digest of a Blob or File in chunks.
 * @param {Blob} blob
 * @param {{ chunkSize?: number, signal?: AbortSignal, onProgress?: (done: number, total: number) => void }} [options]
 * @returns {Promise<string>}
 */
async function ab2HashBlob(blob, options = {}) {
    const chunkSize = options.chunkSize ?? 1048576;
    const { signal, onProgress } = options;
    if (!Number.isInteger(chunkSize) || chunkSize <= 0 || chunkSize % 64 !== 0) {
        throw new RangeError('chunkSize must be a positive multiple of 64');
    }
    const abortError = () => Object.assign(new Error('Aborted'), { name: 'AbortError' });
    /** @param {Blob} slice @returns {Promise<ArrayBuffer>} */
    const readSlice = slice => typeof slice.arrayBuffer === 'function'
        ? slice.arrayBuffer()
        : new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(/** @type {ArrayBuffer} */ (reader.result));
            reader.onerror = () => reject(reader.error || new Error('read failed'));
            reader.readAsArrayBuffer(slice);
        });

    const total = blob.size;
    const hasher = ab2DigestBlocks();
    if (signal?.aborted) throw abortError();
    if (total === 0) {
        onProgress?.(0, 0);
        return hasher.finish(new Uint8Array(0));
    }

    for (let offset = 0; offset < total; offset += chunkSize) {
        if (signal?.aborted) throw abortError();
        const end = Math.min(offset + chunkSize, total);
        const buf = await readSlice(blob.slice(offset, end));
        if (signal?.aborted) throw abortError();
        const view = new Uint8Array(buf);
        if (offset + chunkSize < total) {
            hasher.update(view);
            onProgress?.(end, total);
            await new Promise(r => setTimeout(r, 0));
        } else {
            const digest = hasher.finish(view);
            onProgress?.(end, total);
            return digest;
        }
    }
    return hasher.finish(new Uint8Array(0));
}
