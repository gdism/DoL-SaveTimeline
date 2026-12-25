// @ts-check
// The target game's historical LZString Base64/UTF-16 wire format.
// This local decoder enforces an expanded-character budget before appending.
/**
 * Decode a SugarCube Base64 LZString payload with an expanded character budget.
 * @param {string} input
 * @param {number} maxChars
 * @returns {string}
 */
function decodeNativeBase64(input, maxChars) {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=';
    if (typeof input !== 'string' || !input.length || !/^[A-Za-z0-9+/=]+$/.test(input)) throw new Error('invalid Base64');
    if (input.length % 4 !== 0) throw new Error('invalid Base64 length');
    let raw = '', carry = 0, parity = 0;
    for (let p = 0; p < input.length; p += 4) {
        const a = alphabet.indexOf(input[p]), b = alphabet.indexOf(input[p + 1]);
        const c = alphabet.indexOf(input[p + 2]), d = alphabet.indexOf(input[p + 3]);
        const x = (a << 2) | (b >> 4), y = ((b & 15) << 4) | (c >> 2), z = ((c & 3) << 6) | d;
        if (parity === 0) {
            carry = x << 8;
            if (c !== 64) raw += String.fromCharCode(carry | y);
            if (d !== 64) carry = z << 8;
        } else {
            raw += String.fromCharCode(carry | x);
            if (c !== 64) carry = y << 8;
            if (d !== 64) raw += String.fromCharCode(carry | z);
        }
        parity = (parity + 3) % 2;
    }
    let position = 32768, index = 1, value = raw.charCodeAt(0);
    function bits(count) {
        let result = 0;
        for (let power = 1; power < Math.pow(2, count); power *= 2) {
            const bit = value & position;
            position >>= 1;
            if (!position) {
                position = 32768;
                value = raw.charCodeAt(index++);
            }
            if (bit) result |= power;
        }
        return result;
    }
    const dictionary = [0, 1, 2];
    const first = bits(2);
    if (first === 2) return '';
    if (first > 1) throw new Error('invalid LZ header');
    let previous = String.fromCharCode(bits(first === 0 ? 8 : 16));
    dictionary[3] = previous;
    let output = previous, size = 4, width = 3, enlarge = 4;
    if (output.length > maxChars) throw new Error('expanded save limit exceeded');
    while (index <= raw.length + 1) {
        let code = bits(width);
        if (code === 0 || code === 1) {
            dictionary[size++] = String.fromCharCode(bits(code === 0 ? 8 : 16));
            code = size - 1;
            enlarge--;
        } else if (code === 2) {
            return output;
        }
        if (enlarge === 0) { enlarge = Math.pow(2, width); width++; }
        let entry = dictionary[code];
        if (typeof entry !== 'string') {
            if (code !== size) throw new Error('invalid LZ dictionary reference');
            entry = previous + previous[0];
        }
        if (output.length + entry.length > maxChars) throw budgetError('expandedChars',output.length+entry.length,maxChars);
        output += entry;
        dictionary[size++] = previous + entry[0];
        previous = entry;
        enlarge--;
        if (enlarge === 0) { enlarge = Math.pow(2, width); width++; }
    }
    throw new Error('truncated LZ data');
}
