# Visual Plant Explorer — User & Architecture Guide (v1236)

The application opens on `#overview` as a full-plant interactive engineering schematic and workbench. Every conveyor, transfer tower, screenhouse, silo house, crusher house, sampling system, ship unloader, stacker, portal reclaimer, bunker bay, dust-extraction/suppression system, and 3.3 kV / 415 V MCC switchboard across the Maitree STPP Coal Handling Plant is modeled with bespoke, source-backed visual scenes.

The classic tabular Operations Desk remains accessible at `#desk`, and any equipment's complete tabular record workspace can be opened via **📋 Full Dossier** (`?equipment=<id>&view=records`).

---

## 1. Core Interactive Capabilities

### A. Unified Split-Screen Engineering Workbench
- Clicking any equipment node, sub-assembly card, or compact pod chip opens the **Split-Screen Engineering Workbench** alongside the live schematic without losing visual context.
- **Resizable Layout Presets**: Switch between **Canvas Focus**, **50 / 50 Split**, and **Dossier Focus**, or drag the vertical splitter bar to any custom width.
- **4 Synchronized Engineering Tabs**:
  1. **Overview & Specs**: Key nameplate ratings, dimensional specifications, assembly hierarchy tree (`part_of`), spatial placement (`located_at`), and retained source discrepancies/gaps.
  2. **Source Evidence**: Every assertion's exact document citation, page/table/region locator, CMap-decoded plain-English extract, and an inline **Source Drawing & Crop Viewer** when page renders are present.
  3. **Connections & Trace**: Interactive 1-hop to 6-hop upstream/downstream BFS network trace across `material`, `mechanical`, `electrical`, `utility`, and `control` networks.
  4. **Control & Interlocks**: Documented start permissives, sequence logic, trip conditions, protection relays, and MCC feeder schedules.
- **Double-Click (or `Open ↗`)**: Descends directly into the clicked equipment or sub-assembly's own dedicated schematic scene.

### B. 4-Level Semantic Zoom (`L1` – `L4`)
Use the bottom-right HUD (`Auto`, `L1 Corridor`, `L2 Stream`, `L3 Ratings`, `L4 Detail`) or mouse-wheel zoom to control information density on every node card and compact pod chip:
- **`L1 Corridor`**: High-level tag and equipment class silhouette for macro orientation.
- **`L2 Stream`**: Standard schematic view with equipment tag, clean engineering title, and role subtitle.
- **`L3 Ratings`**: Appends primary nameplate KPI pills (e.g., `3740 t/h · 2000 mm`, `1700 T/hr · 2.7 m/s`, `680 kW`, `i=23.2`, `10000 kg`) directly onto every card and pod chip.
- **`L4 Detail`**: Appends protection/interlock trip badges (`🛡 N trips`), voltage/feeder badges (`⚡ 3.3 kV` / `415 V`), sub-part counts (`🧩 N pts`), and direct clickable source page citations (`p.X ↗`).

### C. Multi-Network X-Ray Overlay & Live Multi-Hop Graph Trace
- **Single & Multi-Layer Discipline Filters**: Filter or simultaneously overlay (`⊕ Multi-Layer`) **Coal flow** (`material`), **Drive & mech** (`mechanical`), **Water, air & lube** (`utility`), **Power** (`electrical`), and **Control & trips** (`control`).
- **Canvas Multi-Hop Trace (`?trace=<id>`)**: Highlights the origin node, all upstream suppliers (amber), and all downstream receivers (teal) up to `N` hops directly on the schematic with hop-distance badges (`-2`, `-1`, `ORIGIN`, `+1`, `+2`).

### D. Interactive Gate & Stream A/B Route Simulator (`?sim=1`)
- Toggle **⚡ Route Simulator** in the toolbar to interactively switch Stream Selection (`Stream A`, `Stream B`, `Dual A+B`) and flip individual diverter/bypass gates (`FG-1..22`, `KB-FD-1..8`, `KB-RPG-1..4`, `FTR-1..4`, `TT-1..4`) on the ribbon or canvas.
- Automatically computes the active energized path, highlights blocked vs. active branches, and calculates the **governing system throughput (TPH) and bottleneck machine** (e.g., `3,400 TPH` single-stream jetty unloading vs. `1,250 TPH` reclaimer/crusher rating).

---

## 2. Plantwide Conveyor Arrangement: Option 2 (2.5D Physical Archetypes) + Option 3 (Compact Station Pods)

Rather than rendering all conveyors as a generic inclined line or a crowded flat grid, every conveyor, belt feeder, reversible shuttle, and stacker boom conveyor renders in a spacious 3-column **1830 px × 820+ px** engineering layout (`conveyorScene` in `dist/plant-scene.js`) combining:

