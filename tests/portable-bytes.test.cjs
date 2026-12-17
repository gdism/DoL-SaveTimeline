const {test}=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const source=require('node:fs').readFileSync(require.resolve('../src/shared/bytes.js'),'utf8');
const tools=Function(source+';return createByteTools')();
test('no SubtleCrypto: exact SHA-256 across padding boundaries, subviews and real source',async()=>{
 const bytes=tools({TextEncoder});
 for(const input of [bytes.bytes('abc'),bytes.bytes('存档'),bytes.bytes(source),...[0,1,55,56,63,64,65,119,120,127,128,1000000].map(n=>crypto.randomBytes(n+5).subarray(5))]){
  const expected=crypto.createHash('sha256').update(input).digest('hex');
  assert.equal(await bytes.sha256(input),expected);
  assert.equal(await tools({crypto:crypto.webcrypto}).sha256(input),expected);
 }
 await assert.rejects(bytes.sha256('abc'),/requires bytes/);
});
test('provider failure remains observable',async()=>{
 const bytes=tools({crypto:{subtle:{digest:async()=>{throw Error('failed provider');}}}});
 await assert.rejects(bytes.sha256(new Uint8Array()),/failed provider/);
});

test('host uses secure random bytes only when randomUUID is absent',()=>{
 const src=require('node:fs').readFileSync(require.resolve('../src/shared/host.js'),'utf8');
 const win={crypto:crypto.webcrypto},host=Function('window',src+';return resolveGameHost()')(win);
 assert.equal(host.crypto,crypto.webcrypto);
 win.crypto={getRandomValues(bytes){bytes.fill(255);}};
 assert.equal(host.crypto.randomUUID(),'ffffffff-ffff-4fff-bfff-ffffffffffff');
 win.crypto={};assert.equal(host.crypto.randomUUID,undefined);
 win.crypto={getRandomValues(){throw Error('denied');}};
 assert.throws(()=>host.crypto.randomUUID(),/denied/);
});
