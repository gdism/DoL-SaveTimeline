// Native value delta over safe typed JSON, with explicit object insertion-order repairs.
// This pure capability neither records game steps nor accesses storage.
function createMomentDeltaCodec(host){
    const raw=createDataTools(host.JSON),moments=createMomentCodec(host),format='ab2-native-delta-v1',maxChars=32*1024*1024,maxArrayLength=1000000;
    function issue(reason){throw Object.assign(new Error(reason),{code:'DELTA_FORMAT_INVALID'});}
    function available(){if(host.engineVersion!==dolTarget.engineVersion||typeof host.State?.deltaEncode!=='function'||typeof host.State?.deltaDecode!=='function')throw Object.assign(Error('Native delta version not reviewed or unavailable'),{code:'ENGINE_UNSUPPORTED'});}
    function key(value){if(typeof value!=='string'||['__proto__','constructor','prototype'].includes(value))issue('Reserved or invalid delta key');}
    function read(wire){
        if(typeof wire!=='string'||wire.length>maxChars)issue('Moment/delta parser limit exceeded');
        const valid=moments.decode(wire);if(!valid.ok)throw Object.assign(Error(valid.details?.reason||valid.code),{code:valid.code});
        const value=raw.parse(wire);raw.validateNativeTree(value);return value;
    }
    function patchValid(delta,base,depth){
        if(depth>128)issue('Delta nesting limit exceeded');
        if(delta===null)return;
        if(!delta||typeof delta!=='object'||Array.isArray(delta)||!base||typeof base!=='object')issue('Delta must modify an existing container');
        let splice=false;
        for(const [name,operation] of Object.entries(delta)){
            key(name);
            if(Array.isArray(operation)){
                if(operation[0]===2&&operation.length===2){
                    if(Array.isArray(base)&&(!/^(0|[1-9][0-9]*)$/.test(name)||Number(name)>=maxArrayLength))issue('Delta array copy index unsupported');
                }else if(operation[0]===1&&operation.length===3){
                    if(!Array.isArray(base)||splice||!/^~+$/.test(name)||!Number.isSafeInteger(operation[1])||!Number.isSafeInteger(operation[2])||operation[1]<0||operation[2]<operation[1]||operation[2]>=base.length)issue('Invalid native array splice');splice=true;
                }else issue('Unsupported native delta operation');
            }else if(operation===0){if(Array.isArray(base)||!Object.hasOwn(base,name))issue('Invalid native property deletion');}
            else {if(!Object.hasOwn(base,name))issue('Nested delta parent missing');patchValid(operation,base[name],depth+1);}
        }
    }
    function orderDifferences(target,actual,path,orders){
        if(!target||typeof target!=='object')return;
        if(Array.isArray(target)){for(let i=0;i<target.length;i++)orderDifferences(target[i],actual?.[i],path.concat(String(i)),orders);return;}
        if(!actual||typeof actual!=='object'||Array.isArray(actual))issue('Native patch changed container type');
        const keys=Object.keys(target);if(raw.stringify(keys)!==raw.stringify(Object.keys(actual)))orders.push([path,keys]);
        for(const name of keys)orderDifferences(target[name],actual[name],path.concat(name),orders);
    }
    function repairOrders(root,orders){
        if(!Array.isArray(orders))issue('Object order list missing');const seen=new Set();
        for(const entry of orders){
            if(!Array.isArray(entry)||entry.length!==2||!Array.isArray(entry[0])||entry[0].length>128||!Array.isArray(entry[1]))issue('Invalid order repair');
            const [path,keys]=entry,id=raw.stringify(path);if(seen.has(id))issue('Duplicate order repair');seen.add(id);
            let value=root,parent=null,name=null;
            for(const part of path){key(part);if(!value||typeof value!=='object'||!Object.hasOwn(value,part))issue('Order repair path missing');parent=value;name=part;value=value[part];}
            if(!value||typeof value!=='object'||Array.isArray(value)||keys.length!==Object.keys(value).length||new Set(keys).size!==keys.length)issue('Order repair container/key mismatch');
            const ordered={};for(const part of keys){key(part);if(!Object.hasOwn(value,part))issue('Order repair key missing');Object.defineProperty(ordered,part,{value:value[part],enumerable:true,writable:true,configurable:true});}
            if(parent)parent[name]=ordered;else root=ordered;
        }
        return root;
    }
    function envelope(wire){
        if(typeof wire!=='string'||wire.length>maxChars)issue('Delta parser limit exceeded');const value=raw.parse(wire);
        if(!value||Array.isArray(value)||Object.keys(value).length!==3||value.format!==format||!Object.hasOwn(value,'patch')||!Object.hasOwn(value,'orders'))issue('Unsupported delta envelope');
        raw.validateNativeTree(value.patch);raw.validateNativeTree(value.orders);return value;
    }
    function applyRaw(base,value){
        patchValid(value.patch,base,0);const reconstructed=host.State.deltaDecode([base,value.patch]);
        if(!Array.isArray(reconstructed)||reconstructed.length!==2)issue('Native patch returned an invalid history');
        const repaired=repairOrders(reconstructed[1],value.orders);raw.validateNativeTree(repaired);const wire=raw.stringify(repaired);read(wire);return wire;
    }
    function create(baseWire,targetWire){
        try{
            available();const base=read(baseWire),target=read(targetWire),encoded=host.State.deltaEncode([base,target]);
            if(!Array.isArray(encoded)||encoded.length!==2)issue('Native diff returned an invalid history');
            raw.validateNativeTree(encoded[1]);patchValid(encoded[1],base,0);
            const native=host.State.deltaDecode([base,encoded[1]]),orders=[];if(!native?.[1])issue('Native patch result missing');orderDifferences(target,native[1],[],orders);
            const value={format:format,patch:encoded[1],orders:orders},wire=raw.stringify(value);envelope(wire);
            if(applyRaw(base,value)!==targetWire)issue('Native delta did not reconstruct the exact target wire');
            return ok({format:format,wire:wire,charCount:wire.length,orderRepairs:orders.length});
        }catch(error){return failure(error.code||'DELTA_FORMAT_INVALID','create-moment-delta',{reason:error.message});}
    }
    function apply(baseWire,deltaWire){
        try{available();const base=read(baseWire),value=envelope(deltaWire),wire=applyRaw(base,value);return ok({format:'ab2-typed-moment-v1',wire:wire,charCount:wire.length,orderRepairs:value.orders.length});}
        catch(error){return failure(error.code||'DELTA_FORMAT_INVALID','apply-moment-delta',{reason:error.message});}
    }
    return Object.freeze({create:create,apply:apply,format:format});
}