1. **Option 2 — 8 Bespoke 2.5D Physical Elevation & Profile Archetypes** (`detectConveyorArchetype`):
   - **Archetype 1 — Marine Jetty Receiving Conveyors (`EAC-1A`, `EAC-1B` — `jetty`)**: 380 m flat marine jetty deck run at `EL +0.0 m` fed by 3 rail-travelling ship unloader shuttle hoppers (**`SUL-1 Shuttle (Coal)`**, **`SUL-2 Shuttle (Coal)`**, **`SUL-3 Shuttle (Coal/LS)`**), transitioning via an `R=350 m` concave curve up a `+4.0 m` ramp into `UEF-1`, with over-belt ILMS (`AT-1`/`AT-2`) and a **10.0 m Horizontal Gravity Take-Up (`HGTU`) trolley** & `17,400 kg` counterweight.
   - **Archetype 2 — Multi-TP Fixed-Tripper & Self-Reloading Conveyors (`EAC-4A/B`, `EAC-5A/B` — `fixed-tripper`)**:
     - **`EAC-4A/4B` (`UEF-3 → UEF-4 → UEF-5`, 170.7 / 173.7 m C/C)**: Span 1 climbs **`+11.30 m`** from `UEF-3` tail boot (fed by `FG-1`, `FG-2`, and `EAU-1 reject chute`) into the elevated fixed tripper `FTR-1`/`FTR-2` at `UEF-4`, where flow divider `KB-FD-3`/`KB-FD-4` either diverts coal to `EAC-11` (Yard-3) or **self-reloads back onto the continuing `EAC-4A/B` belt** climbing Span 2 (**`+12.27 m`**, total lift **`+23.57 m`**) to `UEF-5` (`KB-FD-5/6`), tensioned by a **5.0 m Vertical Gravity Take-Up (`VGTU`) at `UEF-5`**.
     - **`EAC-5A/5B` (`UEF-5 → UEF-6 → UEF-7`, 183.9 m C/C)**: Span 1 climbs **`+11.30 m`** from `UEF-5` (`FG-3`, `FG-4`) to fixed tripper `FTR-3`/`FTR-4` at `UEF-6` (`KB-FD-7/8` diverting to `EAC-7` Yard-1 or self-reloading `EAC-5A/B`), and Span 2 climbs **`+2.00 m`** (total lift **`+13.30 m`**) to `UEF-7` (`FG-5/6`), tensioned by a **5.3 m VGTU at `UEF-6`**.
   - **Archetype 3 — 901.5 m Flat Stockyard Stacking Conveyors (`EAC-7`, `EAC-9`, `EAC-11`, `EAC-13` — `yard-stack`)**: 901.5 m flat yard berm run at `EL +1.18 m` (`UEF-6/5/4/3` to Drive Houses `UAX-1..4`), traversed by the rail-mounted stacker tripper car (`EAD-1..4`, lifting the belt `+11.94 m` to `EL +13.12 m` in an S-wrap to feed the luffing boom conveyor), with a **3.3 m Horizontal Gravity Take-Up (`HGTU`) trolley** and `17,000 kg` counterweight at the head end.
   - **Archetype 4 — 903.3 m Flat Stockyard Reclaim Conveyors (`EBA-8`, `EBA-10`, `EBA-12`, `EBA-14` — `yard-reclaim`)**: ~840 m flat yard run at `EL +0.0 m` from Tail Houses `UAX-5..8` fed anywhere along the stockpile by the travelling 55.8 m Portal Scraper Reclaimer (`EAF-1..4` and its 8.0 m travelling impact table), followed by a `+8.3 m` head incline into `UEF-11/10/9/8` (`FG-10/9/8/7`), load-cell belt weigher, and a **23.0 m long-stroke HGTU trolley** (`21,000 kg` counterweight).
   - **Archetype 5 — 4-Transfer-Tower Reclaim Collector (`EBA-15A`, `EBA-15B` — `reclaim-collector`)**: 343.7 m collector gallery spanning `UEF-8 → UEF-9 → UEF-10 → UEF-11 → UEF-12` (`+9.3 m` lift) with **4 sequential loading boots** (`FG-7` from `EBA-14`, `FG-8` from `EBA-12`, `FG-9` from `EBA-10`, `FG-10` from `EBA-8`), over-belt ILMS (`AT-3`/`AT-4`), and a **9.2 m HGTU trolley** (`11,000 kg` counterweight).
   - **Archetype 6 — Elevated Boiler Bunker Gallery (`EBA-19A`, `EBA-19B` — `bunker-tripper`)**: 236.2 m conveyor rising `+5.2 m` from `UEF-13` (`FG-17`, `FG-18`, and `EAU-2 reject chute`) onto the `EL +49.30 m` horizontal boiler bunker deck spanning Unit-1 & Unit-2 raw coal bunkers (`Bunker-A` to `F`), traversed by **dual motorized S-wrap travelling trippers** (`TT-1` & `TT-2` on `19A`; `TT-3` & `TT-4` on `19B`) discharging through `FG-19..22` and a magnetic top-slot sealing belt into `Unit-1 Bunkers A–F` and `Unit-2 Bunkers A–F`, with a **6.5 m VGTU**.
   - **Archetype 7 — Horizontal Belt Feeders, Reversible Shuttles & Luffing Stacker Booms (`belt-feeder`, `reversible-shuttle`, `stacker-boom`)**:
     - **`KF-1`, `KF-2` (`UEE-3` Crusher House, 17.0 m C/C, `20°` trough)**: Horizontal 3-inlet collector belt feeders receiving from (1) Bypass Gate `FG-15A/B`, (2) Secondary Screen `EBD-5/6` (`-20 mm`), and (3) Ring Granulator `EBC-1/2` (`-20 mm`) over a 14.5 m continuous Hardox skirtboard.
     - **`KF-3`, `KF-4` (`UEE-2` Silo House, 8.0 m GA C/C, `20°` trough)**: Horizontal silo extraction belt feeders beneath Rotary Plow Extractors `EBE-CES-1/2` with 6.4 m Hardox skirtboard and 200 mm tail screw take-up.
     - **`SUL-1..3 Shuttle Conveyor` (8.5 m C/C) & `EAU-1/2 Reversible Belt Feeder` (8.8 m C/C)**: Bi-directional reversible belts on a 4.0 m traversing carriage (`EAC-1B` waterside ⇄ `EAC-1A` landside, plus `LS-EAC-1` on `SUL-3`) or sampling housing (`Hammer Crusher` forward ⇄ `Bias Sample Bin` reverse).
     - **`EAD-1..4 Boom conveyor` (41.755 m C/C, `2,000 mm`, `3,740 TPH`)**: Cantilevered luffing (`-8°` to `+14°`) and slewing stacker boom conveyor with tail slew-pivot chute, 4-idler boom belt weigher, and dual `2 × 132 kW` bevel-helical drive units.
   - **Archetype 8 — High-Lift Inclined Gallery Bridges with Mid-Span VGTU (`EAC-2A/B`, `EAC-3A/B`, `EBA-6A/B`, `EBA-16A/B`, `EBA-17A/B`, `EBA-18A/B` — `inclined-vgtu`)**: Full 2.5D isometric trussed gallery bridge rising from the tail skirt boot (`EL +0.00 m`) to the elevated head station (`+18.8 m` to `+68.3 m`), with over-belt inline instrumentation portals (`EAT-1..4`, `QB-1..4`, `CV-1..6`) and mid-span Vertical Gravity Take-Up (`VGTU`) reeving towers (`3.7 m` to `15.2 m` travel).

