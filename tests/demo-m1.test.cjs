
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const demo=new Function(['shared/bytes','shared/graph-codec','backup/current','backup/legacy-store-reader'].map(f=>fs.readFileSync('src/'+f+'.js','utf8')).join('\n')+';return createDemo')();
test('whole-document limit separate from page, exact reread, conflict',async()=>{
 const data=[{id:1,text:'abc'},{id:2,text:'def'}],m=new Map();
 const d=demo({TextEncoder,crypto,localStorage:{getItem:()=>JSON.stringify(data)}},{read:async id=>m.get(id)||{},commit:async([r])=>m.set(r.header.backupId,r)},()=>({saveFile:b=>({text:new TextDecoder().decode(b)})}),()=>{},{document:500,page:10,bytes:30});
 const a=await d.page('localStorage');assert.equal(a.after,1);assert.equal(a.more,true);
 const b=await d.page('localStorage',a.after);assert.equal(b.after,2);
 await d.migrate(a.rows[0]);assert.match(await d.migrate(a.rows[0]),/重复/);
 data[0].text='other';await assert.rejects(d.migrate(a.rows[0]),/变化/);
 await assert.rejects(d.migrate((await d.page('localStorage')).rows[0]),/不同/);
 assert.equal(m.size,1)
})
