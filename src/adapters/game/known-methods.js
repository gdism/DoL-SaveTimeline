// Finite, audited this-only helpers observed in the real DoL save. Never evaluate source.
function createKnownGameMethods(host){
    const getSource='function(prop,prop2){if(!this[prop]&&prop2){this[prop]={};}return prop2?this[prop][prop2]:this[prop];}';
    const setSource='function(prop,args1,args2){if(!this[prop]&&args2){this[prop]={[args1]:args2};}else if(!this[prop]&&!args2){this[prop]=args1??0;}else if(this[prop]&&args2){this[prop][args1]=args2;}return this[prop];}';
    const restored=new WeakMap();
    const methodAt=path=>/\.(?:iModConfigs|iModVar|iModNpc)\.(get|set)$/.exec(path)?.[1];
    const normalize=source=>source.replace(/\s+/g,'');
    function encode(fn,path){
        const kind=methodAt(path);if(!kind)return null;
        if(Object.getPrototypeOf(fn)!==Function.prototype||Object.getOwnPropertySymbols(fn).length||Object.keys(fn).length)return null;
        if(Object.getOwnPropertyNames(fn).some(key=>!['length','name','arguments','caller','prototype'].includes(key)))return null;
        if(Object.values(Object.getOwnPropertyDescriptors(fn)).some(d=>d.get||d.set))return null;
        const prototype=Object.getOwnPropertyDescriptor(fn,'prototype')?.value;
        if(prototype&&(Object.getOwnPropertyNames(prototype).some(key=>key!=='constructor')||Object.getOwnPropertyDescriptor(prototype,'constructor')?.value!==fn))return null;
        const source=kind==='get'?getSource:setSource;
        if(restored.get(fn)!==kind&&normalize(Function.prototype.toString.call(fn))!==normalize(source))return null;
        return '('+source+')';
    }
    function decode(expression,path){
        const kind=methodAt(path),source=kind==='get'?getSource:kind==='set'?setSource:null;
        if(!source||normalize(expression)!==normalize('('+source+')'))return null;
        // The reviewed helpers use only their arguments and this; no closure/global binding.
        const fn=kind==='get'?function(prop,prop2){if(!this[prop]&&prop2){this[prop]={};}return prop2?this[prop][prop2]:this[prop];}:
            function(prop,args1,args2){if(!this[prop]&&args2){this[prop]={[args1]:args2};}else if(!this[prop]&&!args2){this[prop]=args1??0;}else if(this[prop]&&args2){this[prop][args1]=args2;}return this[prop];};
        restored.set(fn,kind);return fn;
    }
    // Actual 0.5.12.13 class has only public fields; never run its constructor on imported data.
    // Synchronous SHA-256 for the fixed-length ASCII constructor signature only.
    // The caller checks source length and the prototype before comparison.
    function matchesClothingClass(text) {
        if(text.length!==2349 || /[^\x00-\x7f]/.test(text)) return false;
        const words=new Uint32Array(64), block=new Uint8Array(2368);
        for(let i=0;i<text.length;i++) block[i]=text.charCodeAt(i);
        block[text.length]=128;
        const view=new DataView(block.buffer);
        view.setUint32(block.length-4,text.length*8);
        const state=new Uint32Array([0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19]);
        const constants=[0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
            0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
            0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
            0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
            0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
            0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
            0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
            0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
        const rotate=(x,n)=>(x>>>n)|(x<<(32-n));
        for(let base=0;base<block.length;base+=64){
            for(let i=0;i<16;i++) words[i]=view.getUint32(base+i*4);
            for(let i=16;i<64;i++){
                const x=words[i-15],y=words[i-2];
                words[i]=words[i-16]+(rotate(x,7)^rotate(x,18)^(x>>>3))+words[i-7]+(rotate(y,17)^rotate(y,19)^(y>>>10));
            }
            let [a,b,c,d,e,f,g,h]=state;
            for(let i=0;i<64;i++){
                const t=h+(rotate(e,6)^rotate(e,11)^rotate(e,25))+((e&f)^(~e&g))+constants[i]+words[i];
                const u=(rotate(a,2)^rotate(a,13)^rotate(a,22))+((a&b)^(a&c)^(b&c));
                h=g; g=f; f=e; e=(d+t)>>>0; d=c; c=b; b=a; a=(t+u)>>>0;
            }
            [a,b,c,d,e,f,g,h].forEach((v,i)=>state[i]+=v);
        }
        return Array.from(state,x=>x.toString(16).padStart(8,'0')).join('')==='c997d9e4ddde14ba2ae218c5f37ed47dfec7f83bc01134a8bc8bc9067faa20b2';
    }
    function clothesPrototype(){
        const ctor=host?.ClothesItem;if(typeof ctor!=='function'||Object.getPrototypeOf(ctor)!==Function.prototype||Object.getOwnPropertySymbols(ctor).length)return null;
        if(Object.getOwnPropertyNames(ctor).some(key=>!['length','name','prototype'].includes(key))||Object.values(Object.getOwnPropertyDescriptors(ctor)).some(d=>d.get||d.set))return null;
        const proto=Object.getOwnPropertyDescriptor(ctor,'prototype')?.value;
        if(!proto||Object.getPrototypeOf(proto)!==Object.prototype||Reflect.ownKeys(proto).length!==1||Object.getOwnPropertyDescriptor(proto,'constructor')?.value!==ctor)return null;
        const source=Function.prototype.toString.call(ctor).replace(/\/\*[\s\S]*?\*\//g,'').replace(/\s+/g,'');
        return matchesClothingClass(source)?proto:null;
    }
    function encodePrototype(proto){return proto&&proto===clothesPrototype()?'dol-clothes-item-v1':null;}
    function decodePrototype(kind){return kind==='dol-clothes-item-v1'?clothesPrototype():null;}
    return Object.freeze({encode:encode,decode:decode,encodePrototype:encodePrototype,decodePrototype:decodePrototype,literalArrays:true,extendedArrays:true,nullObjects:true});
}
