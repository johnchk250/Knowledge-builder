# CHP Knowledge Builder & Operations Helper — Architecture & Development History (v1236)

The authoritative local store is a single self-contained SQLite database (`data/plant/plant.sqlite3`, **Schema v4**). Immutable source evidence, reviewed proposals, and an append-only SHA-256 version commit chain (`v1` → `v1236`) are preserved in full. No external graph database, build toolchain, or cloud service is required to browse, query, trace, or verify the plant model.

---

## 1. Storage Schema (Schema v4) & Canonical Projection

| SQLite Table(s) | Row Count (v1236) | Purpose | Current-View Projection Behavior |
| :--- | ---: | :--- | :--- |
| `documents` / `evidence` | 270 / 5,333 | Source metadata, revision/authority status, extracted/CMap-decoded text, and page/table/region locators | Immutable; never rewritten when engineering interpretations are refined |
| `source_notes` | 444 | Reviewed searchable engineering descriptions and CMap-decoded plain-English extracts tied to source regions | Indexed by literal & token search alongside `evidence` blocks |
| `entities` / `aliases` / `ontology` | 5,855 / 6,297 / 1,074 | Canonical identities, tag/KKS aliases, and `instance_of` class memberships | Categorized into `equipment` (5,509), `document` (183), and `unclassified`/reference (163) |
| `assertions` / `retirements` | 44,562 / 4,063 | Reviewed subject–predicate–value/object claims and explicit retirement records | Corrections are **retire + assert**, never `UPDATE`; 40,499 non-retired SQL rows project to **40,083 active canonical assertions** |
| `assertion_contexts` | 44,256 | Versioned context per assertion (`kind`, `network`, `verification`, `condition`, `basis`, `validity`, provenance) | Latest context at requested model version; original scalar value, unit, and evidence links remain untouched |
| `identity_changes` / `merges` | 156 / 18 | Entity invalidation/restoration, alias retraction, and reversible entity merges | Invalidated or merged identities map cleanly to canonical targets while preserving historical version replay |
| `proposals` / `runs` / `run_steps` | 1,237 / 1,243 / 1,252 | Intake assessments, exact prompts, validation findings, review decisions, and atomic patch payloads | Optimistic base-version & charter checks; zero partial commits |
| `versions` | 1,236 | Append-only commit log with `previous_hash` and `hash` (SHA-256 chain from `v1` to `v1236`) | Cryptographically verified by `python -m chp.verify --data data/plant` |
| `operational_events` / `event_measurements` | 0 / 0 | Operator shift logs, fault/maintenance records, and structured field measurements | Ready for live plant shift logging without altering design-basis assertions |
| `context_revisions` / `decisions` / `suggestions` | 5 / 3 / 3 | Versioned ingestion charter and reviewed interpretation guidance | Supplies domain rules and recent decisions during document intake |
| `mesh_assets` / `spatial_*` | 1 / 10 | Retained v0.4 historical mesh reference (`df00de0b...`) for database integrity | Retained for backward compatibility; active 3D yard models (`PlantYard3D`) are generated parametrically in `dist/plant-scene.js` |

`Store.model()` executes inside a single SQLite read snapshot to guarantee an internally consistent canonical projection. Retired primary aliases never act as current labels; active aliases supply canonical display names and KKS/plant tag cross-references.

---

## 2. Verified Model Snapshot at v1236 (2026-10-29)

At **model version 1236**, the accepted Maitree STPP Coal Handling Plant database contains:

- **270 source documents**, **5,333 evidence blocks**, and **444 reviewed source notes** (including CMap-decoded plain-English extracts for custom-encoded PDFs).
- **5,855 canonical entities**:
  - **5,509 equipment, assembly, sub-assembly, and instrument identities**
  - **183 document identities**
  - **163 design-reference / calculation / standard identities**
