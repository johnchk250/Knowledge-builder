const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

const PE = require('../dist/plant-model.js');
const PSM = require('../dist/plant-scene-model.js');
const SC = require('../dist/trial/spatial-compiler.js');

const ROOT = path.resolve(__dirname, '..');

function resolvePython() {
  const candidates = [
    path.join(ROOT, '.venv', 'Scripts', 'python.exe'),
    path.join(ROOT, '.venv', 'bin', 'python'),
    path.join(ROOT, '.venv-cad', 'Scripts', 'python.exe'),
    path.join(ROOT, '.venv-cad', 'bin', 'python'),
    'python',
    'python3',
  ];
  for (const candidate of candidates) {
    if (path.isAbsolute(candidate) && !fs.existsSync(candidate)) continue;
    try {
      execFileSync(candidate, ['-c', 'import sys'], { stdio: 'ignore' });
      return candidate;
    } catch {
      // Skip stale or broken virtualenvs and fall back to the next interpreter.
    }
  }
  return 'python';
}

function loadLiveModel() {
  const py = resolvePython();
  const raw = execFileSync(py, ['-c', `
import json, sqlite3
from pathlib import Path
from chp.store import Store
s = Store(Path('data/plant'))
m = s.model()
c = sqlite3.connect('data/plant/plant.sqlite3')
ev = [{'id': r[0], 'document_id': r[1], 'page': r[2], 'locator': r[3]} for r in c.execute('SELECT id, document_id, page, locator FROM evidence')]
docs = [{'id': r[0], 'name': r[1], 'revision': r[2], 'authority': r[3]} for r in c.execute('SELECT id, name, revision, authority FROM documents')]
print(json.dumps({'model': m, 'evidence_index': ev, 'documents': docs}))
`], { cwd: ROOT, maxBuffer: 128 * 1024 * 1024, encoding: 'utf8' });
  return JSON.parse(raw);
}

