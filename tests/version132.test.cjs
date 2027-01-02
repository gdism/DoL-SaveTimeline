const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const factory=()=>Function(fs.readFileSync('src/shared/file-save.js','utf8')+';return [ab2SaveFile,ab2FileType]')();
const native=saveFile=>({cordova:{plugins:{saveDialog:{saveFile}}}});
test('Android save waits for native completion and excludes concurrent requests', async()=>{
    const [save,mime]=factory(), notes=[];
    const data=new Blob([new Uint8Array([0,255])],{type:mime('a.zip')});
    let finish;
    const host=native((blob,n)=>{
        assert.equal(n,'a.zip');assert.equal(blob,data);assert.equal(blob.type,'application/zip');
        return new Promise(ok=>finish=ok);
    });
    const job=save(host,data,'a.zip',x=>notes.push(x));
    assert.doesNotMatch(notes[0],/已保存/);
    await save(host,data,'a.zip',x=>notes.push(x));
    assert.match(notes[1],/稍后/);
    finish('content://example/private');
    assert.equal(await job,'saved');
    assert.match(notes[2],/尚未校验/);assert.doesNotMatch(notes[2],/content:/);
});
test('Cordova cancellation, disk failure and retry stay distinct',async()=>{
    const [save]=factory();
    for(const [error,status] of [['The dialog has been cancelled','cancelled'],[Error('disk full'),'error'],[null,'saved']]){
        assert.equal(await save(native(async()=>{if(error)throw error}),new Blob(['x']),'x.save',()=>{}),status);
    }
});
test('Android file picker closes after writing and reports actual name',async()=>{
    const [save]=factory(),calls=[];
    const host={navigator:{userAgent:'Android'},showSaveFilePicker:async()=>({name:'other.zip',
        createWritable:async()=>({write:async b=>calls.push(b.size),close:async()=>calls.push('closed')})})};
    assert.equal(await save(host,new Blob(['abc']),'a.zip',x=>calls.push(x)),'saved');
    assert.deepEqual(calls.slice(0,2),[3,'closed']);assert.match(calls[2],/other.zip/);
});
test('browser link only reports request and releases its URL later',async()=>{
    const [save]=factory(),a={click(){this.clicked=true},remove(){}};
    let later,revoked,note;
    const host={document:{createElement:()=>a,body:{appendChild(){}}},URL:{createObjectURL:()=>'blob:test',revokeObjectURL:u=>revoked=u},setTimeout:f=>later=f};
    assert.equal(await save(host,new Blob(['x']),'档.save',x=>note=x),'sent');
    assert.ok(a.clicked);assert.equal(a.download,'档.save');assert.match(note,/无法确认/);
    assert.equal(revoked,undefined);later();assert.equal(revoked,'blob:test');
});
