// The build embeds only the screenshots relevant to this edition.
function renderTutorial(doc, page, timeline, library) {
    const images = typeof AB_TUTORIAL === 'undefined' ? {} : AB_TUTORIAL;
    const border = '1px solid var(--600,#444)';
    function add(parent, tag, text, style) {
        const node = doc.createElement(tag);
        if (text) node.textContent = text;
        if (style) node.style.cssText = style;
        parent.appendChild(node);
        return node;
    }
    const heading = 'display:block;font-weight:bold;font-size:1.15em;line-height:1.5;overflow-wrap:anywhere';
    add(page,'div','教程正在努力编写中，不会的可以直接在贴吧或者群里问，discord过段时间再上',heading);
    add(page,'div','模组交流q群：1138126512',heading);
    function section(parent, text) {
        const box=add(parent,'details',null,'box-sizing:border-box;min-width:0;margin:.4em 0;padding:0 .8em;background:var(--850,#111);border:'+border+';border-radius:0');
        add(box,'summary',text,'cursor:pointer;padding:.55em 0;font-weight:bold');
        return box;
    }
    const book=section(page,'📖 图文教程');
    book.id='ab2-tutorial';
    function enlarge(src, caption) {
        const modal=add(page,'dialog',null,'background:var(--850,#111);color:var(--000,#eee);border:'+border+';border-radius:0;padding:0;width:min(94vw,1200px);max-height:92vh;overflow:auto');
        modal.id='ab2-tutorial-view';
        modal.setAttribute('aria-label',caption);
        const bar=add(modal,'div',null,'position:sticky;top:0;background:var(--800,#222);padding:.5em;overflow:auto');
        const close=add(bar,'button','×','float:right;border-radius:0');
        close.type='button';
        close.setAttribute('aria-label','关闭大图');
        add(bar,'span',caption);
        const img=add(modal,'img',null,'display:block;width:100%;max-width:none');
        img.src=src;img.alt=caption;
        img.style.width='100%';
        img.onclick=()=>{img.style.width=img.style.width==='100%'?'max(100%, '+img.naturalWidth+'px)':'100%'};
        close.onclick=()=>modal.close();
        modal.onclick=e=>{if(e.target===modal)modal.close()};
        modal.onkeydown=e=>{if(e.key==='Escape'){e.stopPropagation();e.preventDefault();modal.close()}};
        modal.onclose=()=>modal.remove();
        modal.showModal();
    }
    let index=0;
    function chapter(title, body, key, caption) {
        const box=section(book,String(++index).padStart(2,'0')+' '+title);
        add(box,'p',body,'white-space:pre-line;line-height:1.6');
        if(!images[key])return;
        const btn=add(box,'button',null,'display:block;padding:0;border:0;background:none;max-width:100%;cursor:zoom-in');
        btn.type='button';
        const img=add(btn,'img',null,'display:block;box-sizing:border-box;max-width:100%;height:auto;border:'+border);
        img.alt=caption;img.src=images[key];
        btn.onclick=()=>enlarge(img.src,caption);
        add(box,'p',caption+'（点击放大）');
    }
    const pages=[];
    if(timeline)pages.push(['时间链','查看与管理时间链。','单击步骤查看详情，双击并确认后回到该步。再走新的选择会保留原分支。','02-options','展开高级选项后，可逐项调整主链排布和组内展开方式。']);
    if(library)pages.push(
        ['备份库','查看从全量备份中导入的存档。','在「已载入存档」查看导入记录，在「自动备份库」查找自动保存的进度。','01-library','高亮的是备份库。旧图中的「帮助」现已更名为「教程与帮助」。'],
        ['全量备份','把游戏存档、已装载的模组本体和全局状态打包成压缩包。','换机前点「准备完整备份包」，就绪后下载并妥善保存。'],
        ['恢复与导入','导入全量包或单个存档文件。','选择 ZIP 或 .save 文件，核对来源和模组版本，确认导入后在备份库加载。'],
        ['设置','调整入口与默认页面，部分设置仍在优化中。','可更改默认页和页签顺序。'],
        ['其他','管理性能参数和运行日志，部分设置仍在优化中。','排查问题时可在这里导出运行日志。'],
        ['教程与帮助','不知道怎么用请到这里来。','展开对应页面的章节，或查看下方常见疑问。']);
    chapter('整体介绍',pages.map(([name,text])=>name+'：'+text).join('\n'));
    for(const [name,intro,help,key,caption] of pages)chapter(name,intro+help,key,caption);
}
