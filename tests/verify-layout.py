import json
import re
import sys
from collections import Counter
from pathlib import Path

raw = Path(sys.argv[1]).read_text("utf8")
assert not re.search(r'inspect / failed|preview / partial|released-released|[a-zA-Z]:\\\\|"(variables|delta|history|baddies|password|token)"\s*:', raw)
events = [json.loads(line) for line in raw.splitlines()]
assert all(e["message"] and e["operationId"] and e["path"] for e in events)
steps = [e for e in events if e["stage"] == "layout"]
counts = Counter(e["code"] for e in steps)
print(len(events), "events", len(steps), "layout", counts)
assert all(e["durationMs"] >= 0 for e in steps)
assert not counts["error"]
assert {"main","home","first","native","sidebar","reset"} <= {e["target"] for e in steps if e["code"] == "saved"}
assert {"library","settings","backup","restore"} <= {e["target"] for e in steps if e["code"] == "mount"}
assert counts["original"] >= 3 and counts["open"] >= 3 and counts["return"] >= 4
assert any("回到游戏存档" in e["message"] for e in steps)
for stage, code in [("user","click"),("user","change"),("native-load","done"),("protection","saved"),("undo","done")]:
    hits = [e for e in events if e["stage"] == stage and e["code"] == code]
    print(stage, code, len(hits))
    assert hits
