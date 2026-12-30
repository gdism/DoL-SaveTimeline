"""Local development build. No network, player storage, or legacy build execution."""
import argparse
import base64
import hashlib
import json
from pathlib import Path
import subprocess
import zipfile

ROOT = Path(__file__).resolve().parents[1]
VERSION = json.loads((ROOT/'package.json').read_text('utf8'))['version']
COMMON = ["src/shared/constants.js","src/shared/tutorial.js","src/shared/file-save.js","src/shared/bytes.js","src/shared/graph-codec.js"]
BACKUP = ["src/shared/"+n+".js" for n in ("bounded-lz","zip-store")] + ["src/backup/"+n+".js" for n in ("current","idb-store","idb-record","clone-protection","archive","first-export-store","legacy-store-reader","operation-audit","backup-service","library-ui","content-catalog","ui","ui-shell")] + ["src/adapters/loader/mods.js","src/backup/entry.js"]
REWIND = ["src/rewind/"+n+".js" for n in ("timeline-store","moment-pipeline","timeline-transfer","timeline-controller","rewind-ui","entry")]
PROFILES = {"backup-only": BACKUP, "rewind-only": ["src/backup/current.js","src/backup/operation-audit.js"] + REWIND, "combined": BACKUP + REWIND}

def sources(profile):
    return COMMON + PROFILES[profile]

def bundle(profile):
    images = {}
    for name, excluded in [('01-library', 'rewind-only'), ('02-options', 'backup-only')]:
        if profile != excluded:
            raw = (ROOT / 'assets' / 'tutorial' / (name + '.png')).read_bytes()
            images[name] = 'data:image/png;base64,' + base64.b64encode(raw).decode('ascii')
    text = 'const AB_TUTORIAL=' + json.dumps(images) + ';\n' + "\n".join((ROOT / p).read_text(encoding="utf-8") for p in sources(profile))
    return "(function SaveTimelineRuntime() {\n'use strict';\ntry {\nconst AB_VERSION="+json.dumps(VERSION)+";\n" + text + (
        "\n} catch (error) {\n"
        "if (window.console) window.console.error('[SaveTimeline]', error.message);\n"
        "}\n})();\n"
    )

def package_name(profile):
    return "SaveTimeline" if profile == "combined" else "SaveTimeline-" + profile

def script_path(profile):
    return "script/" + package_name(profile) + ".js"

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", default=str(ROOT / "build" / VERSION))
    args = parser.parse_args()
    out = Path(args.out).resolve()
    if out.exists():
        raise SystemExit("Refusing to overwrite existing build output: " + str(out))
    out.mkdir(parents=True)
    reports = []
    assert len({script_path(p) for p in PROFILES}) == len(PROFILES)
    for profile in PROFILES:
        folder = out / profile
        (folder / "script").mkdir(parents=True)
        entry = folder / script_path(profile)
        code = bundle(profile)
        entry.write_text(code, encoding="utf-8", newline="\n")
        subprocess.run(["node", "--check", str(entry)], check=True)
        boot = {
            "name": package_name(profile),
            "version": VERSION,
            "nickName": package_name(profile),
            "styleFileList": [],
            "scriptFileList": [], "scriptFileList_preload": [script_path(profile)],
            "tweeFileList": [],
            "imgFileList": [],
            "dependenceInfo": [{"modName": "ModLoader", "version": ">=2.101.1"}],
        }
        data = json.dumps(boot, ensure_ascii=False, indent=2).encode("utf-8")
        (folder / "boot.json").write_bytes(data)
        package = out / (package_name(profile) + "-" + VERSION + ".mod.zip")
        with zipfile.ZipFile(package, "w", zipfile.ZIP_DEFLATED) as archive:
            # ZIP timestamps must not change the SHA-256 between acceptance and release.
            for name, payload in [("boot.json", data), (script_path(profile), code.encode("utf-8"))]:
                member = zipfile.ZipInfo(name)
                member.create_system = 0
                member.compress_type = zipfile.ZIP_DEFLATED
                archive.writestr(member, payload)
        with zipfile.ZipFile(package) as archive:
            assert set(archive.namelist()) == {"boot.json", script_path(profile)}
            assert archive.read("boot.json") == (folder / "boot.json").read_bytes()
            manifest = json.loads(archive.read("boot.json"))
            assert manifest["version"] == VERSION
            assert package.name == f'{package_name(profile)}-{VERSION}.mod.zip'
            assert archive.read(boot["scriptFileList_preload"][0]) == entry.read_bytes()
        reports.append({
            "profile": profile,
            "package": package.name,
            "sha256": hashlib.sha256(package.read_bytes()).hexdigest(),
            "sources": sources(profile),
            "scriptSha256": hashlib.sha256(entry.read_bytes()).hexdigest(),
            "scope": profile,
        })
    (out / "build-report.json").write_text(
        json.dumps(reports, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(json.dumps(reports, ensure_ascii=False, indent=2))

if __name__ == "__main__":
    main()
