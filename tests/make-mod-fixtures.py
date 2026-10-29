"""Create inert target-owned Loader fixtures; never part of the product package."""
import json
from pathlib import Path
import sys
import zipfile

root = Path(__file__).resolve().parents[1]
out = Path(sys.argv[1]).resolve()
if not out.is_relative_to(root / 'build') or out.exists():
    raise SystemExit('New fixture directory inside this repository build directory required')
out.mkdir(parents=True)
for suffix in ['Z', 'A']:
    boot = {'name': 'AutoBackup2-Owned-Fixture-' + suffix, 'version': '1.0.0',
            'scriptFileList': [], 'styleFileList': [], 'tweeFileList': [], 'imgFileList': []}
    with zipfile.ZipFile(out / (suffix + '.zip'), 'w', zipfile.ZIP_DEFLATED) as archive:
        archive.writestr('boot.json', json.dumps(boot).encode('utf-8'))
        archive.writestr('data/中文.txt', ('owned fixture ' + suffix).encode('utf-8'))
print(json.dumps({'scope': 'Inert owned test mod fixtures', 'folder': str(out)}, ensure_ascii=False))
