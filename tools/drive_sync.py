"""Google Drive checkpoint bridge between local PC workspace and Gemini Cloud Task.

Usage:
  python tools/drive_sync.py status
  python tools/drive_sync.py push --note "Short handoff summary"
  python tools/drive_sync.py pull

Environment / defaults:
  Default Drive root: G:\\My Drive\\CHP knowledge (override with --drive-root or CHP_DRIVE_ROOT)
  Checkpoints folder: <drive-root>\\checkpoints\\
  Static PDF vault:   <drive-root>\\data\\plant\\originals\\
"""
from __future__ import annotations

import argparse
from contextlib import closing
import datetime as dt
import hashlib
import json
import os
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_DRIVE_ROOT = Path(os.environ.get("CHP_DRIVE_ROOT", r"G:\My Drive\CHP knowledge"))

INCLUDE_DIRS = ("chp", "dist", "tests", "tools", "examples")
INCLUDE_ROOT_GLOBS = (".gitignore", "*.md", "requirements.txt", "*.bat", "*.sh")
SKIP_DIR_NAMES = {"__pycache__", ".pytest_cache", ".venv", ".venv-cad", "node_modules"}
SKIP_FILE_SUFFIXES = (".pyc", ".pyo", ".tmp", ".lock")
SKIP_FILE_NAMES = {".DS_Store", "Thumbs.db"}


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def run_git(*args: str, cwd: Path = ROOT, check: bool = True) -> str:
    res = subprocess.run(
        ["git", *args],
        cwd=str(cwd),
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    if check and res.returncode != 0:
        raise RuntimeError(f"git {' '.join(args)} failed: {res.stderr.strip()}")
    return res.stdout.strip()


def db_info(db_path: Path) -> dict:
    with closing(sqlite3.connect(db_path.as_uri() + "?mode=ro", uri=True)) as con:
        version = int(con.execute("SELECT value FROM meta WHERE key='version'").fetchone()[0])
        docs = con.execute("SELECT COUNT(*) FROM documents").fetchone()[0]
        entities = con.execute("SELECT COUNT(*) FROM entities").fetchone()[0]
        assertions = con.execute("SELECT COUNT(*) FROM assertions").fetchone()[0]
        pending = con.execute("SELECT COUNT(*) FROM proposals WHERE status='pending'").fetchone()[0]
        head_row = con.execute("SELECT hash FROM versions WHERE version=?", (version,)).fetchone()
        version_hash = head_row[0] if head_row else ""
    return {
        "version": version,
        "version_hash": version_hash,
        "documents": docs,
        "entities": entities,
        "assertions": assertions,
        "pending_proposals": pending,
        "db_sha256": sha256_file(db_path),
    }


def backup_sqlite(src: Path, dst: Path) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    with closing(sqlite3.connect(src.as_uri() + "?mode=ro", uri=True)) as src_con:
        with closing(sqlite3.connect(str(dst))) as dst_con:
            src_con.backup(dst_con)


def verify_plant(plant_dir: Path, require_files: bool = False) -> dict:
    sys.path.insert(0, str(ROOT))
    from chp.verify import verify

    return verify(plant_dir, require_files=require_files)


def load_latest(checkpoints_dir: Path) -> dict | None:
    latest_path = checkpoints_dir / "LATEST.json"
    if not latest_path.is_file():
        return None
    return json.loads(latest_path.read_text(encoding="utf-8"))


def save_json_atomic(path: Path, data: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
    os.replace(tmp, path)


def drive_originals_index(drive_orig: Path) -> dict[str, Path]:
    if not drive_orig.is_dir():
        return {}
    out: dict[str, Path] = {}
    for p in drive_orig.iterdir():
        if p.is_file():
            out[p.stem] = p
            out[p.name] = p
    return out


def sync_originals_to_drive(drive_root: Path) -> int:
    local_orig = ROOT / "data" / "plant" / "originals"
    drive_orig = drive_root / "data" / "plant" / "originals"
    drive_orig.mkdir(parents=True, exist_ok=True)
    existing = drive_originals_index(drive_orig)
    copied = 0
    with closing(sqlite3.connect((ROOT / "data" / "plant" / "plant.sqlite3").as_uri() + "?mode=ro", uri=True)) as con:
        docs = con.execute("SELECT sha256, name, media_type FROM documents").fetchall()
    for sha, name, media_type in docs:
        if not sha or sha in existing:
            continue
        src = local_orig / sha
        if not src.is_file():
            continue
        ext = ".pdf" if (media_type == "application/pdf" or (name or "").lower().endswith(".pdf")) else ""
        dst = drive_orig / f"{sha}{ext}"
        tmp = dst.with_suffix(dst.suffix + ".tmp")
        shutil.copy2(src, tmp)
        os.replace(tmp, dst)
        copied += 1
    return copied


def sync_missing_originals_from_drive(drive_root: Path, db_path: Path) -> int:
    local_orig = ROOT / "data" / "plant" / "originals"
    local_orig.mkdir(parents=True, exist_ok=True)
    drive_idx = drive_originals_index(drive_root / "data" / "plant" / "originals")
    copied = 0
    with closing(sqlite3.connect(db_path.as_uri() + "?mode=ro", uri=True)) as con:
        shas = [r[0] for r in con.execute("SELECT sha256 FROM documents").fetchall() if r[0]]
    for sha in shas:
        dst = local_orig / sha
        if dst.is_file():
            continue
        src = drive_idx.get(sha)
        if src and src.is_file():
            shutil.copy2(src, dst)
            copied += 1
    return copied


def next_sequence(checkpoints_dir: Path, date_str: str) -> int:
    seq = 0
    if checkpoints_dir.is_dir():
        for p in checkpoints_dir.glob(f"chp_*_{date_str}_*.zip"):
            parts = p.stem.split("_")
            for tok in parts:
                if tok.isdigit() and len(tok) == 2:
                    seq = max(seq, int(tok))
    return seq + 1


def git_is_ancestor(ancestor: str, descendant: str) -> bool:
    if not ancestor or not descendant:
        return False
    res = subprocess.run(
        ["git", "merge-base", "--is-ancestor", ancestor, descendant],
        cwd=str(ROOT),
        capture_output=True,
    )
    return res.returncode == 0


def cmd_status(args: argparse.Namespace) -> int:
    drive_root = Path(args.drive_root)
    checkpoints_dir = drive_root / "checkpoints"
    latest = load_latest(checkpoints_dir)
    local_db = db_info(ROOT / "data" / "plant" / "plant.sqlite3")
    git_head = run_git("rev-parse", "HEAD")
    git_branch = run_git("rev-parse", "--abbrev-ref", "HEAD")
    dirty = [line for line in run_git("status", "--porcelain").splitlines() if line.strip()]
    drive_idx = drive_originals_index(drive_root / "data" / "plant" / "originals")
    with closing(sqlite3.connect((ROOT / "data" / "plant" / "plant.sqlite3").as_uri() + "?mode=ro", uri=True)) as con:
        db_shas = [r[0] for r in con.execute("SELECT sha256 FROM documents").fetchall() if r[0]]
    missing_on_drive = sum(1 for s in db_shas if s not in drive_idx)

    state = "NO_CLOUD_CHECKPOINT"
    if latest:
        same_db = latest.get("version_hash") == local_db["version_hash"]
        same_git = latest.get("git_head") == git_head
        if same_db and same_git and not dirty:
            state = "IN_SYNC"
        elif latest.get("model_version", 0) > local_db["version"] or (
            latest.get("updated_by") == "cloud" and not same_git and not git_is_ancestor(latest.get("git_head", ""), git_head)
        ):
            state = "CLOUD_AHEAD_PULL_RECOMMENDED"
        else:
            state = "LOCAL_AHEAD_PUSH_RECOMMENDED"

    report = {
        "sync_state": state,
        "drive_root": str(drive_root),
        "drive_accessible": drive_root.is_dir(),
        "local": {
            "branch": git_branch,
            "git_head": git_head[:12],
            "dirty_files": len(dirty),
            "model_version": local_db["version"],
            "documents": local_db["documents"],
            "entities": local_db["entities"],
            "assertions": local_db["assertions"],
            "pending_proposals": local_db["pending_proposals"],
        },
        "drive_latest": latest,
        "originals_missing_on_drive": missing_on_drive,
    }
    print(json.dumps(report, indent=2))
    return 0


def build_checkpoint_zip(out_zip: Path) -> tuple[int, str, str]:
    """Create checkpoint zip with .git, active code/docs/tests/tools/examples, and SQLite DBs."""
    file_count = 0
    with tempfile.TemporaryDirectory(prefix="chp_sync_stage_") as tmp:
        tmp_dir = Path(tmp)
        plant_snap = tmp_dir / "plant.sqlite3"
        demo_snap = tmp_dir / "demo.sqlite3"
        backup_sqlite(ROOT / "data" / "plant" / "plant.sqlite3", plant_snap)
        backup_sqlite(ROOT / "data" / "demo" / "plant.sqlite3", demo_snap)
        db_sha = sha256_file(plant_snap)

        tmp_zip = out_zip.with_suffix(".zip.tmp")
        with zipfile.ZipFile(tmp_zip, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
            def add_file(src: Path, arc: str) -> None:
                nonlocal file_count
                zf.write(src, arc.replace("\\", "/"))
                file_count += 1

            # 1. Full .git directory
            git_dir = ROOT / ".git"
            for r, dirs, files in os.walk(git_dir):
                for fname in sorted(files):
                    if fname.endswith(".lock"):
                        continue
                    src = Path(r) / fname
                    add_file(src, str(src.relative_to(ROOT)))

            # 2. Root active files
            added_root: set[Path] = set()
            for pattern in INCLUDE_ROOT_GLOBS:
                for p in sorted(ROOT.glob(pattern)):
                    if p.is_file() and p not in added_root:
                        add_file(p, p.name)
                        added_root.add(p)

            # 3. Active source/test/tool/example directories
            for folder in INCLUDE_DIRS:
                base = ROOT / folder
                if not base.is_dir():
                    continue
                for r, dirs, files in os.walk(base):
                    dirs[:] = sorted(d for d in dirs if d not in SKIP_DIR_NAMES)
                    for fname in sorted(files):
                        if fname in SKIP_FILE_NAMES or fname.endswith(SKIP_FILE_SUFFIXES):
                            continue
                        src = Path(r) / fname
                        add_file(src, str(src.relative_to(ROOT)))

            # 4. Consistent SQLite DB snapshots + referenced meshes (no originals/renders/settings)
            add_file(plant_snap, "data/plant/plant.sqlite3")
            add_file(demo_snap, "data/demo/plant.sqlite3")
            meshes_dir = ROOT / "data" / "plant" / "meshes"
            if meshes_dir.is_dir():
                for p in sorted(meshes_dir.iterdir()):
                    if p.is_file():
                        add_file(p, f"data/plant/meshes/{p.name}")

        zip_sha = sha256_file(tmp_zip)
        os.replace(tmp_zip, out_zip)
    return file_count, zip_sha, db_sha


def cmd_push(args: argparse.Namespace) -> int:
    drive_root = Path(args.drive_root)
    if not drive_root.is_dir():
        raise RuntimeError(f"Google Drive root not found: {drive_root}")
    checkpoints_dir = drive_root / "checkpoints"
    checkpoints_dir.mkdir(parents=True, exist_ok=True)

    dirty = [line for line in run_git("status", "--porcelain").splitlines() if line.strip()]
    if dirty and not args.allow_dirty:
        raise RuntimeError(
            f"Working tree has {len(dirty)} uncommitted change(s). Commit first or pass --allow-dirty."
        )

    git_head = run_git("rev-parse", "HEAD")
    git_branch = run_git("rev-parse", "--abbrev-ref", "HEAD")
    local_db = db_info(ROOT / "data" / "plant" / "plant.sqlite3")

    latest = load_latest(checkpoints_dir)
    if latest and not args.force:
        if latest.get("model_version", 0) > local_db["version"]:
            raise RuntimeError(
                f"Cloud checkpoint is at v{latest['model_version']} (> local v{local_db['version']}). "
                "Run pull first or pass --force."
            )
        if latest.get("updated_by") == "cloud" and latest.get("git_head") and not git_is_ancestor(latest["git_head"], git_head):
            raise RuntimeError(
                f"Cloud checkpoint commit {latest['git_head'][:12]} is not an ancestor of local HEAD {git_head[:12]}. "
                "Run pull first or pass --force."
            )

    # Verify DB before pushing
    ver = verify_plant(ROOT / "data" / "plant", require_files=not args.lite_verify)
    if not ver["ok"]:
        raise RuntimeError(f"chp.verify failed before push: {ver['errors']}")

    copied_orig = sync_originals_to_drive(drive_root)
    date_str = dt.datetime.now().strftime("%Y-%m-%d")
    seq = next_sequence(checkpoints_dir, date_str)
    zip_name = f"chp_v{local_db['version']}_{date_str}_{seq:02d}_pc.zip"
    out_zip = checkpoints_dir / zip_name

    file_count, zip_sha, db_sha = build_checkpoint_zip(out_zip)
    manifest = {
        "schema_version": 1,
        "latest_zip": zip_name,
        "zip_sha256": zip_sha,
        "zip_bytes": out_zip.stat().st_size,
        "zip_entries": file_count,
        "model_version": local_db["version"],
        "version_hash": local_db["version_hash"],
        "db_sha256": db_sha,
        "documents": local_db["documents"],
        "entities": local_db["entities"],
        "assertions": local_db["assertions"],
        "pending_proposals": local_db["pending_proposals"],
        "git_head": git_head,
        "git_branch": git_branch,
        "updated_by": "pc",
        "updated_at": dt.datetime.now(dt.timezone.utc).isoformat(),
        "base_zip": latest.get("latest_zip") if latest else None,
        "handoff_note": args.note or "PC checkpoint pushed cleanly.",
        "originals_vault": "data/plant/originals",
        "originals_copied_this_push": copied_orig,
    }
    save_json_atomic(checkpoints_dir / "LATEST.json", manifest)
    print(json.dumps(manifest, indent=2))
    return 0


def detect_extracted_root(stage_dir: Path) -> Path:
    if (stage_dir / "chp").is_dir() and (stage_dir / "data" / "plant" / "plant.sqlite3").is_file():
        return stage_dir
    subdirs = [p for p in stage_dir.iterdir() if p.is_dir()]
    if len(subdirs) == 1 and (subdirs[0] / "chp").is_dir() and (subdirs[0] / "data" / "plant" / "plant.sqlite3").is_file():
        return subdirs[0]
    raise RuntimeError("Could not locate project root (chp/ + data/plant/plant.sqlite3) inside checkpoint zip.")


def check_linear_db_history(local_db: Path, incoming_db: Path) -> tuple[bool, str]:
    with closing(sqlite3.connect(local_db.as_uri() + "?mode=ro", uri=True)) as lcon, closing(
        sqlite3.connect(incoming_db.as_uri() + "?mode=ro", uri=True)
    ) as icon:
        lver = int(lcon.execute("SELECT value FROM meta WHERE key='version'").fetchone()[0])
        iver = int(icon.execute("SELECT value FROM meta WHERE key='version'").fetchone()[0])
        if iver < lver:
            return False, f"Incoming DB version v{iver} is behind local v{lver}."
        lhash = lcon.execute("SELECT hash FROM versions WHERE version=?", (lver,)).fetchone()
        ihash = icon.execute("SELECT hash FROM versions WHERE version=?", (lver,)).fetchone()
        if lhash and ihash and lhash[0] != ihash[0]:
            return False, f"Split-brain DB history detected at v{lver}: local hash {lhash[0][:12]} != incoming {ihash[0][:12]}."
    return True, f"Clean forward history v{lver} -> v{iver}."


def cmd_pull(args: argparse.Namespace) -> int:
    drive_root = Path(args.drive_root)
    checkpoints_dir = drive_root / "checkpoints"
    latest = load_latest(checkpoints_dir)
    if args.zip:
        zip_path = checkpoints_dir / args.zip if not Path(args.zip).is_file() else Path(args.zip)
    elif latest:
        zip_path = checkpoints_dir / latest["latest_zip"]
    else:
        raise RuntimeError(f"No LATEST.json found in {checkpoints_dir}")

    if not zip_path.is_file():
        raise RuntimeError(f"Checkpoint zip not found: {zip_path}")

    if latest and not args.zip and latest.get("zip_sha256"):
        actual_sha = sha256_file(zip_path)
        if actual_sha != latest["zip_sha256"]:
            raise RuntimeError(
                f"Zip SHA-256 mismatch for {zip_path.name}: expected {latest['zip_sha256'][:12]}, got {actual_sha[:12]} "
                "(Drive may still be syncing)."
            )

    dirty = [line for line in run_git("status", "--porcelain").splitlines() if line.strip()]
    if dirty and not args.force:
        raise RuntimeError(
            f"Local working tree has {len(dirty)} uncommitted change(s). Commit/stash before pull or pass --force."
        )

    old_head = run_git("rev-parse", "HEAD")
    old_tracked = set(run_git("ls-files").splitlines())

    with tempfile.TemporaryDirectory(prefix="chp_sync_pull_") as tmp:
        stage = Path(tmp) / "extracted"
        stage.mkdir(parents=True)
        with zipfile.ZipFile(zip_path, "r") as zf:
            zf.extractall(stage)
        src_root = detect_extracted_root(stage)

        # Verify incoming DB BEFORE touching live workspace
        incoming_db = src_root / "data" / "plant" / "plant.sqlite3"
        ver_in = verify_plant(src_root / "data" / "plant", require_files=False)
        if not ver_in["ok"]:
            raise RuntimeError(f"Incoming checkpoint DB failed chp.verify: {ver_in['errors']}")

        ok_hist, hist_msg = check_linear_db_history(ROOT / "data" / "plant" / "plant.sqlite3", incoming_db)
        if not ok_hist and not args.force:
            raise RuntimeError(hist_msg + " Aborting pull (use --force to override).")

        # Backup current local DBs before applying
        ts = dt.datetime.now().strftime("%Y%m%d_%H%M%S")
        backup_dir = ROOT / "tmp" / "sync-backups" / ts
        backup_sqlite(ROOT / "data" / "plant" / "plant.sqlite3", backup_dir / "plant.sqlite3")
        if (ROOT / "data" / "demo" / "plant.sqlite3").is_file():
            backup_sqlite(ROOT / "data" / "demo" / "plant.sqlite3", backup_dir / "demo.sqlite3")

        # 1. Sync .git if present in checkpoint
        if (src_root / ".git").is_dir():
            git_backup = backup_dir / "git_head.txt"
            git_backup.write_text(old_head + "\n", encoding="utf-8")
            shutil.rmtree(ROOT / ".git")
            shutil.copytree(src_root / ".git", ROOT / ".git")

        # 2. Copy all non-data, non-.git files from checkpoint into workspace
        for r, dirs, files in os.walk(src_root):
            rel_dir = Path(r).relative_to(src_root)
            if rel_dir.parts and rel_dir.parts[0] in (".git", "data"):
                dirs[:] = []
                continue
            dirs[:] = [d for d in dirs if d not in SKIP_DIR_NAMES and not (rel_dir == Path(".") and d in (".git", "data"))]
            for fname in files:
                if fname in SKIP_FILE_NAMES or fname.endswith(SKIP_FILE_SUFFIXES):
                    continue
                src = Path(r) / fname
                dst = ROOT / rel_dir / fname
                dst.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(src, dst)

        # 3. Remove tracked files that were intentionally deleted in the incoming git commit
        new_tracked = set(run_git("ls-files").splitlines())
        removed_files = []
        for rel in sorted(old_tracked - new_tracked):
            p = ROOT / rel
            if p.is_file():
                p.unlink()
                removed_files.append(rel)

        # 4. Replace SQLite DBs & meshes while preserving local originals/renders/reconstructions/settings
        shutil.copy2(incoming_db, ROOT / "data" / "plant" / "plant.sqlite3")
        incoming_demo = src_root / "data" / "demo" / "plant.sqlite3"
        if incoming_demo.is_file():
            (ROOT / "data" / "demo").mkdir(parents=True, exist_ok=True)
            shutil.copy2(incoming_demo, ROOT / "data" / "demo" / "plant.sqlite3")
        incoming_meshes = src_root / "data" / "plant" / "meshes"
        if incoming_meshes.is_dir():
            (ROOT / "data" / "plant" / "meshes").mkdir(parents=True, exist_ok=True)
            for p in incoming_meshes.iterdir():
                if p.is_file():
                    shutil.copy2(p, ROOT / "data" / "plant" / "meshes" / p.name)

    # Pull any new PDFs added on Drive into local originals
    pulled_orig = sync_missing_originals_from_drive(drive_root, ROOT / "data" / "plant" / "plant.sqlite3")
    ver_after = verify_plant(ROOT / "data" / "plant", require_files=False)
    if not ver_after["ok"]:
        raise RuntimeError(f"Post-pull chp.verify failed: {ver_after['errors']}")

    new_head = run_git("rev-parse", "HEAD")
    commits = []
    if old_head != new_head and git_is_ancestor(old_head, new_head):
        commits = [c for c in run_git("log", f"{old_head}..{new_head}", "--oneline").splitlines() if c.strip()]

    result = {
        "pulled_zip": zip_path.name,
        "history_check": hist_msg,
        "backup_dir": str(backup_dir),
        "git_head_before": old_head[:12],
        "git_head_after": new_head[:12],
        "new_commits": commits,
        "removed_files": removed_files,
        "pulled_originals": pulled_orig,
        "verify": ver_after,
        "handoff_note": latest.get("handoff_note") if latest else None,
    }
    print(json.dumps(result, indent=2))
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Sync CHP workspace checkpoints with Google Drive.")
    parser.add_argument("--drive-root", default=str(DEFAULT_DRIVE_ROOT), help="Mounted Google Drive CHP folder")
    sub = parser.add_subparsers(dest="cmd", required=True)

    sub.add_parser("status", help="Compare local workspace against Drive LATEST.json")

    p_push = sub.add_parser("push", help="Build and upload a lightweight ~22 MB checkpoint zip to Drive")
    p_push.add_argument("--note", default="", help="Handoff note recorded in LATEST.json")
    p_push.add_argument("--allow-dirty", action="store_true", help="Allow pushing with uncommitted git edits")
    p_push.add_argument("--lite-verify", action="store_true", help="Run chp.verify without --require-files")
    p_push.add_argument("--force", action="store_true", help="Override cloud-ahead guard")

    p_pull = sub.add_parser("pull", help="Pull and verify the latest Drive checkpoint into local workspace")
    p_pull.add_argument("--zip", default="", help="Specific checkpoint zip name/path instead of LATEST.json")
    p_pull.add_argument("--force", action="store_true", help="Override dirty-tree or history guards")

    args = parser.parse_args()
    if args.cmd == "status":
        return cmd_status(args)
    if args.cmd == "push":
        return cmd_push(args)
    if args.cmd == "pull":
        return cmd_pull(args)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
