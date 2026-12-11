# Maitree CHP Spatial Knowledge Studio — Agent Guidance

## Active documentation & workflows

- **[README.md](README.md)** — Live workspace state (v1238), startup, daily workflow, and verification commands.
- **[ARCHITECTURE.md](ARCHITECTURE.md)** — Schema v4 data model, HTTP/API routes, performance optimizations, and development history.
- **[PLANT_EXPLORER.md](PLANT_EXPLORER.md)** — Visual Plant Explorer & Spatial Engineering Studio UI architecture and feature reference.
- **[OPERATIONS_INGESTION_WORKFLOW.md](OPERATIONS_INGESTION_WORKFLOW.md)** — Authoritative contract for document intake, operational context, network semantics, and corrections.
- **[VISUAL_CHECK_GUIDANCE.md](VISUAL_CHECK_GUIDANCE.md)** — Tier 1 code/integrity checks and Tier 2 browser visual verification (`tools/visual_sweep.cjs`).

## Engineering & data rules

- Always inspect the live SQLite model (`data/plant/plant.sqlite3`) rather than assuming historical counts or IDs.
- Keep all canonical knowledge changes source-reviewed through the existing proposal APIs (`chp/reviewed_ingestion.py`, `chp/patches.py`, `chp/usage_intake.py`); never edit canonical SQLite tables directly or replay old enrichment migrations.
- Keep `data/` and `output/` untracked in Git; preserve unrelated workspace changes.
- After code or model changes, run the verification checks in [VISUAL_CHECK_GUIDANCE.md](VISUAL_CHECK_GUIDANCE.md) (`node --check`, Node test suite, Python `unittest`, `python -m chp.verify --data data/plant --require-files`, and browser visual sweep when UI/model visuals change).

## Cloud ↔ PC Google Drive bridge

This workspace syncs checkpoints with Gemini Cloud Task via `G:\My Drive\CHP knowledge\checkpoints\` (static immutable PDFs live separately in `G:\My Drive\CHP knowledge\data\plant\originals\`):
- Check sync status: `python tools/drive_sync.py status`
- Pull latest cloud checkpoint onto PC (preserves local `originals/`, `renders/`, and `settings.json`; verifies DB hash-chain before applying): `python tools/drive_sync.py pull`
- Push verified PC checkpoint to Drive before stepping away (rotates `LATEST.json` → `LATEST_prev.json` on DB changes and automatically prunes older checkpoints so only active + 1 rollback version remain): `python tools/drive_sync.py push --note "summary of work & next step"`
- Prune stale Drive checkpoints standalone if needed: `python tools/drive_sync.py prune [--dry-run]`
- Retention policy (PC & Cloud): keep only `LATEST.json` (active), `LATEST_prev.json` (1 previous distinct DB rollback), `CLOUD_BRIDGE.md`, and their referenced `code`/`db` archive parts; delete all older `chp_code_*`, `chp_db_*`, and `LATEST_prev_*.json` files routinely on every push.
- Never modify `plant.sqlite3` concurrently in both PC and Cloud; treat `LATEST.json` as the single baton.

## Quiet working mode (transcript hygiene)

Keep the session transcript readable: reasoning summaries first, verbose tool output last.
- Prefer dedicated tools (`read`, `glob`, `grep`, `edit`, `write`) over `shell` for file inspection and edits.
- Reserve `shell` for builds, tests, and commands that require execution. Use quiet flags, combine related checks into one call, and avoid dump-style output (`Write-Host` of full listings, `tar -tf` of whole archives, recursive unfiltered logs).
- When verification needs a large listing, summarize counts and failures in chat and leave full output in the tool result; do not re-echo it.
- Batch independent file reads in parallel where supported.
- Narrate each step briefly in chat (goal, result, next action) so progress is visible without expanding collapsed tool calls.
