
const {test}=require('node:test'),assert=require('node:assert/strict');
const cloud=new Function(require('fs').readFileSync('src/backup/operation-audit.js','utf8')+';return createCloud')();
test('mock provider: manual only / failure / retry / cancel',async()=>{
 const log=[],api=cloud((...a)=>log.push(a));let data,first=true;
 api.register('mock',{async upload(x){if(first){first=false;throw Error('offline')}data=x},async pull(){return data}});
 assert.equal(log.length,0);await assert.rejects(api.run('mock','upload',1));
 await api.retry('mock','upload',42);assert.equal(await api.run('mock','pull'),42);
 const pending=api.run('mock','pull');api.cancel();await assert.rejects(pending);
 assert.equal(log.at(-1)[1],'cancel');
});