test('SpatialCompiler compiles live v2241 plant with all 90 core assets, interiors, dual streams, blast radius, and CAD index', () => {
  const payload = loadLiveModel();
  const world = SC.compile(payload.model, {
    PlantExplorerModel: PE,
    PlantSceneModel: PSM,
    evidenceIndex: payload.evidence_index,
    documents: payload.documents
  });

  assert.ok(world.version >= 2241);
  assert.ok(world.placements.size >= 90);

  const probe = [
    'Coal Jetty', 'Coal Ship Unloader-1', 'Coal Ship Unloader-2', 'Coal Ship Unloader-3',
    'EAC-1A', 'EAC-1B', 'LS-EAC-1', 'UEF-1', 'EAC-2A', 'EAC-2B', 'UEE-1', 'EAC-3A', 'EAC-3B',
    'UEF-3', 'UEF-4', 'UEF-5', 'UEF-6', 'UEF-7', 'EAC-4A', 'EAC-4B', 'EAC-5A', 'EAC-5B', 'EBA-6A', 'EBA-6B',
    'EAC-7', 'EAC-9', 'EAC-11', 'EAC-13', 'EAD-1', 'EAD-2', 'EAD-3', 'EAD-4',
    'EAE-1', 'EAE-2', 'EAE-3', 'EAE-4', 'UEB-1', 'UEB-2', 'UEB-3', 'UEB-4',
    'EAF-1', 'EAF-2', 'EAF-3', 'EAF-4', 'EBA-8', 'EBA-10', 'EBA-12', 'EBA-14',
    'UEF-8', 'UEF-9', 'UEF-10', 'UEF-11', 'UEF-12', 'EBA-15A', 'EBA-15B', 'EBA-16A', 'EBA-16B',
    'Coal Blending Silo House', 'EBB-1', 'EBB-2', 'EBE-CES-1', 'EBE-CES-2', 'KF-3', 'KF-4',
    'EBA-17A', 'EBA-17B', 'UEE-3', 'EBD-5', 'EBD-6', 'EBC-1', 'EBC-2', 'KF-1', 'KF-2',
    'EBA-18A', 'EBA-18B', 'UEF-13', 'EBA-19A', 'EBA-19B', 'TT-1', 'TT-2', 'TT-3', 'TT-4',
    'Unit-1 Coal Bunker Bay', 'Unit-2 Coal Bunker Bay', 'Bunker-A of Unit-1', 'Bunker-F of Unit-2'
  ];

  const byLabel = new Map([...world.placements.values()].map(x => [x.label, x]));
  for (const lbl of probe) {
    const pl = byLabel.get(lbl);
    assert.ok(pl, `Missing placement for ${lbl}`);
    assert.ok(Number.isFinite(pl.world3d.x) && Number.isFinite(pl.world3d.y) && Number.isFinite(pl.world3d.z));
    assert.ok(Number.isFinite(pl.transit2d.x) && Number.isFinite(pl.transit2d.y));
    assert.ok(Number.isFinite(pl.elevation2d.chainageM) && Number.isFinite(pl.elevation2d.elevEnd));
  }

  for (const enc of ['UEE-1', 'Coal Blending Silo House', 'UEE-3', 'UEF-4', 'UEF-13', 'Unit-1 Coal Bunker Bay']) {
    const pl = byLabel.get(enc);
    const interior = SC.compileInterior(world, pl.id);
    assert.ok(interior && interior.decks.length >= 2, `Missing decks for ${enc}`);
    assert.ok(interior.items.length >= 2, `Missing interior items for ${enc}`);
  }

  const dualClear = SC.solveDualStreams(world, { streamA: 'jetty_y3', streamB: 'reclaim_y1_b2' });
  assert.ok(dualClear.totalTph > 2000, `Expected dual TPH > 2000, got ${dualClear.totalTph}`);
  assert.ok(dualClear.totalKw > 500, `Expected dual kW > 500, got ${dualClear.totalKw}`);

  const dualContend = SC.solveDualStreams(world, { streamA: 'jetty_silos_b1', streamB: 'reclaim_y1_b2' });
  assert.ok(dualContend.contentions.size >= 1, 'Expected contention on shared Silo/Crusher path');

  const mcc2 = [...world.p.entities.values()].find(e => e.label === 'CHP MCC-2 HT Switch Board');
  assert.ok(mcc2, 'Missing CHP MCC-2 HT Switch Board');
  const blast = SC.solveBlastRadius(world, mcc2.id, { maxHops: 3 });
  assert.ok(blast.summary.totalHosts >= 2, `Expected >= 2 impacted hosts from MCC-2 HT, got ${blast.summary.totalHosts}`);

  assert.ok(world.cadIndex.totalRegions > 30000, `Expected > 30000 CAD regions, got ${world.cadIndex.totalRegions}`);

  // Verify parent enclosure resolution for contained equipment (fixes 3D Campus glass-box auto-open)
  const ebc1 = byLabel.get('EBC-1');
  assert.ok(ebc1, 'Missing EBC-1');
  const uee3Enc = world.resolveParentEnclosure(ebc1.id);
  assert.equal(uee3Enc?.label, 'UEE-3', 'EBC-1 must resolve parent enclosure UEE-3');
  const bunkA = byLabel.get('Bunker-A of Unit-1');
  assert.equal(world.resolveParentEnclosure(bunkA.id)?.label, 'Unit-1 Coal Bunker Bay');

  // Verify structured multi-level equipment breakdown rollups
  const uee3Bd = SC.compileEquipmentBreakdown(world, uee3Enc.id);
  assert.ok(uee3Bd.rollups.directCount >= 6, `Expected >= 6 direct sub-units in UEE-3, got ${uee3Bd.rollups.directCount}`);
  assert.ok(uee3Bd.groups.length >= 2, 'Expected grouped subsystem breakdown in UEE-3');

  const eba18a = byLabel.get('EBA-18A');
  const eba18aBd = SC.compileEquipmentBreakdown(world, eba18a.id);
  assert.ok(eba18aBd.rollups.directCount >= 3, 'Expected sub-assemblies on EBA-18A');

  // Verify 1:1 3D Equipment & Structure Breakdown builder across all major archetypes
  global.PlantExplorerModel = PE;
  global.PlantSceneModel = PSM;
  global.SpatialCompiler = SC;
  require('../dist/plant-scene.js');
  require('../dist/trial/equipment-3d.js');
  const EQ3D = global.ContinuumEquipment3D;
  assert.ok(EQ3D && typeof EQ3D.buildEquipmentSceneData === 'function');

  for (const lbl of ['Coal Ship Unloader-1', 'EAD-1', 'EAF-1', 'UEE-3', 'EBC-1', 'EBD-5', 'EBA-18A', 'Coal Blending Silo House', 'Unit-1 Coal Bunker Bay', 'CHP MCC-2 HT Switch Board']) {
    const ent = [...world.p.entities.values()].find(e => e.label === lbl);
    assert.ok(ent, `Missing entity ${lbl}`);
    const data = EQ3D.buildEquipmentSceneData(world, ent.id, { exploded: false });
    assert.ok(data.items.length >= 4, `Expected >= 4 3D parts for ${lbl}, got ${data.items.length}`);
    const nonContext = data.items.filter(i => !i.isContext);
    assert.ok(nonContext.length >= 2, `Expected >= 2 clickable non-context 3D parts for ${lbl}, got ${nonContext.length}`);
    assert.ok(data.telemetry.length >= 2, `Expected telemetry strip for ${lbl}`);
  }
});
