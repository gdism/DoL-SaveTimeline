// Finite, audited this-only helpers observed in the real DoL save. Never evaluate source.
function createKnownGameMethods(host, nativeProjection = false){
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
    // Restore public fields onto the current host prototype without running initializers.
    // Private fields cannot be reconstructed with Object.create.
    function clothesPrototype(){
        const ctor=host?.ClothesItem;if(typeof ctor!=='function'||Object.getPrototypeOf(ctor)!==Function.prototype||Object.getOwnPropertySymbols(ctor).length)return null;
        if(Object.getOwnPropertyNames(ctor).some(key=>!['length','name','prototype'].includes(key))||Object.values(Object.getOwnPropertyDescriptors(ctor)).some(d=>d.get||d.set))return null;
        const proto=Object.getOwnPropertyDescriptor(ctor,'prototype')?.value;
        if(!proto||Object.getPrototypeOf(proto)!==Object.prototype||Reflect.ownKeys(proto).length!==1||Object.getOwnPropertyDescriptor(proto,'constructor')?.value!==ctor)return null;
        if(ctor.name!=='ClothesItem')return null;
        if(nativeProjection)return proto;
        if(ctor.length!==1)return null;
        const source=Function.prototype.toString.call(ctor);
        return /^class\s/.test(source)&&!source.replace(/(['"])#[a-fA-F0-9]{3,8}\1/g,'').includes('#')?proto:null;
    }
    function encodePrototype(proto){return proto&&proto===clothesPrototype()?'dol-clothes-item-v1':null;}
    function decodePrototype(kind){return !nativeProjection&&kind==='dol-clothes-item-v1'?clothesPrototype():null;}
    // Match native public fields only. Never consult or execute a mod serializer.
    function slotClass(proto){
        if (!nativeProjection || Object.getPrototypeOf(proto)!==Object.prototype ||
            Object.getOwnPropertySymbols(proto).length) return null;
        const d=Object.getOwnPropertyDescriptors(proto),ctor=d.constructor?.value;
        if (typeof ctor!=='function'||Object.getOwnPropertyDescriptor(ctor,'prototype')?.value!==proto ||
            Object.hasOwn(d,'toJSON')||Object.values(d).some(v=>v.enumerable||v.get||v.set||typeof v.value!=='function'))return null;
        const source=Function.prototype.toString.call(ctor);
        if(!/^class\s/.test(source)||source.includes('#'))return null;
        return Object.getOwnPropertyDescriptor(ctor,'name')?.value||null;
    }
    return Object.freeze({slotClass,encode:encode,decode:decode,encodePrototype:encodePrototype,decodePrototype:decodePrototype,literalArrays:true,extendedArrays:true,nullObjects:true});
}