- **44,562 total assertions** (**40,499 non-retired SQL rows**; **40,083 active canonical assertions** after identity/merge filtering, plus **4,479 retired historical assertions**):
  - **22,429 `specification` assertions** (ratings, capacities, dimensions, speeds, voltages, pressures, materials, setpoints, operating requirements, and explicit `source_discrepancy` / `source_gap` qualifications)
  - **10,321 `classification` assertions** (`instance_of`, `part_of` [5,333], `located_at` [1,202], `depicted_in`, `conveys_from`)
  - **7,025 `connection` assertions** across **5 directed engineering networks**:
    - **Mechanical network (`2,114` edges)**: `mechanically_drives` (715), `supports` (804), `acts_on` (424), shaft/coupling/gearbox/pulley/idler/brake/take-up power transmission
    - **Utility network (`1,908` edges)**: `utility_supply_to` (1,140), `sprays_at`, compressed air, DFDS dry-fog water/air headers, SPDS plain-water headers, Lincoln grease & chain-oil lubrication, hydraulic power packs, and drainage sump routing
    - **Control & protection network (`1,813` edges)**: `control_signal_to` (619), `monitors_equipment` (529), `protects_equipment` (432), `interlocked_with`, PCS/BSS/ZSS/UBS safety switches, PLC/DCS I/O, and start permissives
    - **Electrical network (`627` edges)**: `electrical_supply_to` (499) and feeder allocations from 3.3 kV HT switchboards (`#00BBD`–`#00BBJ`) and 415 V LT switchboards (`CHP MCC-1` to `MCC-4`) to individual motors, actuators, hoists, heaters, and panels
    - **Material flow network (`563` edges)**: `material_flow_to` (536) from Coal Jetty ship unloaders (`SUL-1..3`) and shuttle conveyors through all transfer towers (`UEF-1..13`), screenhouses (`UEE-1`, `UEE-3`), stockyards (`Yards 1–4`), blending silos (`UEE-2`), and travelling trippers (`TT-1..4`) into Unit-1 & Unit-2 boiler mill bunkers (`Bunkers A–F`)
- **0 pending proposals** and **8 retained cross-source design conflicts** (explicitly preserved where approved GAs, vendor datasheets, and prior calculations disagree on non-reconciled design parameters).

---

## 3. How the Model Was Developed: Chronological Evolution (`v1` → `v1236`)

The knowledge base was built through **1,236 atomic, source-backed version commits** organized into the following engineering phases:

1. **Foundation & Schema v1–v3 Ingestion (`v1–v302`, Sep 2026)**:
   - Ingested initial drawing registers, conveyor GAs, screen/crusher GAs, and dust-suppression P&IDs.
   - Established immutable `documents` and `evidence` tables with page/bbox locators.
2. **Schema v4 Upgrade & Deterministic Legacy Qualification (`v303–v309`, Sep 13, 2026)**:
   - Upgraded SQLite store to **Schema v4** (`assertion_contexts`, `identity_changes`, `operational_events`, `source_notes`, `context_revisions` rev 5 operations charter).
   - Qualified all 1,599 legacy assertions into explicit `classification`, `specification`, and `connection` contexts without mutating any original values or evidence links.
3. **Master Control Philosophy & Coal Flow Freeze (`v310–v466`, Sep 18, 2026)**:
   - Completed 5-partition reviewed ingestion and challenger adjudication of `Control Write up for Coal Handling System.pdf` (Rev 04, including Coal Flow Diagram `175001 Rev 8` on p. 55 and Layout `Rev 0` on p. 56), establishing the 9 canonical process stages and 5 end-to-end operating paths.
4. **Pass A — Whole-Plant Evidence Release & Gate G1–G8 Certification (`v467–v718`, Sep–Oct 15, 2026)**:
   - Reconciled DFDS/SPDS/SW/PW water & air house identities (`B01`), Atlas Copco compressor applicability (`B02`), Ship Unloader `SUL-1..3` jetty identities (`B07`), elevator `SNC-1/2` assemblies (`B37`), and BIFPCL HT/LT Single Line Diagrams (`B43–B46`).