2. **Option 3 — Compact Interactive Station Pods (`C-IDL`, `R-IDL`, `DEFL`, `SAFE`)**:
   - Instead of scattering 15–20 repetitive idler, roller, and switch boxes across the canvas, every conveyor groups them into 4 compact, colour-coded 2.5D pods:
     - **`SAFE · WALKWAY SAFETY SWITCHES`**: Pull-Cord (`PCS`), Belt-Sway (`BSS`), Zero-Speed (`ZSS`), and Under-Belt (`UBS`) switches.
     - **`C-IDL · CARRYING & IMPACT IDLERS`**: Impact idlers, transition idlers, `35°` (or `20°` on `KF-1..4`) carrying idlers, self-aligning carrying idlers, weighing idlers, and non-magnetic idlers.
     - **`R-IDL · RETURN STRAND IDLERS`**: Self-cleaning spiral/disc return idlers, return trough sets, self-aligning return idlers, and flat return rollers.
     - **`DEFL · SNUB & BEND PULLEYS`**: High-tension snub pulleys, take-up bend pulleys, and deflector/hold-down rollers.
   - Every sub-chip inside a pod is **independently clickable, hoverable, X-ray filterable, and traceable**, and displays its spacing/count KPI at `L3`/`L4`.
   - Click **`⊞ Expand Idlers`** in the toolbar (or **`⊞ Cards (N)`** on any pod header) to expand all pod items into full individual equipment cards in an Expanded Anatomy Deck below the conveyor (`?pods=expand`), or click **`◈ Compact Idler Pods`** to collapse them back.
   - Click **`⊞ Component Matrix`** (`?spread=1`) to view the legacy flat subsystem matrix at any time.

---

## 3. Specialized Multi-Floor Building, Machine & Utility Schematics

In addition to the 8 conveyor archetypes, `dist/plant-scene.js` provides dedicated architectural & mechanical schematics for every other plant equipment family:

- **On-Demand 1:1 True-Scale 3D WebGL Kinematic Models (`?view=3d`)**: Available on all Coal Stackers (`EAD-1..4`) and Full-Portal Scraper Reclaimers (`EAF-1..4`), featuring live kinematic sliders (`Boom Luff -8°..+14°`, `Superstructure Slew 0..100°`, `Main/Aux Scraper Boom Angle`, `Long Travel`, `Exploded Assembly`), clickable 3D sub-assemblies, and zero background WebGL overhead when closed.
- **2D Anatomical Stacker & Portal Reclaimer Profiles (`yardMachineScene`)**: Multi-tier subsystem zones + side-elevation kinematic profiles + shaft-line drive powertrains.
- **Marine Jetty & Grab Ship Unloaders (`SUL-1..3`, `ship`)**: Waterside 31 m hinged luffing boom, 44 t 4-rope grab bucket, machinery house winches (`2 × 630 kW`), 85 m³ receiving hopper, `2400W × 4600L` vibro-feeder, and traversing shuttle conveyor over `EAC-1B`/`EAC-1A`/`LS-EAC-1`.
- **Multi-Floor Process Buildings (`2.5D Elevation Stack` & `2D Flat`)**:
  - **Primary Screening House (`UEE-1`)**: 4-stream elevation stack (`EL +23.5 m` head drives → `EL +17.0 m` `KB-RG-1..4` & `KB-RPG-1..4` gates → `EL +11.2 m` `EBD-1..4` grizzly screens → `EL +6.5 m` oversize reject bins → `EL +0.0 m` DFDS, hoists & sumps).
  - **Coal Blending Silo House (`UEE-2`) & Rotary Extractors (`EBE-CES-1/2`)**: 5-floor elevation stack (`+36.60 m` conveyor deck → `+30.00 m` silo roof & DE → `+18.00 m` conical hoppers → `+13.50 m` rotary plow extractors → `+12.00 m` `KF-3/4` belt feeders) plus cutaway vessel/extractor schematics.
  - **Secondary Screening & Crushing House (`UEE-3`), Ring Granulators (`EBC-1/2`) & Screens (`EBD-1..6`)**: 4-floor elevation stack (`+34.20 m` inlet → `+24.00 m` `EBD-5/6` screens & bypass → `+18.00 m` `EBC-1/2` ring granulators → `+10.90 m` `KF-1/2` 3-hopper belt feeders) plus longitudinal rotor/hammer cutaway (`CS.1.1-12483`).
  - **Transfer Towers (`UEF-1..13`), Sampling Systems (`EAU-1`, `EAU-2`) & Boiler Bunker Bays (`Unit-1/2`)**: Multi-column transfer chute/gate routing matrices, 2.5D gravity sampling cascades, and 6-bunker (`6 × 926.25 m³`) gallery elevations.
  - **3.3 kV HT & 415 V LT Switchboards (`CHP MCC-1..4`)**: Single-line busbar architecture (`#00BBD`–`#00BBJ` 3.3 kV VCB lineups, 2,000 kVA transformers, 415 V LT bus sections, and categorized feeder compartments).
  - **DFDS, SPDS, Dust Extraction (`DE-1/2`, `Bunker DE`) & Centralized Lubrication**: P&ID flow schematics from compressor/pump/tank skids through manifolds and control valves to spray headers, bagfilters, and progressive grease dividers.
