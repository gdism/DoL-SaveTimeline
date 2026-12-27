'use strict';
const assert=require('node:assert/strict');
module.exports=async({ev,c,report,snap,wait})=>{
    const clicks=[];
    for(let i=0;i<4;i++){
        const [x,y]=await ev("(()=>{const b=el('shell-launch');b.scrollIntoView({block:'nearest'});const r=b.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()");
        for(const type of ['mousePressed','mouseReleased'])
            await c.send('Input.dispatchMouseEvent',{type,x,y,button:'left',clickCount:1});
        await wait(180);
        clicks.push(await ev("el('shell').hidden"));
    }
    report('toggle121',clicks);
    assert.deepEqual(clicks,[true,false,true,false]);
    await ev("testBackup111.shell.selectTab('rewind');testRewind111.refresh()");
    await wait(350);
    await ev(`(async()=>{
        await fixture111(65);
        change111('fold','w');change111('fold-count',2);change111('inner-fold','s');change111('inner-count',3);
        change111('merge','place');change111('scope','all');el('moment-25').click();
        window.testZoom121=z=>{
            const v=el('timeline-scroll'),r=v.getBoundingClientRect();
            el('zoom-reset').click();
            v.dispatchEvent(new WheelEvent('wheel',{ctrlKey:true,clientX:r.left+r.width/2,clientY:r.top+r.height/2,deltaY:-Math.log(z)/.002,cancelable:true}));
            const card=el('moment-25');
            return [el('zoom-reset').textContent,card?.innerText,scene111()[1],document.querySelectorAll('.ab2-subchain').length];
        };
        el('timeline-scroll').scrollIntoView({block:'center'});
    })()`);
    await wait(450);
    const data=[];
    for(const z of [1,.54,.35,.2,.1,.05,.01,.001,.00001,1]){
        const result=await ev('testZoom121('+z+')');
        data.push(result);report('zoom121',z,result);
        if(z===.54||z===.35||z===.1){await wait(240);await snap('overview-'+Math.round(z*100))}
    }
    assert(data[0][1].includes('购物中心')&&data[0][1].includes('450'));
    for(const row of data.slice(1,3))assert.equal(row[1],data[0][1]);
    for(const row of data){assert.equal(row[2],data[0][2]);assert.equal(row[3],1);assert.notEqual(row[0],'0%')}
    assert.equal(data.at(-1)[1],data[0][1]);
    report('buttons121',await ev(`(()=>{
        testZoom121(.35);el('zoom-out').click();const low=el('zoom-reset').textContent;
        el('zoom-in').click();const back=el('zoom-reset').textContent;
        el('zoom-reset').click();change111('merge','none');change111('fold','line');change111('scope','near');
        return [low,back,el('zoom-reset').textContent];
    })()`));
};