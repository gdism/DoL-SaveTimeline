
function createProtection(game,store,log){
    let busy=false,last;
    async function load(header,confirmLoad,undo=false,signal){
        if(busy)throw Error('正在恢复存档');
        busy=true;
        const token=game.token(),previous=last;
        let changed=false;
        try{
            const {body,header:h}=await store.read(header.backupId);
            signal?.throwIfAborted();
            if(!body||h.rev!==header.rev)throw Error('选择已过期');
            if(!game.start()){
                const snapshot=game.capture();
                const [protection]=await store.commit([{header:{title:'恢复前 · '+snapshot.details.data.title,library:'implicit',protection:true},body:snapshot}],signal);
                log('protect','saved');
                if(!undo)last=protection;
            }else if(!undo)last=null;
            signal?.throwIfAborted();
            if(!undo&&!await confirmLoad(h)){last=previous;log('load','cancel');return false}
            signal?.throwIfAborted();
            if(game.token()!==token||!game.start()&&!game.allowed())throw Error('游戏已推进或当前禁止加载');
            log('load',h.external?'external-confirmed':'local-confirmed');
            changed=true;
            game.restore(body);
            if(undo)last=null;
            log(undo?'undo':'load','success');
            return true;
        }catch(e){
            log('load',changed?'engine-error':'protection-error');
            throw Error(changed?'游戏加载失败，进度可能已变化。可撤回或关闭提示。':'恢复前检查失败，游戏未改变。'+e.message);
        }finally{busy=false}
    }
    return {load,undo:signal=>load(last,null,true,signal),get last(){return last}};
}

