// Finite, audited this-only helpers observed in the real DoL save. Never evaluate source.
function createKnownGameMethods(){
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
    return Object.freeze({encode:encode,decode:decode,literalArrays:true,extendedArrays:true,nullObjects:true});
}
