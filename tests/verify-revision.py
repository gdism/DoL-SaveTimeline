import os
import hashlib, json, re, sys, zipfile
from pathlib import Path
root = Path(os.environ['AB_TEST_ROOT'])
rev = sys.argv[1]
assert re.fullmatch('rev[0-9]+', rev)
A, B = [root / f'{side}-{rev}-downloads' for side in ('A','B2' if len(sys.argv)>2 and sys.argv[2]=='B2' else 'B')]
sha = lambda data: hashlib.sha256(data).hexdigest()
with zipfile.ZipFile(A / 'AutoBackup.zip') as z:
    manifest = json.loads(z.read('manifest.json'))
    mods = [m for m in manifest['meta']['mods'] if 'path' in m]
    assert len(mods)==27 and len(manifest['meta']['mods'])==54
    assert len(z.namelist())==len(manifest['entries'])+1
    for entry in manifest['entries']:
        assert sha(z.read(entry['path']))==entry['sha256']
    for i,m in enumerate(mods,1):
        assert m['path'].startswith(f'mods/{i:02}_') and 'LongerCombat' not in m['path']
        assert m['path'].endswith(('.zip','.modpack'))
        src=next(Path(os.environ['AB_MODS']).glob(f'{i if i<26 else 27:02}_*')) if i<27 else Path('build')/rev/('AutoBackup-backup-only-'+json.loads(Path('package.json').read_text())['version']+'.mod.zip')
        assert sha(z.read(m['path']))==sha(src.read_bytes()),m['path']
    print('Original bytes matched',len(mods),[m['path'] for m in mods[:2]+mods[22:]])
for side in (A,B):
    log=side/'AutoBackup.jsonl'
    if not log.exists():
        raise RuntimeError('Missing log '+side.name)
    lines=log.read_text('utf8').splitlines()
    entries=[json.loads(s) for s in lines]
    for line,e in zip(lines,entries):
        assert not re.search(r'inspect / failed|preview / partial|released-released|host · rejected|load · success|[a-zA-Z]:\\\\|"(variables|delta|history|baddies|password|token)"\s*:',line),e['stage']
        assert e['message'] and e['path'] and e['stage'] and e['operationId']
        if e['code']=='done': assert 'durationMs' in e
    def matches(stage,code=None):
        return [e for e in entries if e['stage']==stage and (not code or e['code']==code)]
    print(side.name,len(lines),sha(log.read_bytes()),'clicks',len(matches('user','click')),'loads',len(matches('native-load','done')),'protect',len(matches('protection','saved')))
    for e in entries:
        if e['code']!='start' or e['stage']=='log-export': continue
        ends=[x for x in matches(e['stage']) if x['operationId']==e['operationId'] and x['code']!='start' and 'durationMs' in x]
        assert ends,(e['stage'],e['operationId'])
    if side==B:
        e=matches('inspect','ARCHIVE_SIZE_EXCEEDED')[0]
        assert e['actual']==(A/'AutoBackup.zip').stat().st_size and e['limit']==134217728 and e['profile']=='tiny'
        assert len(matches('confirm','accepted'))==8
        assert [e['target'] for e in matches('install-mods','installed')]==[m['name'] for m in mods[:-1]]
        assert len(matches('native-load','done'))>=9 and len(matches('protection','saved'))>=8
        for stage,code in [('install-mods','refresh'),('install-mods','verified'),('preview','done'),('import-saves','committed'),('user','change'),('user','file'),('undo','done')]:
            assert matches(stage,code),(stage,code)