---

## 4. Deep Sub-Assembly Schematics & Operator UX Streamlining

When drilling down to last-child assemblies (such as `Scoop coupling PST-500/530/570/1150`, `DFDS System-1/2`, `Local DFDS Systems`, `Coal Yard 1..4 SPDS`, `Pump stations`, and `Thruster brakes`), the explorer automatically promotes physical process circuits over flat instrument grids:

1. **Flow-Ordered Sub-Assembly Circuits & Pinned Instrument Status Badges**:
   - **Scoop Coupling Oil & Torque Circuit (`scoopCouplingScene`)**: Places the physical oil circulation loop across Stage 1 left-to-right (**`Oil Sump → Suction Strainer → Isolation Valve → Oil Circulation Pump → Air-Blast Oil Cooler / Radiator → Return Y-Filter`**) and the mechanical torque path across Stage 2 (**`Main Drive Motor → Thruster Brake → Scoop Tube Actuator → Bevel-Helical Gearbox ← Control Panel`**).
   - **Instruments as Status Badges (`renderPinnedBadges`)**: Instead of burying the process circuit under a grid of identical gauge icons, `monitors_equipment` and `protects_equipment` instruments (`TS1`, `TS2`, `PS`, `DPS`, `FSO`, `Fusible Plug`, `SFG`, `PGO`, `TGO`, `PS-01`, `DPS-01`, `Release limit switch`) are pinned directly onto the equipment card they monitor as interactive, color-coded badges (`🌡 TEMP`, `◎ PRESS`, `⇄ ΔP`, `≋ FLOW`, `🔥 FUSE`, `⟳ SPEED`, `approx LEVEL`).
   - Toggle **`⊞ Instrument Tiles`** (`?badges=0`) in the toolbar at any time to expand all instruments into standalone equipment cards using **7 distinct SVG sensor symbols** (`#ps-temp-sensor`, `#ps-press-sensor`, `#ps-dp-sensor`, `#ps-flow-sensor`, `#ps-fusible-plug`, `#ps-speed-sensor`, `#ps-level-sensor`).

2. **Anatomy Templates with Source-Honest Ghost Slots**:
   - Canonical sub-assembly templates (`Scoop coupling`, `Conveyor`, `Thruster brake`) map installed children into fixed anatomical slots.
   - Where a canonical slot has no individual entity row in `plant.sqlite3` (for example, unmodeled sub-parts on `EBA-17A / EBA-17B Scoop coupling PST-500` or conveyors without a separate take-up child assembly), the schematic renders a dashed **Ghost Slot** strictly labeled **`No source-backed record`** (never `"missing part"`), making data coverage transparent without mutating assertions.

3. **Repeated Sibling Unit Folding (`×N Lanes` / `×N Sectors` Stepper Pods)**:
   - Sibling groups with 4 or more identical parallel members—such as `UEE-1 / UEF-3..7 / UEF-12..13 Local DFDS` (`×8 FAS → ×8 PRU → ×8 Spray-Header` lanes), `Coal Yard 1..4 SPDS` (`×14 SECTORS` valve stations feeding `AP-1..28` sprinkler risers), `DFDS System-1/2` (`×8 PS` field header pressure switches), and conveyor service dock `PRU` / `spray-header` arrays—fold into a single compact **`×N` Stepper Pod** with clickable sub-chips for every individual member (`1-Click Inspect · 2-Click Open`).
   - Click **`⊞ Fan Out ×N`** (`?pods=expand`) in the toolbar to fan out all folded pods into individual cards.

4. **"You Are Here" Anatomical Mini-Locator Thumbnail**:
   - Sub-assembly headers display a clickable anatomical mini-locator SVG (`Conveyor Profile`, `Tower Decks`, `Fluid Loop`, or `Yard Machine`) highlighting the active physical zone (`HEAD DRIVE`, `TAIL STATION`, `TAKE-UP TOWER`, `CARRYING BRIDGE`, `SPRAY / YARD ZONE`) and linking one click back to the parent machine.

5. **Short Display Names & Ancestor Tag Chip**:
   - Projections strip redundant ancestor path prefixes (e.g., rendering **`Scoop coupling PST-570`** instead of `"EBA-18A Drive assembly Scoop coupling PST-570"`), displaying the parent lineage as a clickable ancestor chip (**`EBA-18A › Drive assembly`**) and the equipment tag as a muted badge (**`PST-570`**) while keeping all SQLite labels untouched.

6. **Operator Question Lenses, Reference Library Drawer & Focus/Context Dimming**:
   - **Operator Question Lenses**: 1-click chips above the canvas answer **`⚙ What drives this?`**, **`🛡 What protects it?`**, **`⇄ What feeds it?`**, and **`💧 What cools / sprays it?`** alongside collapsible Engineering Layers.
   - **Installed vs. Reference Library Separation**: `equipment_design_reference` dossiers and `drawing` entities are separated into a dedicated **`📐 Reference Library (N)`** drawer so catalogue items never clutter installed equipment schematics.
   - **Focus & Context Dimming + `⌘K` Fly-To Search + Full Dossier Preserve**: Selecting any component dims unrelated nodes while keeping connected peers sharp; `⌘K` search displays full breadcrumb paths (`EBA-18A › Drive › Scoop coupling › Oil filter`); and **`📋 Full Dossier`** opens `#desk` pre-filtered to the exact selected sub-assembly (`state.deskSelectedEntity`).
