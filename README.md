# Maitree CHP Spatial Knowledge Studio (v1238)

A local, single-user operations and visual engineering workspace built from reviewed Maitree STPP (2 × 660 MW) Coal Handling Plant evidence. Explore the interactive 2.5D/3D Plant Atlas, trace all five engineering networks, find exact drawing crops and CMap-decoded technical extracts, record shift observations and breakdowns, and retain actions and outcomes locally.

## Live workspace state (v1238)

Synchronized to **v1238** (`CHP-Knowledge-Builder-Portable-v1238-Final.zip`, 19 November 2026) with all local originals and renders preserved:

- **Model version:** **v1238** (`schema_version = 4`, append-only SHA-256 hash chain `v1` → `v1238`, 0 pending proposals)
- **Source corpus:** **270 source documents**, **5,333 evidence blocks** (including CMap-decoded plain-English technical extracts), **444 reviewed source notes**, with all local originals and page renders verified intact (`python -m chp.verify --data data/plant --require-files`)
- **Knowledge graph:** **5,974 entity records** (**5,801 active canonical entities**), **6,440 aliases**, **1,147 ontology classes**, **51,407 total assertions** (**46,850 active canonical facts**), and **7,092 active network assertions** (`2,122` mechanical · `1,951` utility · `1,820` control · `627` electrical · `572` material)
- **Known open evidence gap:** `DQ-B02-002` — DFDS compressor model-to-numbered-unit mapping and unlocated motor source `180055` remain parked until source evidence is available.
- **Application & UI (v1237–v1238):** Spatial Engineering Studio shell (58 px icon rail, `⌘K`/`Ctrl+K` command palette, dark mode, unified split-screen workbench, 4-level semantic zoom, live multi-network overlay & BFS trace, interactive gate/stream route simulator, 8-archetype 2.5D conveyor profiles with CEMA/pulley/belt banners, on-demand 3D WebGL stacker/reclaimer kinematic models + `?view=split` linked 3D/2.5D studio, conflict heatmap, shift watchlist, compare twin, and SQLite/HTTP/frontend performance optimizations). See [PLANT_EXPLORER.md](PLANT_EXPLORER.md), [ARCHITECTURE.md](ARCHITECTURE.md), and [VISUAL_CHECK_GUIDANCE.md](VISUAL_CHECK_GUIDANCE.md).

## Start

On Windows, run `start.bat` from this folder. If dependencies are missing, run `setup.bat` first. The app opens at http://127.0.0.1:8765. Python command alternative:

```powershell
.\.venv\Scripts\python.exe -m chp.server --data data --port 8765
```

Close an older application instance before restarting. The upgrade adds schema 4 and a new ingestion charter, preserves accepted evidence and identities, and creates a pre-upgrade database snapshot. Older code must use its pre-upgrade database in a separate data root.

## Daily workflow

- **Operations desk:** open issues, recent operating history, and shortcuts to the three main questions.
- **Equipment & evidence:** specifications, aliases, source citations and operating timeline. Document entities are excluded by default; select Include document records to inspect them.
- **Find source evidence:** literal text search across source text, names, revisions, locators and reviewed source-index notes. Open exact evidence or its reviewed drawing region. Search is not a general natural-language answer generator.
- **Connections:** trace a selected material, mechanical, electrical, control or utility network upstream/downstream. Only explicit documented links are followed; conditional links require the exact selected condition. Unverified boundaries and incomplete coverage stay visible.
- **Operating history:** add observations, structured readings, breakdowns, inspections, repairs, actions, outcomes and tentative lessons. Link a follow-up to an earlier event to record closure. Event time and entry time are separate. The original operator note is preserved.
- **Corrections:** qualify fact context, retract aliases, invalidate false identities and stage advanced reviewed batches. Review shows affected facts and context changes before acceptance. History remains accessible.
- **Existing-data review:** generate/download the actual context, connection, unit and empty-identity review queues.

Ordinary operator entries record what was submitted, not independently verified engineering truth. New lessons remain hypotheses until separately reviewed. Equipment specification and identity changes go through proposal review. No controls or report-generation buttons operate the plant.

## Future document ingestion

Read [OPERATIONS_INGESTION_WORKFLOW.md](OPERATIONS_INGESTION_WORKFLOW.md). This is the authoritative workflow for app analysis and external reviewers.

Route each source to reference, register, network, operations or mixed intake. Preserve source evidence everywhere and structure only operationally useful knowledge. Every new assertion has a kind and supported conditions/time/basis; every intake states its purpose, supported questions and gaps. Reference intake may add cited search-index notes without equipment facts. CSV/XLSX records and supported PDF tables are parsed as table candidates for review. Never infer a dimension from an unclear drawing.

Both the app and `chp.reviewed_ingestion.stage` use the same validator and intake assessment. Old pending proposals must be rejected and re-analyzed under the current policy. Existing accepted versions remain intact.

3D reconstruction intake is paused: no active reconstruction endpoints or mandatory CAD dossiers. Historical assets/revisions remain included in backups.

## Storage and backup

`data/plant/plant.sqlite3` stores plant knowledge and operating records; originals and rendered pages are kept beside it. Full backup remains under Version history. Export includes operational events/readings, fact context, correction records, source index notes, the review/audit history and retained historical spatial records. Use a full backup to restore files as well as the database. Do not edit SQLite tables or original files manually.

AI analysis uses the configured API or authenticated CLI backend and sends selected source text/images plus relevant knowledge, reviewed notes and a bounded selection of related operational history. It does not retrain the model. Local source search, manual entries, corrections and network tracing do not call an AI provider.

## Verification

```powershell
python -m unittest discover -s tests -v
node --test tests/test_plant_explorer.cjs tests/test_plant_scene.cjs tests/test_plant_scene_render.cjs tests/test_viewer_math.cjs
node --check dist/app.js
node --check dist/operations-ui.js
node --check dist/plant-model.js
node --check dist/plant-scene-model.js
node --check dist/plant-scene.js
node --check dist/plant-explorer.js
python -m chp.verify --data data/plant --require-files
```
Or run `verify.bat` (Windows) / `verify.sh` (Linux/macOS).

Retired 3D feature tests are preserved under `tests/archived_3d/`; the active tests verify disabled endpoints and retained backup assets.

## Practical limits

This version supports manual local daily use. It has no multi-user accounts, historian/DCS stream, CMMS synchronization, automatic KKS mapping, predicted failure probabilities, or approved isolation-boundary reasoning. Search uses literal matching and reviewed index notes; dense scans may need manual indexing/crops. Network tracing is a documented possible route, not live state or proof of complete coverage. Installed-unit replacement and functional-location history still require explicit source-backed identities/relationships and review. Events/readings are suitable for manual records and modest imports, not high-frequency telemetry.

[ARCHITECTURE.md](ARCHITECTURE.md) describes the current data and validation boundaries.
