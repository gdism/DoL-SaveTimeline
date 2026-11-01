// Verify the scoped real-moment observation; private state bytes never enter Git.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const folder=path.resolve(process.argv[2]),report=JSON.parse(fs.readFileSync(path.join(folder,'game-check.json'),'utf8'));
assert.equal(report.status,'passed');assert.equal(report.profiles.length,3);
for(const profile of report.profiles){
    assert.equal(profile.status,'passed');assert.deepEqual(profile.cleanup,{browser:'closed',server:'closed'});
    const r=profile.coreP1;assert.equal(r.nativeImport.returnedFalse,false);assert.equal(r.nativeImport.returnedType,'undefined');
    assert.equal(r.imported.length,20);assert.equal(r.imported.index,16);assert.equal(r.imported.moment.types.function,6);
    assert.ok(r.imported.moment.types['[object Date]']>0&&r.imported.moment.types['[object Set]']>0);
    assert.equal(r.initial.activeIsMomentVariables,false);assert.ok(r.initial.activeVariableKeys>r.initial.momentVariableKeys);
    assert.equal(r.afterStep.index,17);assert.equal(r.afterStep.length,18);
    const before=r.eventSummary.slice(0,r.eventsBeforeStep),step=r.eventSummary.slice(r.eventsBeforeStep,r.eventsBeforeShow),show=r.eventSummary.slice(r.eventsBeforeShow);
    assert.equal(before[0].event,':historyupdate');assert.equal(step[0].event,':passageinit');assert.equal(step[1].event,':historyupdate');
    assert.equal(step.filter(e=>e.event===':historyupdate').length,1);assert.equal(show.filter(e=>e.event===':historyupdate').length,0);
    assert.notEqual(before[0].momentRef,step[1].momentRef);assert.ok(show.every(e=>e.momentRef===step[1].momentRef));
    assert.equal(step[1].momentPull,step[1].prngPull);assert.ok(r.afterStep.prng.pull>r.afterStep.momentPull);
    assert.equal(r.afterShow.length,r.afterStep.length);assert.ok(r.afterShow.prng.pull>r.afterStep.prng.pull);
    for(const [key,meta] of Object.entries(r.wires)){
        const bytes=fs.readFileSync(path.join(folder,profile.profile,key+'.json'));assert.equal(bytes.length,meta.bytes);
        assert.equal(createHash('sha256').update(bytes).digest('hex'),meta.sha256);
    }
    console.log(profile.profile+': real import/types, moment/active distinction, native create/show/PRNG boundaries and private evidence SHA verified');
}