---

---

## 5. Zero-Friction Single-Bar Header & Scroll-First Viewport Ergonomics

To eliminate multi-row toolbar clutter and scroll-vs-zoom traps, the explorer uses a minimalist, single-bar viewport architecture:

1. **Single 48 px Header Bar (`#overview`)**:
   - Locks `.ps-root` to `calc(100vh - 54px)` on desktop so the header never scrolls out of view.
   - Replaces multi-row toolbars with **one clean 48 px bar**:
     - **Left**: Breadcrumb trail + bold equipment title + `ⓘ` info popover.
     - **Center**: Concise 1-word Discipline Pills (`All`, `Coal`, `Drive`, `Utility`, `Power`, `Control`) and, on multi-floor buildings (`UEE-1`, `UEE-2`, `UEE-3`, `UEF-1..13`), a compact `<select>` floor dropdown (`All Levels (N floors) ▾`).
     - **Right**: **`⚙ View ▾` popover menu** (housing layout switches such as `2.5D vs 2D/Matrix`, `Compact Pods vs Expanded`, `Instrument Badges vs Tiles`, `Crusher Stream & Bypass`, `Route Simulator`, and `Reference Library`), **`📐 Schematic | 📋 Dossier`** switcher, `⌘K` search, and **`🛠 Inspect`** workbench toggle.

2. **Fit-to-Width Readable Opening Scale + Scroll-First Mouse Wheel**:
   - Tall multi-floor schematics (such as `UEE-3`, `UEE-2`, `UEE-1`, and `Distribution`) automatically open at **100% Fit-to-Width readable scale** at the top of the diagram rather than shrinking to fit all floors into a tiny strip.
   - **Mouse Wheel = Smooth Vertical/2D Scroll (`Wheel: Scroll ⇅`) by default**: Rolling the mouse wheel smoothly scrolls up and down through the schematic at any zoom level, while **`Ctrl + Wheel`** (or trackpad pinch), the bottom-right **Zoom Slider (`− [━━●━━] 100% +`)**, **`Fit Width` / `Fit All`**, or toggling `Wheel: Zoom 🔍` handles magnification.
   - **Interactive Canvas Scrollbars & Universal Drag-Anywhere Pan**: Draggable vertical and horizontal scrollbar thumbs appear on the canvas edges whenever the schematic extends beyond the viewport, and clicking-and-dragging anywhere on the canvas (> 5 px) pans smoothly without triggering an accidental click.

3. **Slim Single-Row Sticky Bar in `📋 Dossier` (`?view=records`)**:
   - Keeps a single 44 px sticky bar (`Breadcrumb + Title | 7 Dossier Tabs | 📐 Schematic | 📋 Dossier | ↑ Top`) pinned at the top of the viewport while scrolling through long equipment specifications.


### Coherent Terminal Equipment & 3-Bay Building Infrastructure Architecture
- **On-Deck Conveyor Terminal Trays (`renderConveyorTerminalTray`)**: Located conveyor terminal and inline sub-assemblies (`Drive assembly`, `head drive pulley`, `tail pulley`, `vertical gravity take-up assembly`, `silo/selector/discharge/receiving chutes`, `belt weighers`, `AT-1..4` inline electromagnets, and `QB-1..2` metal detectors) are attached directly to their parent incoming or receiving conveyors on the building's elevation decks (`UEF-1..13`, `UEE-1`, `UEE-2`, `UEE-3`) using full ancestor breadcrumb resolution (`M.breadcrumbs(p, id)`).
- **Pinned Building DFDS Header Pressure Switches**: Incoming DFDS header pressure switches (`DFDSS-1 PS-02..08`, `DFDSS-2 PS-02A/B..09`) are pinned as live status badges directly beneath each building's `Local DFDS System` card in the `HOUSE SERVICES` column.
- **3-Bay Building Infrastructure & Plant Utility Connections Deck (`renderBuildingUtilitiesDeck`)**: Replaces ungrouped bottom equipment dumps with three structured engineering bays at the base of each building:
  1. `⚡ 1 · POWER, MCC & LOCAL PDB` (`CHP MCC-1..4 HT/LT Switchboards`, `415 V Local PDB & Warning Hooter`, `Maintenance Hoists`)
  2. `🎛 2 · DCS TELEMETRY & ALARMS` (`CHP Main Control Room DCS`, `Local Control Panels`)
  3. `💧 3 · DFDS, WATER & DRAINAGE` (`DFDS System-1/2 Central Header`, `SW-1/2 Service Water Header`, `PW Potable Water Header`, `Yard & Tower Runoff Sumps`)
- **Multi-Hop Conveyor Upstream/Downstream Classification & 5-Column DFDS Pods**: `conveyorScene()` resolves 2-hop material flow (`p.material`) so upstream/downstream conveyors and bunker bays (`EBA-8` on `EBA-15A/B`, `Unit-1/2 Coal Bunker Bay` on `EBA-19A/B`) are placed in `UPSTREAM FEED` or `DISCHARGE & ROUTE`, while Station 5 (`5 · SERVICES`) folds `>= 2` DFDS units into natural-sorted 5-column horizontal pods (`UEF-8 -> UEF-9 -> UEF-10 -> UEF-11 -> UEF-12`).


## 6. Lifelike 2.5D Anatomical Blueprints & True-Scale WebGL 3D Kinematic Models for Ship Unloaders (`SUL-1..3`), Stackers (`EAD-1..4`) & Portal Reclaimers (`EAF-1..4`)

