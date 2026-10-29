"""Extract the pinned game's JSZip only into ignored, task-owned private test input."""
import hashlib
import json
from pathlib import Path
import re
import sys

target = Path(__file__).resolve().parent / 'private' / 'jszip.cjs'
source = Path(sys.argv[1]).resolve()
expected = '226df1c224b6c114f12107ad8c8ad3847716806f6c3eb697d343a37d79202ed5'
raw = source.read_bytes()
if hashlib.sha256(raw).hexdigest() != expected:
    raise SystemExit('Pinned game SHA-256 mismatch')
if target.exists():
    raise SystemExit('Refusing existing JSZip fixture')
text = raw.decode('utf-8')
start = text.index('/***/ "./node_modules/jszip/dist/jszip.min.js":')
match = re.search(r'\beval\(("(?:\\.|[^"\\])*")\);', text[start:])
if not match:
    raise SystemExit('Reviewed webpack eval-string boundary absent')
body = json.loads(match.group(1))
if 'JSZip v3.10.1' not in body or 'module.exports=e()' not in body:
    raise SystemExit('Unexpected JSZip module')
target.write_bytes(body.encode('utf-8'))
record = {'source': str(source), 'sourceSha256': expected, 'target': str(target),
          'bytes': target.stat().st_size, 'sha256': hashlib.sha256(target.read_bytes()).hexdigest(),
          'scope': 'Private test fixture; not bundled or committed'}
target.with_name('jszip-provenance.json').write_text(json.dumps(record, ensure_ascii=False, indent=2), encoding='utf-8')
print(json.dumps(record, ensure_ascii=False))