5. **Pass B (Passes 06–11) — Plantwide Depth & Subsystem Hierarchy Standardization (`v719–v882`, Oct 16–17, 2026)**:
   - Reconciled conveyor drive/brake/coupling/belt selection calculations (`M052`) against per-conveyor GAs.
   - Standardized the **4-subsystem building hierarchy** (`Chutes, Gates and Process Equipment`, `Local DFDS System`, `Maintenance access and lifting`, `Drainage sump and water services`) across `UEE-1..3` and `UEF-1..13`, and the **5-subsystem machine hierarchy** across `SUL-1..3`, `EAD-1..4`, and `EAF-1..4`.
6. **Pass 12 — Deep Physical Part Decomposition & Internal Wiring (`v883–v932`, Oct 18, 2026)**:
   - Decomposed all belt conveyors (`EAC-1A..13`, `EBA-6A..19B`), belt feeders (`KF-1..4`), stackers (`EAD-1..4`), portal reclaimers (`EAF-1..4`), ship unloaders (`SUL-1..3`), sampling towers (`EAU-1/2`), trippers (`FTR-1..4`, `TT-1..4`), gates (`FG-1..22`, `KB-FD-1..8`, `KB-RG-1..4`, `KB-RPG-1..4`), screens (`EBD-1..6`), crushers (`EBC-1/2`), bunkers (`Unit-1/2 Bunkers A–F`), and DE systems into granular physical parts with full internal mechanical, material, utility, electrical, and control edges.
7. **Passes 13–14 — Plantwide Instrument & Conflict Reconciliation (`v933–v991`, Oct 18–19, 2026)**:
   - Verified and corrected exact conveyor assignments for metal detectors (`QB-1/2` on `EAC-2A/B`; `QB-3/4` on `EBA-18A/B`), belt weighers (`EAT-1/2` on `EAC-2A/B`; `EAT-3/4` on `EBA-18A/B`; yard/boom weighers on `EBA-8/10/12/14` and `EAD-1..4`), inline magnetic separators (`AT-1/2` on `EAC-1A/B` at `UEF-1`; `AT-3/4` on `EBA-15A/B` at `UEF-12`), and PGNAA online coal analyzers (`CV-1/2` on `EBA-6A/B`; `CV-3/4` on `EBA-16A/B`; `CV-5/6` on `EBA-17A/B`).
8. **Passes 15–16 — Multi-Discipline Utility, DFDS/SPDS, Lube & Visual Inspection Fixes (`v992–v1007`, Oct 19–20, 2026)**:
   - Wired complete hydraulic, pneumatic, water-mist, and grease/oil lubrication topologies across all yard machines, transfer towers, and pump houses.
9. **Passes 17–19 — Sub-Component Materialization & Yard 1–4 Parity (`v1008–v1114`, Oct 23–24, 2026)**:
   - Materialized vendor-level sub-parts (scoop coupling oil sumps, strainers, pumps, radiators, fusible plugs; gearbox holdbacks and cooling fans; thruster brake springs, shoes, and limit switches; 4-idler weighbridge load cells and speed sensors) across all 270 PDFs and ensured symmetric Yard 1–4 coverage.
10. **Electrical SLD Compartment & Voltage Reconciliation (`v1115–v1148`, Oct 25, 2026)**:
    - Ingested complete compartment schedules for `CHP MCC-1` (`500225`), `CHP MCC-2` (`500226`), `CHP MCC-3` (`500227`), and `CHP MCC-4` (`500228`), routing every 3.3 kV HT VCB (`#00BBD`–`#00BBJ`) and 415 V LT feeder to its exact motor, actuator, hoist, sump pump, tripper, weigher, analyzer, and local PDB.
11. **Visual CAD Verification, CMap Decoding & Plantwide Hierarchy Normalization (`v1149–v1236`, Oct 28, 2026)**:
    - Verified wheel loads, rail spans (`8,400 mm` stacker, `55,800 mm` reclaimer, `20,000 mm` ship unloader), pulley diameters, and Hardox skirtboard schedules against high-resolution CAD crops (`v1149–v1229`).
    - Decoded custom-CMap PDFs into plain-English searchable source notes (`v1230–v1235`).
    - Normalized plantwide equipment, assembly, and drawing-archetype reference hierarchies (`v1236`).