1. **Full-Canvas 2.5D Anatomical Machine Cutaway & Spatial Callout Pods (`📐 Schematic` Default View)**:
   - Instead of listing sub-assemblies in a flat vertical stack, `Coal Ship Unloader-1..3` (`SUL-1..3`), `EAD-1..4` (Luffing-Slewing Stackers), and `EAF-1..4` (`55.8 m` Portal Bridge Scraper Reclaimers) open onto a **Central 2.5D Structural Elevation & Cutaway Stage** surrounded by **8 Spatial Callout Pods (`①`–`⑧`)** arranged at the machine's actual physical topology (Top Canopy, Left Waterside / Slew / Aux Wing, Right Portal Core / Boom Drive Wing, and Bottom Rail & Fluid Base).
   - **Numbered Glowing Anatomical Pins (`①`–`⑧`) & Leader Lines**: Each pod connects via a color-coded dashed leader line directly to its physical mechanism on the 2.5D machine silhouette (e.g., `① Pylon Mast (+49m) & Luffing Boom (+31.3m)`, `② Upper Winch & Machinery House (+41m)`, `③ Rear 3.3 kV E-House (+40m)`, `④ 33 m³ 4-Rope Clamshell Grab & Trolley`, `⑤ Operator Cabin & AK450 Lift`, `⑥ 85 m³ Hardox Hopper & Vibro-Feeder`, `⑦ Reversible Shuttle Belt -> EAC-1B / EAC-1A / LS-EAC-1`, and `⑧ 20.0 m CR100 Portal Bogies, Rail Clamps, Onboard DSS & Lincoln Lube`).
   - Toggle between **`⇄ Assembled Machine`** (2.5D anatomical blueprint) and **`⊞ Component Matrix`** (`?spread=1`) via the **`⚙ View ▾`** menu, or click **`🧊 Launch Interactive 3D Kinematic Model ↗`** on the blueprint header.

2. **Interactive WebGL 1:1 True-Scale 3D Kinematic Models (`🧊 3D` / `window.PlantYard3D`) Across All 3 Mobile Machine Classes**:
   - **Grab Ship Unloaders (`Coal Ship Unloader-1..3` / `SUL-1..3` — Drawings `175155 / 175156`)**: `buildShipUnloaderScene3D()` renders the `20.0 m` CR100 rail span, `40 × Ø630 mm` wheel bogies, `25,000 DWT` vessel hold, 4-legged portal tower, `EL +49.0 m` A-frame pylon mast & tie-rods, `31.0 m` hinged waterside luffing boom (`0–75°`), `EL +41.0 m` winch house (`2 × 630 kW` grab winches, `75 kW` boom hoist, `10 t` EOT crane), `EL +40.0 m` E-house & DG set, `AK450` passenger lift, `33 m³` 4-rope clamshell grab (plus the `13 m³` limestone grab & `LS-EAC-1` conveyor on `SUL-3`), and the `85 m³` hopper -> `22 kW` vibro-feeder -> `30 kW` reversible shuttle cascade, with interactive sliders for **Trolley (`-32..+12 m`)**, **Grab Hoist (`-7..+22 m`)**, **Boom Luff (`0–75°`)**, and **Jetty Travel (`-18..+18 m`)**.
   - **Luffing-Slewing Stackers (`EAD-1..4` — Drawings `175126 / 175117`)**: `buildStackerScene3D()` renders the `8.4 m` UIC60 rail gauge, `47.878 m` travelling tripper S-wrap car, `Ø4,395 mm` Rothe Erde slew ring, `143 t` counterweight, twin MAHA luffing cylinders, and `41.755 m` luffing boom with live sliders for **Slew (`0–100°`)**, **Luff (`-8°..+14°`)**, and **Rail Travel (`-18..+18 m`)**.
   - **Portal Bridge Scraper Reclaimers (`EAF-1..4` — Drawings `175119 / 175118`)**: `buildReclaimerScene3D()` renders the `55.800 m` polygonal portal arch, `EL +22.8 m` crown sheaves, `EL +12.3 m` hoist winch deck, `37.145 m` main scraper boom, and `14.800 m` auxiliary scraper boom with live sliders for **Main Boom**, **Aux Boom**, and **Portal Travel**.
   - **Default Interactive 3D Part Callouts (`🏷 Part Callouts`)**: `showLabels` defaults to `true` on all three 3D machines so clickable sub-assembly pins appear immediately on the 3D viewport and sync directly with the Split-Screen Engineering Workbench.

## 18. Comprehensive Visual Audit & Scene Refinements (`dist/plant-scene.js`)

Following a full visual inspection across the Plant Overview, all 9 Area Views (`01` Unloading to `09` Unit Bunkers), and all equipment and leaf sub-assembly scene archetypes:
1. **2.5D Multi-Floor Building Decks (`isoDeckSVG` & `renderBuildingDfdsTargetBadges`)**:
   - Removed floor-well penetration ellipses (`ps-iso-well`) that overlapped equipment sub-labels and terminal trays on `UEE-2`, `UEE-3`, `UEF-1..13`, and `EAU-1/2`, and filtered badge-origin duplicate arrows in `siloScene`.
   - Widened DFDS target badges (`renderBuildingDfdsTargetBadges`) to `38` characters so multi-application-point badges (`💨 DFDS AP-21, AP-22 · Discharge`, `💨 DFDS AP-12, AP-15 · Receiving`) never truncate mid-word.
2. **Ring Granulator Rotor Assembly (`EBC-1 / EBC-2 Rotor assembly`)**:
   - Separated the `Ø1600 MM RADIAL CUTAWAY · 592 RPM` diagram into a dedicated right-hand bay (`x = 1010..1445`) and routed the shaft-to-hammer retention path around the left margin so it never crosses the Tier 2 header.
