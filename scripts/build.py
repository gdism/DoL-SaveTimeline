"""Local development build. No network, player storage, or legacy build execution."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import zipfile

ROOT = Path(__file__).resolve().parents[1]
COMMON = [
    "src/shared/installation.js",
    "src/shared/result.js",
    "src/adapters/game/target.js",
    "src/shared/data.js",
    "src/shared/normal-library-access.js",
    "src/adapters/game/known-methods.js",
    "src/rewind/moment-codec.js",
    "src/shared/session-snapshot.js",
    "src/shared/operation-coordinator.js",
    "src/shared/bytes.js",
    "src/shared/known-database.js",
    "src/shared/history-parameters.js",
    "src/shared/historical-settings.js",
    "src/shared/timeline-read-budgets.js", "src/rewind/moment-delta.js", "src/rewind/replay-context.js", "src/rewind/timeline-schema.js", "src/rewind/timeline-repository.js", "src/rewind/frozen-timeline.js", "src/rewind/timeline-compression.js", "src/rewind/normal-chain-binding.js", "src/rewind/timeline-attachment.js", "src/shared/portable-timeline.js", "src/shared/live-timeline.js", "src/rewind/attachment-store.js", "src/rewind/attachment-persistence.js",
    "src/shared/runtime-configuration.js", "src/shared/runtime-configuration-application.js", "src/shared/runtime-automatic-application.js", "src/shared/runtime-configuration-storage.js", "src/shared/runtime-configuration-activation.js", "src/shared/persistent-runtime-configuration.js", "src/shared/runtime-configuration-startup.js", "src/rewind/runtime-log-store.js", "src/rewind/runtime-diagnostics.js",
    "src/shared/zip-store.js",
    "src/shared/recovery-store.js",
    "src/shared/recovery-repository.js",
    "src/shared/recovery-service.js",
    "src/shared/bounded-lz.js",
    "src/shared/host.js",
    "src/shared/historical-backup-bridge.js", "src/shared/rewind-export-bridge.js", "src/shared/runtime-configuration-bridge.js", "src/shared/live-timeline-bridge.js",
    "src/adapters/game/native-save.js",
    "src/adapters/game/capabilities.js", "src/adapters/game/slots.js",
]
BACKUP = ["src/backup/original-file.js", "src/backup/idb-record.js", "src/adapters/game/native-validation.js", "src/adapters/loader/mods.js", "src/backup/idb-store.js", "src/backup/repository.js", "src/backup/record-content.js", "src/backup/continuity.js", "src/backup/first-export-store.js", "src/backup/first-export-state.js", "src/backup/log-content.js", "src/backup/collection-receipt.js", "src/backup/loaded-archive-scope.js", "src/backup/current-session.js", "src/backup/archive-stored-snapshot.js", "src/backup/archive-inspection.js", "src/backup/archive.js", "src/backup/operation-audit.js", "src/backup/services.js", "src/backup/current.js", "src/backup/manual.js", "src/backup/first-export-upgrade.js", "src/backup/first-export-ui.js", "src/backup/content-catalog.js", "src/backup/selected-components.js", "src/backup/legacy-store-reader.js", "src/backup/selection.js", "src/backup/library-ui.js", "src/backup/native-restore-ui.js", "src/backup/loaded-slots-ui.js", "src/backup/ui-shell.js", "src/backup/ui.js", "src/backup/all-native.js", "src/backup/rewind-persistence.js", "src/backup/content-collection.js", "src/backup/clone-export.js", "src/backup/clone-protection-store.js", "src/backup/clone-protected-archives.js", "src/backup/clone-target-inventory.js", "src/backup/clone-normal-extra-plan.js", "src/backup/clone-native-normal-extras.js", "src/backup/clone-normal-pair-extras.js", "src/backup/clone-normal-removal-receipts.js", "src/backup/stored-attachment-inventory.js", "src/backup/stored-attachment-snapshot.js", "src/backup/stored-attachment-import-receipt.js", "src/backup/stored-attachment-import.js", "src/backup/clone-loaded-archive-plan.js", "src/backup/clone-timeline-extra-plan.js", "src/backup/clone-protection.js", "src/backup/clone-data-store.js", "src/backup/clone-data-import.js", "src/backup/clone-persistent-settings.js", "src/backup/clone-session-plan.js", "src/backup/clone-coverage.js", "src/backup/clone-admission-budget.js", "src/backup/clone-loaded-extras.js", "src/backup/clone-loaded-archive-extras.js", "src/backup/clone-workflow.js", "src/backup/clone-transfer.js", "src/backup/clone-loaded-archive-ui.js", "src/backup/clone-normal-extras-ui.js", "src/backup/clone-target-inventory-ui.js", "src/backup/clone-admission-budget-ui.js", "src/backup/clone-continuation-ui.js", "src/backup/clone-import-ui.js", "src/backup/clone-full-export-ui.js", "src/backup/loaded-library-access.js", "src/backup/loaded-save-store.js", "src/backup/loaded-slot-store.js", "src/backup/loaded-slots.js", "src/backup/loaded-saves.js", "src/backup/native-session.js", "src/backup/native-file-application.js", "src/backup/archive-native-restore.js", "src/backup/archive-stored-import.js", "src/backup/archive-normal-import.js", "src/backup/archive-log-import.js", "src/backup/entry.js"]
PROFILES = {
    "backup-only": BACKUP,
    "rewind-only": [ "src/rewind/timeline-operation-audit.js", "src/rewind/entry-application.js", "src/rewind/timeline-store.js", "src/rewind/timeline-snapshot.js", "src/rewind/normal-timeline-completion.js", "src/rewind/timeline-archive.js", "src/rewind/stored-timeline-archive.js", "src/rewind/timeline-download.js", "src/rewind/timeline-import.js", "src/rewind/timeline-service.js", "src/rewind/timeline-preheat.js","src/rewind/timeline-preheat-ui.js", "src/rewind/timeline-recorder.js", "src/rewind/native-history-source.js", "src/rewind/history-service.js", "src/rewind/history-slot-source.js", "src/rewind/history-backup-source.js", "src/rewind/history-batch.js", "src/rewind/history-inventory.js", "src/rewind/history-inventory-extraction.js", "src/rewind/historical-background.js", "src/rewind/historical-configuration.js", "src/rewind/startup.js", "src/rewind/restore-ui.js", "src/rewind/entry.js"],

}
# Derive the combined profile to keep every rewind dependency identical.
PROFILES["combined"] = BACKUP + PROFILES["rewind-only"]

def sources(profile):
    return COMMON + PROFILES[profile] + ["src/profiles/" + profile + ".js"]

def bundle(profile):
    text = "\n".join((ROOT / p).read_text(encoding="utf-8") for p in sources(profile))
    return "(function () {\n'use strict';\ntry {\n" + text + (
        "\n} catch (error) {\n"
        "if (window.console) window.console.error('[AutoBackup M0]', error.message);\n"
        "}\n})();\n"
    )

def script_path(profile):
    return "script/AutoBackup2-" + profile + ".js"

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", default=str(ROOT / "build"))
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
            "name": "AutoBackup2-" + profile,
            "version": "0.1.0-m0",
            "styleFileList": [],
            "scriptFileList": [script_path(profile)],
            "tweeFileList": [],
            "imgFileList": [],
            "dependenceInfo": [{"modName": "ModLoader", "version": ">=2.101.1"}],
        }
        data = json.dumps(boot, ensure_ascii=False, indent=2).encode("utf-8")
        (folder / "boot.json").write_bytes(data)
        package = out / ("AutoBackup2-" + profile + "-0.1.0-m0.mod.zip")
        with zipfile.ZipFile(package, "w", zipfile.ZIP_DEFLATED) as archive:
            archive.writestr("boot.json", data)
            archive.writestr(script_path(profile), code.encode("utf-8"))
        with zipfile.ZipFile(package) as archive:
            assert set(archive.namelist()) == {"boot.json", script_path(profile)}
            assert archive.read("boot.json") == (folder / "boot.json").read_bytes()
            assert archive.read(boot["scriptFileList"][0]) == entry.read_bytes()
        reports.append({
            "profile": profile,
            "package": package.name,
            "sha256": hashlib.sha256(package.read_bytes()).hexdigest(),
            "sources": sources(profile),
            "scriptSha256": hashlib.sha256(entry.read_bytes()).hexdigest(),
            "scope": "M0/M1 development program; not a feature-complete release",
        })
    (out / "build-report.json").write_text(
        json.dumps(reports, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(json.dumps(reports, ensure_ascii=False, indent=2))

if __name__ == "__main__":
    main()