---

## 4. Quantities, Applicability & Source-Discrepancy Discipline

- **Dimensional Quantity Normalization**: `operating_model.quantity` normalizes compatible dimensional units (`mm`/`m`, `kg`/`t`, `W`/`kW`, `Pa`/`bar`) with tight floating-point tolerance while preserving the exact source value and unit string.
- **No Silent Reconciliation of Source Conflicts**: Where two approved project documents disagree (for example, `EAC-1A/B` motor rating `315 kW` on the Conveyor/Gearbox GA vs `350 kW` on the Brake GA, or `KF-3/4` `8.0 m` GA pulley centers + screw take-up vs `17.0 m` prior power calculation + VGTU, or `SUL-1..3 Shuttle Conveyor` `1600 mm` vs `1800 mm` belt width across revisions), **both claims are preserved with their exact citations** alongside an explicit `source_discrepancy` or `source_gap` assertion.
- **Direct Equipment Claims vs. Design References**: Numbered plant equipment (`EAC-1A`, `EAD-1`, `EBC-1`) and generic document/calculation reference entities (`instance_of: equipment_design_reference`) are strictly separated (`p.refs`) so reference calculations never pollute active equipment counts or diagrams.

---

## 5. Full-Stack Performance Architecture

To render 5,855 entities and 44,562 assertions instantaneously in a local browser without a build step or external server, both the Python backend (`chp/`) and vanilla JS frontend (`dist/`) implement targeted algorithmic optimizations:

1. **SQLite & Python Backend (`chp/store.py`, `chp/service.py`, `chp/operating_model.py`, `chp/usage_intake.py`)**:
   - Composite SQLite indexes + `ANALYZE` + `PRAGMA optimize` and fast `dict(zip)` row materialization.
   - `Service.state()` mtime/version memory cache (`<0.5 ms` warm response) + SQL-level historical proposal trimming + HTTP gzip compression (`57 MB` raw JSON → `~5 MB` over wire).
   - `operating_model.migration_report()` `O(E + A)` set indexing (`41.7 s` → `113 ms`, **369× speedup**).
   - `operating_model.trace()` `collections.deque` BFS + `O(1)` visited set (`347 ms` → `27 ms`, **13× speedup**).
   - `usage_intake.search_sources()` pre-decoded CMap corpus cache + selectivity-ordered token matching (`2.86 s` → `25 ms` warm / `<1 ms` cached).
2. **Frontend Projection & Scene Engine (`dist/plant-model.js`, `dist/plant-scene-model.js`, `dist/plant-scene.js`)**:
   - `PlantExplorerModel.build()` pre-filtered placement edges + shared `Intl.Collator` natural sorting (`2.30 s` → `806 ms`).
   - `PlantExplorerModel.searchEntities()` pre-indexed entity haystacks + compiled regex token matchers (`785 ms` → `25.6 ms` cold / `0.09 ms` cached).
   - `PlantSceneModel` `WeakMap` memoization for `kind()`, `closestParents()`, `scene()`, and `O(N)` `roots()` (`1,049 ms` → `301 ms` cold / `0.2 ms` cached).
   - `PlantYard3D` (`dist/plant-scene.js` / `dist/plant-yard-3d.js`) lazy WebGL context creation (zero GPU/memory overhead until `?view=3d` is clicked; immediate disposal on exit) + `rayAABB` bounding-box frustum culling for 60 FPS interactive raycasting.

---

## 6. Integrity Verification & Operational Scope

Run `./verify.sh` (or `verify.bat` on Windows) to execute `python -m chp.verify --data data/plant`:

- Verifies SQLite `PRAGMA integrity_check` and `PRAGMA foreign_key_check`.
- Verifies the entire 1,236-commit SHA-256 cryptographic hash chain (`versions.previous_hash` → `versions.hash`).
- Verifies evidence block SHA-256 digests and reports `lite_package: true` (`missing_originals: 270`, `missing_renders: 3517`, `errors: []`).
- Verify package file integrity at any time with `sha256sum -c FILES.sha256`.