3. **Unit-1 & Unit-2 Coal Bunker Bays & Area 09 (`bunker-bay` & `area=bunkers`)**:
   - Arranged Card 3 (`EL +49.3 M · BUNKER PULSE-JET DE, GALLERY DRIVE & HOIST`) in a 3-column horizontal row so Row 1 forms a compact uniform band and all 6 Cylindrical-Conical Mill Bunkers (`Bunker-A` to `Bunker-F`) fit inside the initial viewport.
   - Suppressed redundant multi-band outer detour loops (`FG-19..22 → Bunker-A..F`) in `Area 09: Unit Bunkers`.
4. **Stockyard Lanes & Perimeter SPDS (`Coal Yard 1..4` & `Coal Yard 1..4 SPDS`)**:
   - Fixed `UEB-1..4` Covered Storage Shed label placement in `Coal Yard 1..4` so it renders below its icon rather than colliding with the horizontal floor divider.
   - Expanded `Sprinkler risers AP-1 to AP-28` child entities inside the `×28 RISERS` stepper pod in `Coal Yard 1..4 SPDS` and increased Card 1 vertical clearance.
5. **Travelling/Fixed Trippers (`TT-1..4`, `FTR-1..4`), Primary Screening House (`UEE-1`), Blending Silos (`EBB-1..2`), Rotary Extractors (`EBE-CES-1..2`), Dust Extraction (`DE-1..2`), and Leaf Components**:
   - Repositioned S-Wrap pulley labels in `TT-1..4 / FTR-1..4` clear of pulley drums and suppressed cross-card vertical arrows in `tripper` and `screenhouse`.
   - Framed `EBB-1..2`, `EBE-CES-1..2`, `DE-1..2`, and all leaf sub-assemblies (such as `Local DFDS air main`) inside structured multi-stage engineering frames with upstream/downstream separation and deduplicated connected interfaces.

## 19. Plantwide Source-Backed Assembly & Specification Enrichment (Model v1237)

1. **`SUL-3 Onboard Dry Fog Dust Suppression (DFDS) System` (`ent_a9760868a4394fb1a59f`) & `SUL-1/2 Onboard PWDS` (`doc_46b69d49ada34a738805`, DBR `175185-ISG-TENOVA` / Tenova `57024221`)**:
   - Replaced erroneous plain-water DSS placeholders on `SUL-3` with the source-backed **Onboard Dry Fog Dust Suppression (DFDS) System**, comprising the **Rotary Screw Air Compressor `Comp-1` (`125 CFM` @ `7.5 bar`, `30 kW`)**, **Compressed Air Receiver & `2.0 bar` Regulator Manifold**, **`32NB × 50 m` Manual Hose Reel (`3.0 bar` jetty QRC every `30 m`)**, **`1.0 m³` PVC Onboard Water Tank & Level Switch (`EL +7.15 m`)**, **Duplex Water Filter & PRV Recirculation Line**, **Water Booster `Pump-1` (`1.0 m³/h` / `957 LPH` @ `60 m` head, `0.55 kW`)**, **Local Control Panel & Dual-Fluid Solenoid/PRU Manifold**, and **6 Dual-Fluid Dry-Fog Spray Zones (`9 Spray Headers`, `33 SS316L Nozzles`, `29 operating = 870 LPH water & 110.2 CFM air @ 2.0 bar`, including `Zone-6 Limestone Conveyor LS-EAC-1`)**.
   - Updated `SUL-1` and `SUL-2` Onboard Plain-Water Dust Suppression (`PWDS`) systems with exact DBR specifications (`8.0 m³` PVC water tank at `EL +7.15 m`, `7.3 m³/h` @ `75 m` head `3.7 kW` booster pump, and `6 headers / 31 nozzles = 6,600 LPH @ 4.5 bar`).

2. **`VGF-5, 6` (`EBD-5, EBD-6` Secondary Vibrating Grizzly Feeders/Screens) & `VGF-1..4` (`EBD-1..4` Primary Vibrating Grizzly Feeders/Screens) (`doc_4581250ffd114bacba82` Drg `175135-ISG-L` & `doc_b4cf0a76c954435aadd6` Drg `175134-ISG-L`)**:
   - Added `VGF-1..6` aliases, direct `part_of` component links, and complete exciter & dynamic mass specifications:
     - **`EBD-5 / EBD-6` (`VGF-5 / VGF-6`)**: `2 Nos. × DF501V` twin-shaft unbalanced-mass exciters (`working moment 69.6 kg-m @ 750 rpm`, `725–800 rpm` operating range), `10,700 kg` dry vibrating mass + `900 kg` material on deck = `11,600 kg` gross vibrating mass (`16,660 kg` total static weight), `12 mm` operating stroke (`11–14 mm` range, `40–100%` unbalance-weight feed rate adjustment), `37 kW 1500 rpm` motor (`36.25 kgf-m` required torque vs `58.6 kgf-m` starting torque at `240% FLT`), `SPC` V-belt transmission, and `8 front + 10 rear` `d27 50CrV4` helical isolation springs (`Kv = 1,926 N/mm`, `Kh = 1,039 N/mm`).
     - **`EBD-1..4` (`VGF-1..4`)**: `2 Nos. × DF601V` twin-shaft exciters (`working moment 123.63 kg-m @ 750 rpm`), `17,600 kg` dry vibrating mass + `1,420 kg` material on deck = `19,020 kg` gross vibrating mass (`27,825 kg` total static weight), `13 mm` operating stroke (`11–13 mm` range, `40–100%` unbalance adjustment), `55 kW 1500 rpm` motor (`64.39 kgf-m` required torque vs `86.4 kgf-m` starting torque), and helical isolation springs (`Kv = 3,120 N/mm`, `Kh = 1,720 N/mm`).
   - Added a **4-Pill Excitation, Dynamic Mass & Spring Isolation Telemetry Strip** to the `EBD-1..6` (`VGF-1..6`) schematic canvas.

3. **Plantwide Sub-Assembly Completion & Entity Consolidation**:
   - Merged duplicate orphan entities (`SUL-1/2/3` and `UEE-2`) into their canonical equipment nodes (`Coal Ship Unloader-1/2/3` and `Coal Blending Silo House`), and retired mis-parented assertions on `EAC-7` and `EBA-8`.
   - Populated the 7 `PST-500` scoop fluid coupling sub-assemblies under `EBA-17A` and `EBA-17B`, 6 internal sub-assemblies and full datasheets on `DFDSC-1A/1B` (`Atlas Copco ZT160`, `815 CFM`, `160 kW`), `DFDSC-2A/2B` (`Atlas Copco ZT132`, `680 CFM`, `132 kW`), `DE System Atlas Copco ZT55 Screw Air Compressor`, and `DE System Refrigeration Air Dryer` (`215 CFM @ 9 bar g`, `+3°C` dew point), plus enriched `Bunker House DE System Unit #1 & #2` (`DE-3` / `DE-4`), `Blending Silo Vent Filters` (`DE-5/6`), Horizontal Multistage Water Pumps (`SWP-1A/B`, `SWP-2A/B`, `SPDSP-1A/B`, `LSDSP-2A/B`, `PWP-2A/B`), and Mobile Equipment (`BL40` & `BL200-1` Loaders).

## Plant-Wide 2.5D Anatomical Cutaway, 4-Pill Telemetry & Interactive 3D WebGL Architecture (Phases 1–3)

- **Phase 1 — Primary Process Machines**:
  - **1A (`SUL-1..3`, `EAD-1..4`, `EAF-1..4`)**: Upgraded 2.5D anatomical cutaways with low-contrast orthogonal perimeter leader routing (`opacity=".32"`) and foreground clickable `.ps-hotspot` numbered pins (`①`–`⑧`) so zero leader lines cross internal elevation labels.
  - **1B (`VGF-1..6 / EBD-1..6` Vibrating Grizzly Feeders/Screens)**: Central 2.5D inclined (`-10°`) grizzly screen cutaway + 6 numbered spatial callout pods + 4-pill engineering telemetry strip + interactive 3D WebGL model (`?view=3d`).
  - **1C (`EBC-1, EBC-2` Ring Granulators & `EAU-1/2` Hammer Crushers)**: Central 2.5D ring granulator cutaway (`Ø1,600 × 2,200 mm` rotor, 62 Mn-steel ring hammers, screen cage, ratchet gap adjuster, tramp-iron trap, hydraulic hood openers, `800 kW + PST-750` inline drive, 8 helical spring-viscodamper isolators) + 6 callout pods + 4-pill telemetry strip + interactive 3D WebGL model (`?view=3d`).
  - **1D (`EBB-1, EBB-2` 3,000 t Silos & `EBE-CES-1, EBE-CES-2` Ø4,000 mm Rotary Silo Plow Extractors)**: Central 2.5D mass-flow hopper / 6-arm plow extractor cutaway + 6 callout pods + 4-pill telemetry strip + interactive 3D WebGL model (`?view=3d`).
  - **1E (`TT-1..4 / FTR-1..4 / EAD-1..4` Trippers, `EAU-1/2` Sampling Cascades & `SNC-2 / AK450` Elevators)**: Central 2.5D cutaway + callout pods + 4-pill telemetry strip + interactive 3D WebGL model (`?view=3d`).
  - **1F (All 30 Main Belt Conveyors `EAC-1A..13`, `EBA-6A..19B`, Belt Feeders `KF-1..4` & Shuttles)**: Interactive 3D WebGL trussed gallery bridge, tail-to-head profile, VGTU/HGTU tower & head drive powertrain model (`?view=3d`).
- **Phase 2 — Sub-Assemblies, Mechanical Powertrains, Gates, In-Line Instruments, Utility Skids & Leaf Components**:
  - Universal 2.5D anatomical cutaway + spatial callout pods + 4-pill telemetry engine (`renderMachineCutawayBlueprint`, `drawDomainArchetypeCutawaySvg`, `buildDynamicTelemetryPills`) and interactive 3D WebGL kinematic models (`buildUniversalEquipmentScene3D`) across all mechanical powertrains (`coupling`, `gearbox`, `drive`, `sprag-holdback`, `motor`, `brake`, `rail-clamp`, `thruster`), flow gates & chutes (`gate`, `rack-pinion`, `needle-rods`, `chute`), inline belt instruments (`electromagnet`, `detector`, `weigher`, `radiation-source`, `sensor`), utility skids (`spray-system`, `pump`, `filter`, `compressor`, `dryer`, `receiver`, `de-house`, `fan`, `airlock`, `lubrication`, `hydraulic`), and leaf components.
- **Phase 3 — Multi-Floor Process Buildings, Transfer Towers, Bunker Bays & 3.3 kV / 415 V Switchboards**:
  - Interactive 3D WebGL multi-deck structural & equipment models (`?view=3d`) for `UEE-1` (`screenhouse`), `UEE-2` (`silo-house`), `UEE-3` (`crusher-house`), `UEF-1..13` (`transfer`), `Unit-1 & Unit-2 Coal Bunker Bays` (`bunker-bay`, `bunker`), and `CHP MCC-1..4 / #00BBD–J` (`switchboard`, `panel`), plus top-bar `🧊 3D` and `⚙ View ▾` (`2.5D Cutaway & Callouts` vs `Component Matrix`) toggles plantwide.
