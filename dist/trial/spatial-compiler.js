/* Maitree CHP Continuum — Declarative Spatial & Systemic World Compiler
 * Compiles live SQLite model (PlantExplorerModel + PlantSceneModel) into one unified
 * multi-scale world graph: 3D Campus (Drawing 175002 geography), 2D Twin-Stream Transit
 * (Drawing 175001), Longitudinal Elevation Cascade, Gravity-Aligned Building Interiors,
 * Dual-Stream Concurrent Flow Solver, Cross-Discipline Blast Radius, & CAD Region Index.
 */
(function (root, factory) {
  const api = factory(
    typeof root.PlantExplorerModel !== 'undefined' ? root.PlantExplorerModel : null,
    typeof root.PlantSceneModel !== 'undefined' ? root.PlantSceneModel : null
  );
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SpatialCompiler = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (PE_GLOBAL, PSM_GLOBAL) {
  'use strict';

  const _cache = new WeakMap();
  const natCmp = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }).compare;

  function getDeps(opts = {}) {
    const PE = opts.PlantExplorerModel || PE_GLOBAL || (typeof globalThis !== 'undefined' && globalThis.PlantExplorerModel);
    const PSM = opts.PlantSceneModel || PSM_GLOBAL || (typeof globalThis !== 'undefined' && globalThis.PlantSceneModel);
    if (!PE || !PSM) throw new Error('SpatialCompiler requires PlantExplorerModel and PlantSceneModel');
    return { PE, PSM };
  }

  function numFact(p, id, ...preds) {
    const own = p.outgoing.get(id) || [];
    for (const pr of preds) {
      const hit = own.find(a => a.predicate === pr && a.value !== null && a.value !== undefined && !a.canonical_object);
      if (hit) {
        const n = Number(hit.value);
        if (Number.isFinite(n)) return { value: n, unit: hit.unit || '', fact: hit };
        const m = String(hit.value).match(/[\d.]+/);
        if (m) return { value: Number(m[0]), unit: hit.unit || '', fact: hit };
      }
    }
    return null;
  }

  function sumDriveKw(p, id) {
    let total = 0;
    const direct = numFact(p, id, 'rated_power', 'motor_rated_power', 'drive_power_rating');
    if (direct && direct.value > 0 && direct.value < 10000) {
      return /w$/i.test(direct.unit) && !/kw/i.test(direct.unit) ? direct.value / 1000 : direct.value;
    }
    const asm = p.assembly(id);
    for (let i = 1; i < asm.length; i++) {
      const node = asm[i];
      const cls = p.classes.get(node.id) || [];
      if (cls.includes('electric_motor') || /motor/i.test(node.entity?.label || '')) {
        const f = numFact(p, node.id, 'rated_power', 'motor_rated_power');
        if (f && f.value > 0 && f.value < 5000) total += f.value;
      }
    }
    return Math.round(total * 10) / 10;
  }

  function extractKpi(p, id) {
    const cap = numFact(p, id, 'rated_capacity', 'coal_rated_capacity', 'design_capacity', 'calculation_rated_capacity');
    const kw = sumDriveKw(p, id);
    const bw = numFact(p, id, 'belt_width');
    const len = numFact(p, id, 'horizontal_center_distance', 'horizontal_pulley_centers_length', 'profile_length');
    const lift = numFact(p, id, 'lift', 'conveyor_lift');
    const spd = numFact(p, id, 'belt_speed', 'operating_speed');
    let lenM = len ? len.value : null;
    if (lenM && len?.unit === 'mm') lenM = Math.round((lenM / 1000) * 10) / 10;
    return {
      tph: cap ? cap.value : null,
      kw: kw || null,
      bw: bw ? bw.value : null,
      len: lenM,
      lift: lift ? lift.value : null,
      spd: spd ? spd.value : null
    };
  }

  // Canonical anchor geometry derived from Drawing 175002 (Plot Plan) & Drawing 175001 (Coal Flow)
  // Coordinates use a balanced campus metric frame (1 unit = ~1.5 m across yard, true-scale elevations).
  function buildAnchorSpecs() {
    const A = Object.create(null);
    const put = (lbl, spec) => { A[lbl.toUpperCase()] = spec; };

    // Zone 01: Riverfront Jetty & Unloading (South, z = +240..+290)
    put('Coal Jetty', { stage: 'unloading', w3: [24, 3.0, 265, 220, 4, 24], t2: [40, 210, 120, 44], el: [0, 0, 0] });
    put('Coal Ship Unloader-1', { stage: 'unloading', w3: [-38, 0, 265, 22, 46, 22], t2: [55, 290, 130, 56], el: [15, 0, 18] });
    put('Coal Ship Unloader-2', { stage: 'unloading', w3: [22, 0, 265, 22, 46, 22], t2: [55, 390, 130, 56], el: [45, 0, 18] });
    put('Coal Ship Unloader-3', { stage: 'unloading', w3: [82, 0, 265, 22, 46, 22], t2: [55, 490, 130, 56], el: [75, 0, 18] });

    put('EAC-1A', { stage: 'unloading', from3: [-42, 6, 250], to3: [170, 10, 244], t2: [220, 310, 118, 46], stream: 'A', el: [40, 0, 4] });
    put('EAC-1B', { stage: 'unloading', from3: [-42, 6, 256], to3: [170, 10, 250], t2: [220, 450, 118, 46], stream: 'B', el: [40, 0, 4] });
    put('LS-EAC-1', { stage: 'unloading', from3: [82, 6, 258], to3: [132, 8, 222], t2: [220, 540, 118, 42], el: [95, 0, 4] });
    put('UEF-1', { stage: 'unloading', w3: [176, 0, 246, 20, 24, 20], t2: [385, 290, 150, 210], isEnclosure: true, el: [420, 4, 14] });
    put('AT-1', { stage: 'unloading', w3: [150, 8, 242, 5, 4, 4], t2: [398, 326, 122, 34], container: 'UEF-1', el: [410, 8, 8] });
    put('AT-2', { stage: 'unloading', w3: [150, 8, 252, 5, 4, 4], t2: [398, 444, 122, 34], container: 'UEF-1', el: [410, 8, 8] });
    put('EAT-1', { stage: 'unloading', w3: [168, 12, 232, 4, 3, 4], t2: [398, 366, 122, 34], container: 'UEF-1', el: [435, 10, 10] });
    put('EAT-2', { stage: 'unloading', w3: [184, 12, 232, 4, 3, 4], t2: [398, 484, 122, 34], container: 'UEF-1', el: [435, 10, 10] });
    put('QB-1', { stage: 'unloading', w3: [168, 13, 222, 4, 3, 4], t2: [305, 230, 108, 36], el: [445, 11, 11] });
    put('QB-2', { stage: 'unloading', w3: [184, 13, 222, 4, 3, 4], t2: [305, 520, 108, 36], el: [445, 11, 11] });

    // Zone 02: Primary Screening (East Northbound)
    put('EAC-2A', { stage: 'screening', from3: [172, 6, 240], to3: [172, 22, 184], t2: [565, 310, 116, 46], stream: 'A', el: [430, 4, 20.3] });
    put('EAC-2B', { stage: 'screening', from3: [180, 6, 240], to3: [180, 22, 184], t2: [565, 450, 116, 46], stream: 'B', el: [430, 4, 20.3] });
    put('UEE-1', { stage: 'screening', w3: [176, 0, 178, 28, 28, 26], t2: [715, 225, 196, 330], isEnclosure: true, el: [555, 0, 23.5] });
    ['1', '2', '3', '4'].forEach((n, i) => {
      const xOff = -9 + i * 6;
      const ty = 262 + i * 74;
      put(`KB-RG-${n}`, { stage: 'screening', w3: [176 + xOff, 19, 178, 3.4, 3.2, 3.4], t2: [726, ty, 82, 30], container: 'UEE-1', el: [555, 19, 19] });
      put(`KB-RPG-${n}`, { stage: 'screening', w3: [176 + xOff, 15, 178, 3.4, 2.8, 3.4], t2: [818, ty, 82, 30], container: 'UEE-1', el: [555, 15, 15] });
      put(`EBD-${n}`, { stage: 'screening', w3: [176 + xOff, 11, 178, 4.4, 3.6, 7.2], t2: [762, ty + 34, 112, 32], container: 'UEE-1', el: [560, 11.2, 11.2] });
    });
    put('UEE-1 Oversize Reject Bins', { stage: 'screening', w3: [198, 2, 178, 9, 9, 16], t2: [755, 568, 128, 38], el: [568, 6.5, 6.5] });
    put('EAC-3A', { stage: 'screening', from3: [172, 6, 168], to3: [172, 18, 118], t2: [945, 310, 116, 46], stream: 'A', el: [580, 2, 18] });
    put('EAC-3B', { stage: 'screening', from3: [180, 6, 168], to3: [180, 18, 118], t2: [945, 450, 116, 46], stream: 'B', el: [580, 2, 18] });
    put('UEF-3 Coal Sampling System', { stage: 'screening', w3: [198, 4, 122, 10, 14, 10], t2: [945, 550, 128, 44], el: [710, 4, 14] });
    put('EAU-1', { stage: 'screening', w3: [198, 4, 122, 10, 14, 10], t2: [945, 550, 128, 44], el: [710, 4, 14] });

    // Zone 03: Eastern Stacking Spine (UEF-3..7, EAC-4A/B, EAC-5A/B, EBA-6A/B)
    put('UEF-3', { stage: 'distribution', w3: [176, 0, 112, 20, 22, 20], t2: [1095, 220, 152, 145], isEnclosure: true, el: [720, 0, 18] });
    put('KB-FD-1', { stage: 'distribution', w3: [172, 14, 112, 3.2, 3.2, 3.2], t2: [1106, 255, 62, 30], container: 'UEF-3', el: [720, 14, 14] });
    put('KB-FD-2', { stage: 'distribution', w3: [180, 14, 112, 3.2, 3.2, 3.2], t2: [1174, 255, 62, 30], container: 'UEF-3', el: [720, 14, 14] });
    put('FG-1', { stage: 'distribution', w3: [172, 9, 112, 3.0, 3.0, 3.0], t2: [1106, 302, 62, 30], container: 'UEF-3', el: [720, 9, 9] });
    put('FG-2', { stage: 'distribution', w3: [180, 9, 112, 3.0, 3.0, 3.0], t2: [1174, 302, 62, 30], container: 'UEF-3', el: [720, 9, 9] });

    put('EAC-4A', { stage: 'distribution', from3: [172, 4, 104], to3: [172, 24, 22], t2: [1100, 385, 68, 42], stream: 'A', el: [735, 2, 23.6] });
    put('EAC-4B', { stage: 'distribution', from3: [180, 4, 104], to3: [180, 24, 22], t2: [1178, 385, 68, 42], stream: 'B', el: [735, 2, 23.6] });

    put('UEF-4', { stage: 'distribution', w3: [176, 0, 64, 20, 22, 18], t2: [1095, 445, 152, 115], isEnclosure: true, el: [805, 11.3, 18] });
    put('FTR-1', { stage: 'distribution', w3: [172, 12, 64, 3.4, 3.2, 5.2], t2: [1104, 480, 62, 28], container: 'UEF-4', el: [805, 12, 12] });
    put('FTR-2', { stage: 'distribution', w3: [180, 12, 64, 3.4, 3.2, 5.2], t2: [1174, 480, 62, 28], container: 'UEF-4', el: [805, 12, 12] });
    put('KB-FD-3', { stage: 'distribution', w3: [172, 8, 64, 3.0, 3.0, 3.0], t2: [1104, 518, 62, 28], container: 'UEF-4', el: [805, 8, 8] });
    put('KB-FD-4', { stage: 'distribution', w3: [180, 8, 64, 3.0, 3.0, 3.0], t2: [1174, 518, 62, 28], container: 'UEF-4', el: [805, 8, 8] });

    put('UEF-5', { stage: 'distribution', w3: [176, 0, 16, 20, 24, 18], t2: [1095, 580, 152, 115], isEnclosure: true, el: [905, 2, 24] });
    put('KB-FD-5', { stage: 'distribution', w3: [172, 15, 16, 3.0, 3.0, 3.0], t2: [1104, 615, 62, 28], container: 'UEF-5', el: [905, 15, 15] });
    put('KB-FD-6', { stage: 'distribution', w3: [180, 15, 16, 3.0, 3.0, 3.0], t2: [1174, 615, 62, 28], container: 'UEF-5', el: [905, 15, 15] });
    put('FG-3', { stage: 'distribution', w3: [172, 9, 16, 3.0, 3.0, 3.0], t2: [1104, 653, 62, 28], container: 'UEF-5', el: [905, 9, 9] });
    put('FG-4', { stage: 'distribution', w3: [180, 9, 16, 3.0, 3.0, 3.0], t2: [1174, 653, 62, 28], container: 'UEF-5', el: [905, 9, 9] });

    put('EAC-5A', { stage: 'distribution', from3: [172, 4, 8], to3: [172, 18, -74], t2: [1100, 712, 68, 42], stream: 'A', el: [920, 2, 13.3] });
    put('EAC-5B', { stage: 'distribution', from3: [180, 4, 8], to3: [180, 18, -74], t2: [1178, 712, 68, 42], stream: 'B', el: [920, 2, 13.3] });

    put('UEF-6', { stage: 'distribution', w3: [176, 0, -32, 20, 20, 18], t2: [1095, 768, 152, 115], isEnclosure: true, el: [1005, 11.3, 18] });
    put('FTR-3', { stage: 'distribution', w3: [172, 12, -32, 3.4, 3.2, 5.2], t2: [1104, 802, 62, 28], container: 'UEF-6', el: [1005, 12, 12] });
    put('FTR-4', { stage: 'distribution', w3: [180, 12, -32, 3.4, 3.2, 5.2], t2: [1174, 802, 62, 28], container: 'UEF-6', el: [1005, 12, 12] });
    put('KB-FD-7', { stage: 'distribution', w3: [172, 8, -32, 3.0, 3.0, 3.0], t2: [1104, 840, 62, 28], container: 'UEF-6', el: [1005, 8, 8] });
    put('KB-FD-8', { stage: 'distribution', w3: [180, 8, -32, 3.0, 3.0, 3.0], t2: [1174, 840, 62, 28], container: 'UEF-6', el: [1005, 8, 8] });

    put('UEF-7', { stage: 'distribution', w3: [176, 0, -78, 20, 20, 18], t2: [1095, 898, 152, 88], isEnclosure: true, el: [1105, 2, 18] });
    put('FG-5', { stage: 'distribution', w3: [172, 10, -78, 3.0, 3.0, 3.0], t2: [1104, 932, 62, 28], container: 'UEF-7', el: [1105, 10, 10] });
    put('FG-6', { stage: 'distribution', w3: [180, 10, -78, 3.0, 3.0, 3.0], t2: [1174, 932, 62, 28], container: 'UEF-7', el: [1105, 10, 10] });

    put('EBA-6A', { stage: 'distribution', from3: [172, 4, -84], to3: [-8, 36, -118], t2: [1305, 865, 118, 44], stream: 'A', el: [1120, 2, 34.8] });
    put('EBA-6B', { stage: 'distribution', from3: [180, 4, -84], to3: [8, 36, -118], t2: [1305, 922, 118, 44], stream: 'B', el: [1120, 2, 34.8] });
    put('CV-1', { stage: 'distribution', w3: [120, 12, -96, 4, 4, 4], t2: [1438, 868, 66, 36], el: [1200, 12, 12] });
    put('CV-2', { stage: 'distribution', w3: [120, 12, -104, 4, 4, 4], t2: [1438, 924, 66, 36], el: [1200, 12, 12] });

    // Zone 04: 4 Parallel East-West Stockyards (Y4 z=+112, Y3 z=+64, Y2 z=+16, Y1 z=-32)
    put('Coal Stockpile Yard', { stage: 'stockyard', w3: [0, 0.2, 40, 340, 1, 200], t2: [1310, 155, 420, 30], el: [900, 0, 16] });
    const yards = [
      { idx: 4, z: 112, stack: 'EAC-13', rec: 'EBA-14', ty: 215, uef: 'UEF-8', fg: 'FG-7' },
      { idx: 3, z: 64, stack: 'EAC-11', rec: 'EBA-12', ty: 345, uef: 'UEF-9', fg: 'FG-8' },
      { idx: 2, z: 16, stack: 'EAC-9', rec: 'EBA-10', ty: 475, uef: 'UEF-10', fg: 'FG-9' },
      { idx: 1, z: -32, stack: 'EAC-7', rec: 'EBA-8', ty: 605, uef: 'UEF-11', fg: 'FG-10' }
    ];
    for (const y of yards) {
      put(y.stack, { stage: 'stockyard', from3: [164, 3, y.z - 12], to3: [-160, 3, y.z - 12], t2: [1295, y.ty, 98, 42], el: [900, 1.2, 1.2] });
      put(`EAD-${y.idx}`, { stage: 'stockyard', w3: [48, 0, y.z - 12, 16, 18, 12], t2: [1405, y.ty, 92, 44], el: [940, 0, 16] });
      put(`EAE-${y.idx}`, { stage: 'stockyard', w3: [0, 0, y.z + 2, 265, 14, 24], t2: [1508, y.ty, 96, 44], el: [980, 0, 16] });
      put(`UEB-${y.idx}`, { stage: 'stockyard', w3: [-95, 0, y.z + 2, 74, 18, 30], t2: [1508, y.ty + 48, 96, 30], el: [980, 0, 18] });
      put(`EAF-${y.idx}`, { stage: 'stockyard', w3: [-32, 0, y.z + 2, 18, 22, 34], t2: [1616, y.ty, 92, 44], el: [1010, 0, 22] });
      put(y.rec, { stage: 'stockyard', from3: [160, 2, y.z + 14], to3: [-174, 9, y.z + 14], t2: [1720, y.ty, 98, 42], el: [1050, 0, 8.3] });
      put(`UAX-${y.idx}`, { stage: 'stockyard', w3: [-164, 0, y.z - 12, 10, 8, 8], t2: [1295, y.ty + 48, 66, 26], el: [900, 0, 6] });
      put(`UAX-${y.idx + 4}`, { stage: 'stockyard', w3: [162, 0, y.z + 14, 10, 8, 8], t2: [1720, y.ty + 48, 66, 26], el: [1050, 0, 6] });
    }

    // Zone 05: Western Reclaim Collector Spine (UEF-8..12, EBA-15A/B, EBA-16A/B)
    for (const y of yards) {
      put(y.uef, { stage: 'reclaim', w3: [-185, 0, y.z + 14, 18, 18, 18], t2: [1855, y.ty - 6, 118, 68], isEnclosure: true, el: [1100, 0, 14] });
      put(y.fg, { stage: 'reclaim', w3: [-185, 9, y.z + 14, 3.0, 3.0, 3.0], t2: [1874, y.ty + 18, 78, 30], container: y.uef, el: [1100, 9, 9] });
    }
    put('EBA-15A', { stage: 'reclaim', from3: [-189, 5, 118], to3: [-189, 13, -76], t2: [1995, 310, 112, 46], stream: 'A', el: [1130, 0, 9.3] });
    put('EBA-15B', { stage: 'reclaim', from3: [-181, 5, 118], to3: [-181, 13, -76], t2: [1995, 450, 112, 46], stream: 'B', el: [1130, 0, 9.3] });
    put('UEF-12', { stage: 'reclaim', w3: [-185, 0, -78, 22, 22, 20], t2: [2130, 275, 144, 240], isEnclosure: true, el: [1220, 0, 16] });
    put('AT-3', { stage: 'reclaim', w3: [-189, 10, -56, 5, 4, 4], t2: [2142, 308, 118, 34], container: 'UEF-12', el: [1215, 10, 10] });
    put('AT-4', { stage: 'reclaim', w3: [-181, 10, -56, 5, 4, 4], t2: [2142, 424, 118, 34], container: 'UEF-12', el: [1215, 10, 10] });
    put('FG-11', { stage: 'reclaim', w3: [-189, 10, -78, 3.0, 3.0, 3.0], t2: [2142, 352, 118, 34], container: 'UEF-12', el: [1220, 10, 10] });
    put('FG-12', { stage: 'reclaim', w3: [-181, 10, -78, 3.0, 3.0, 3.0], t2: [2142, 468, 118, 34], container: 'UEF-12', el: [1220, 10, 10] });
    put('EBA-16A', { stage: 'reclaim', from3: [-180, 5, -82], to3: [-12, 36, -118], t2: [2300, 310, 114, 46], stream: 'A', el: [1240, 2, 34.8] });
    put('EBA-16B', { stage: 'reclaim', from3: [-180, 5, -74], to3: [12, 36, -118], t2: [2300, 450, 114, 46], stream: 'B', el: [1240, 2, 34.8] });
    put('CV-3', { stage: 'reclaim', w3: [-110, 18, -96, 4, 4, 4], t2: [2325, 240, 70, 36], el: [1310, 18, 18] });
    put('CV-4', { stage: 'reclaim', w3: [-110, 18, -104, 4, 4, 4], t2: [2325, 520, 70, 36], el: [1310, 18, 18] });

    // Zone 06: Coal Blending Silo House (UEE-2)
    put('Coal Blending Silo House', { stage: 'blending', w3: [0, 0, -118, 34, 42, 28], t2: [2445, 225, 210, 345], isEnclosure: true, el: [1420, 0, 36.6] });
    put('EBB-1', { stage: 'blending', w3: [-8, 12, -118, 12, 24, 12], t2: [2460, 275, 86, 60], container: 'Coal Blending Silo House', el: [1420, 18, 30] });
    put('EBB-2', { stage: 'blending', w3: [8, 12, -118, 12, 24, 12], t2: [2558, 275, 86, 60], container: 'Coal Blending Silo House', el: [1420, 18, 30] });
    put('EBE-CES-1', { stage: 'blending', w3: [-8, 12, -118, 6, 4, 6], t2: [2460, 355, 86, 40], container: 'Coal Blending Silo House', el: [1420, 13.5, 13.5] });
    put('EBE-CES-2', { stage: 'blending', w3: [8, 12, -118, 6, 4, 6], t2: [2558, 355, 86, 40], container: 'Coal Blending Silo House', el: [1420, 13.5, 13.5] });
    put('KF-3', { stage: 'blending', w3: [-8, 9, -118, 4, 3, 10], t2: [2460, 415, 86, 40], container: 'Coal Blending Silo House', el: [1420, 12, 12] });
    put('KF-4', { stage: 'blending', w3: [8, 9, -118, 4, 3, 10], t2: [2558, 415, 86, 40], container: 'Coal Blending Silo House', el: [1420, 12, 12] });
    put('FG-13', { stage: 'blending', w3: [-8, 5, -124, 3, 3, 3], t2: [2460, 475, 86, 34], container: 'Coal Blending Silo House', el: [1420, 8, 8] });
    put('FG-14', { stage: 'blending', w3: [8, 5, -124, 3, 3, 3], t2: [2558, 475, 86, 34], container: 'Coal Blending Silo House', el: [1420, 8, 8] });

    // Zone 07: Secondary Screening & Crushing House (UEE-3)
    put('EBA-17A', { stage: 'crushing', from3: [-8, 5, -128], to3: [-8, 34, -176], t2: [2685, 310, 114, 46], stream: 'A', el: [1470, 2, 34.5] });
    put('EBA-17B', { stage: 'crushing', from3: [8, 5, -128], to3: [8, 34, -176], t2: [2685, 450, 114, 46], stream: 'B', el: [1470, 2, 34.5] });
    put('CV-5', { stage: 'crushing', w3: [-16, 18, -152, 4, 4, 4], t2: [2705, 240, 70, 36], el: [1540, 18, 18] });
    put('CV-6', { stage: 'crushing', w3: [16, 18, -152, 4, 4, 4], t2: [2705, 520, 70, 36], el: [1540, 18, 18] });

    put('UEE-3', { stage: 'crushing', w3: [0, 0, -182, 30, 36, 26], t2: [2830, 215, 224, 380], isEnclosure: true, el: [1610, 0, 34.2] });
    put('FG-15A', { stage: 'crushing', w3: [-8, 29, -182, 3, 3, 3], t2: [2845, 255, 92, 32], container: 'UEE-3', el: [1610, 29, 29] });
    put('FG-15B', { stage: 'crushing', w3: [8, 29, -182, 3, 3, 3], t2: [2950, 255, 92, 32], container: 'UEE-3', el: [1610, 29, 29] });
    put('EBD-5', { stage: 'crushing', w3: [-8, 24, -182, 4.4, 3.6, 7.0], t2: [2845, 308, 92, 38], container: 'UEE-3', el: [1610, 24, 24] });
    put('EBD-6', { stage: 'crushing', w3: [8, 24, -182, 4.4, 3.6, 7.0], t2: [2950, 308, 92, 38], container: 'UEE-3', el: [1610, 24, 24] });
    put('EBC-1', { stage: 'crushing', w3: [-8, 18, -182, 5.2, 4.2, 6.2], t2: [2845, 368, 92, 42], container: 'UEE-3', el: [1610, 18, 18] });
    put('EBC-2', { stage: 'crushing', w3: [8, 18, -182, 5.2, 4.2, 6.2], t2: [2950, 368, 92, 42], container: 'UEE-3', el: [1610, 18, 18] });
    put('KF-1', { stage: 'crushing', w3: [-8, 11, -182, 4.0, 3.0, 12.0], t2: [2845, 430, 92, 38], container: 'UEE-3', el: [1610, 10.9, 10.9] });
    put('KF-2', { stage: 'crushing', w3: [8, 11, -182, 4.0, 3.0, 12.0], t2: [2950, 430, 92, 38], container: 'UEE-3', el: [1610, 10.9, 10.9] });
    put('FG-16', { stage: 'crushing', w3: [0, 5, -188, 3.4, 3.0, 3.4], t2: [2896, 492, 92, 32], container: 'UEE-3', el: [1610, 5, 5] });

    // Zone 08: Bunker-Feed High-Lift Bridge (EBA-18A/B -> UEF-13 -> EBA-19A/B)
    put('EBA-18A', { stage: 'bunkerfeed', from3: [-8, 4, -194], to3: [-8, 52, -264], t2: [3085, 310, 114, 46], stream: 'A', el: [1660, 0, 68.3] });
    put('EBA-18B', { stage: 'bunkerfeed', from3: [8, 4, -194], to3: [8, 52, -264], t2: [3085, 450, 114, 46], stream: 'B', el: [1660, 0, 68.3] });
    put('EAT-3', { stage: 'bunkerfeed', w3: [-14, 24, -228, 4, 3, 4], t2: [3108, 240, 70, 34], el: [1740, 24, 24] });
    put('EAT-4', { stage: 'bunkerfeed', w3: [14, 24, -228, 4, 3, 4], t2: [3108, 520, 70, 34], el: [1740, 24, 24] });
    put('QB-3', { stage: 'bunkerfeed', w3: [-14, 30, -238, 4, 3, 4], t2: [3188, 240, 70, 34], el: [1780, 30, 30] });
    put('QB-4', { stage: 'bunkerfeed', w3: [14, 30, -238, 4, 3, 4], t2: [3188, 520, 70, 34], el: [1780, 30, 30] });

    put('UEF-13', { stage: 'bunkerfeed', w3: [0, 0, -268, 24, 58, 22], t2: [3245, 250, 148, 285], isEnclosure: true, el: [1890, 0, 68.3] });
    put('FG-17', { stage: 'bunkerfeed', w3: [-6, 48, -268, 3.2, 3.0, 3.2], t2: [3260, 305, 118, 36], container: 'UEF-13', el: [1890, 52, 52] });
    put('FG-18', { stage: 'bunkerfeed', w3: [6, 48, -268, 3.2, 3.0, 3.2], t2: [3260, 435, 118, 36], container: 'UEF-13', el: [1890, 52, 52] });
    put('EAU-2', { stage: 'bunkerfeed', w3: [18, 14, -268, 9, 16, 9], t2: [3260, 558, 118, 42], el: [1895, 14, 14] });
    put('UEF-13 Coal Sampling System (EAU-2)', { stage: 'bunkerfeed', w3: [18, 14, -268, 9, 16, 9], t2: [3260, 558, 118, 42], el: [1895, 14, 14] });
    put('SNC-2', { stage: 'bunkerfeed', w3: [-15, 0, -268, 4, 54, 4], t2: [3260, 195, 118, 34], el: [1890, 0, 54] });

    put('EBA-19A', { stage: 'bunkerfeed', from3: [-8, 49.3, -274], to3: [66, 49.3, -315], t2: [3425, 310, 114, 46], stream: 'A', el: [1940, 44.1, 49.3] });
    put('EBA-19B', { stage: 'bunkerfeed', from3: [8, 49.3, -274], to3: [66, 49.3, -322], t2: [3425, 450, 114, 46], stream: 'B', el: [1940, 44.1, 49.3] });

    // Zone 09: Unit-1 & Unit-2 Boiler Coal Bunkers
    put('Unit-1 Coal Bunker Bay', { stage: 'bunkers', w3: [-42, 0, -318, 62, 52, 26], t2: [3575, 185, 250, 210], isEnclosure: true, el: [2080, 0, 49.3] });
    put('Unit-2 Coal Bunker Bay', { stage: 'bunkers', w3: [42, 0, -318, 62, 52, 26], t2: [3575, 420, 250, 210], isEnclosure: true, el: [2080, 0, 49.3] });
    put('TT-1', { stage: 'bunkers', w3: [-54, 49.3, -314, 5, 4, 6], t2: [3590, 218, 70, 30], container: 'Unit-1 Coal Bunker Bay', el: [2090, 49.3, 49.3] });
    put('TT-3', { stage: 'bunkers', w3: [-30, 49.3, -322, 5, 4, 6], t2: [3675, 218, 70, 30], container: 'Unit-1 Coal Bunker Bay', el: [2090, 49.3, 49.3] });
    put('FG-19', { stage: 'bunkers', w3: [-54, 44, -314, 3, 3, 3], t2: [3590, 258, 70, 28], container: 'Unit-1 Coal Bunker Bay', el: [2090, 44, 44] });
    put('FG-21', { stage: 'bunkers', w3: [-30, 44, -322, 3, 3, 3], t2: [3675, 258, 70, 28], container: 'Unit-1 Coal Bunker Bay', el: [2090, 44, 44] });
    put('TT-2', { stage: 'bunkers', w3: [30, 49.3, -314, 5, 4, 6], t2: [3590, 453, 70, 30], container: 'Unit-2 Coal Bunker Bay', el: [2090, 49.3, 49.3] });
    put('TT-4', { stage: 'bunkers', w3: [54, 49.3, -322, 5, 4, 6], t2: [3675, 453, 70, 30], container: 'Unit-2 Coal Bunker Bay', el: [2090, 49.3, 49.3] });
    put('FG-20', { stage: 'bunkers', w3: [30, 44, -314, 3, 3, 3], t2: [3590, 493, 70, 28], container: 'Unit-2 Coal Bunker Bay', el: [2090, 44, 44] });
    put('FG-22', { stage: 'bunkers', w3: [54, 44, -322, 3, 3, 3], t2: [3675, 493, 70, 28], container: 'Unit-2 Coal Bunker Bay', el: [2090, 44, 44] });

    ['A', 'B', 'C', 'D', 'E', 'F'].forEach((let_, i) => {
      const bx1 = -65 + i * 9;
      const bx2 = 19 + i * 9;
      const col = i % 3;
      const row = Math.floor(i / 3);
      put(`Bunker-${let_} of Unit-1`, { stage: 'bunkers', w3: [bx1, 16, -318, 7.5, 24, 14], t2: [3588 + col * 76, 298 + row * 42, 68, 34], container: 'Unit-1 Coal Bunker Bay', el: [2120, 16, 40] });
      put(`Bunker-${let_} of Unit-2`, { stage: 'bunkers', w3: [bx2, 16, -318, 7.5, 24, 14], t2: [3588 + col * 76, 533 + row * 42, 68, 34], container: 'Unit-2 Coal Bunker Bay', el: [2120, 16, 40] });
    });

    // Campus Electrical Switchboards & Utility Houses (cross-discipline anchors)
    put('CHP MCC-1 Building', { stage: 'unloading', w3: [224, 0, 212, 18, 9, 14], t2: [430, 625, 140, 42], netAnchor: 'electrical', el: [480, 0, 9] });
    put('CHP MCC-1 HT Switch Board', { stage: 'unloading', w3: [224, 2, 212, 14, 5, 10], t2: [430, 675, 140, 38], netAnchor: 'electrical', el: [480, 2, 7] });
    put('CHP MCC-1 LT Switch Board', { stage: 'unloading', w3: [224, 2, 224, 14, 5, 8], t2: [580, 675, 140, 38], netAnchor: 'electrical', el: [480, 2, 7] });
    put('CHP MCC-2 Building', { stage: 'crushing', w3: [68, 0, -152, 18, 9, 14], t2: [2760, 625, 140, 42], netAnchor: 'electrical', el: [1560, 0, 9] });
    put('CHP MCC-2 HT Switch Board', { stage: 'crushing', w3: [68, 2, -152, 14, 5, 10], t2: [2760, 675, 140, 38], netAnchor: 'electrical', el: [1560, 2, 7] });
    put('CHP MCC-2 LT Switch Board', { stage: 'crushing', w3: [86, 2, -152, 14, 5, 8], t2: [2910, 675, 140, 38], netAnchor: 'electrical', el: [1560, 2, 7] });
    put('CHP MCC-3 Building', { stage: 'reclaim', w3: [-234, 0, -76, 18, 9, 14], t2: [2110, 625, 140, 42], netAnchor: 'electrical', el: [1220, 0, 9] });
    put('CHP MCC-3 HT Switch Board', { stage: 'reclaim', w3: [-234, 2, -76, 14, 5, 10], t2: [2110, 675, 140, 38], netAnchor: 'electrical', el: [1220, 2, 7] });
    put('CHP MCC-3 LT Switch Board', { stage: 'reclaim', w3: [-234, 2, -62, 14, 5, 8], t2: [2260, 675, 140, 38], netAnchor: 'electrical', el: [1220, 2, 7] });
    put('CHP MCC-4 Building', { stage: 'bunkerfeed', w3: [66, 0, -268, 18, 9, 14], t2: [3245, 625, 140, 42], netAnchor: 'electrical', el: [1890, 0, 9] });
    put('CHP MCC-4 LT Switch Board', { stage: 'bunkerfeed', w3: [66, 2, -268, 14, 5, 10], t2: [3245, 675, 140, 38], netAnchor: 'electrical', el: [1890, 2, 7] });
    put('DFDS System-1', { stage: 'screening', w3: [222, 0, 142, 14, 7, 12], t2: [935, 675, 130, 38], netAnchor: 'utility', el: [640, 0, 7] });
    put('DFDS System-2', { stage: 'crushing', w3: [-68, 0, -162, 14, 7, 12], t2: [2560, 675, 130, 38], netAnchor: 'utility', el: [1560, 0, 7] });
    return A;
  }

  const ANCHORS = buildAnchorSpecs();

  function compileCadIndex(p, evidenceIndex = [], documents = []) {
    const evMap = new Map((evidenceIndex || []).map(e => [e.id, e]));
    const docMap = new Map((documents || []).map(d => [d.id, d]));
    const byEvidenceId = new Map();
    const byDocumentId = new Map();
    const byEntityId = new Map();
    let totalRegions = 0;

    for (const a of p.facts) {
      if (!Array.isArray(a.evidence) || !a.evidence.length) continue;
      for (let idx = 0; idx < a.evidence.length; idx++) {
        const sup = a.evidence[idx];
        const reg = sup?.region;
        if (!Array.isArray(reg) || reg.length !== 4) continue;
        const [x0, y0, x1, y1] = reg;
        if (!(x0 < x1 && y0 < y1)) continue;
        totalRegions++;
        const ev = evMap.get(sup.evidence_id);
        const docId = ev?.document_id || '';
        const doc = docMap.get(docId);
        const item = {
          assertion: a,
          support: sup,
          supportIndex: idx,
          evidenceId: sup.evidence_id,
          documentId: docId,
          docName: doc?.name || 'Source Document',
          page: ev?.page || 1,
          locator: ev?.locator || 'Page 1',
          region: reg,
          entityId: a.canonical_subject,
          entityLabel: p.entities.get(a.canonical_subject)?.label || a.canonical_subject,
          predicate: a.predicate,
          valueText: a.canonical_object ? (p.entities.get(a.canonical_object)?.label || a.canonical_object) : (String(a.value ?? '') + (a.unit ? ' ' + a.unit : ''))
        };
        if (!byEvidenceId.has(sup.evidence_id)) byEvidenceId.set(sup.evidence_id, []);
        byEvidenceId.get(sup.evidence_id).push(item);
        if (docId) {
          if (!byDocumentId.has(docId)) byDocumentId.set(docId, []);
          byDocumentId.get(docId).push(item);
        }
        if (!byEntityId.has(a.canonical_subject)) byEntityId.set(a.canonical_subject, []);
        byEntityId.get(a.canonical_subject).push(item);
      }
    }
    const sortByTightBox = list => list.sort((a, b) => {
      const aAudit = /release certificate|audit/i.test(a.entityLabel) ? 1 : 0;
      const bAudit = /release certificate|audit/i.test(b.entityLabel) ? 1 : 0;
      if (aAudit !== bAudit) return aAudit - bAudit;
      const areaA = (a.region[2] - a.region[0]) * (a.region[3] - a.region[1]);
      const areaB = (b.region[2] - b.region[0]) * (b.region[3] - b.region[1]);
      return areaA - areaB;
    });
    for (const list of byEvidenceId.values()) sortByTightBox(list);
    for (const list of byDocumentId.values()) sortByTightBox(list);
    for (const list of byEntityId.values()) sortByTightBox(list);

    return { byEvidenceId, byDocumentId, byEntityId, totalRegions };
  }

  function compile(model, opts = {}) {
    const { PE, PSM } = getDeps(opts);
    if (!model) return null;
    const cached = _cache.get(model);
    if (cached && (!opts.evidenceIndex || cached._evLen === opts.evidenceIndex.length)) {
      return cached;
    }

    const p = opts.projection || PE.build(model);
    const placements = new Map();
    const byKind = new Map();
    const conflictsByEntity = new Map();
    for (const c of (model.conflicts || [])) {
      conflictsByEntity.set(c.subject, (conflictsByEntity.get(c.subject) || 0) + 1);
    }

    const eventsByEntity = new Map();
    for (const ev of (opts.events || [])) {
      if (ev.canonical_equipment) {
        if (!eventsByEntity.has(ev.canonical_equipment)) eventsByEntity.set(ev.canonical_equipment, []);
        eventsByEntity.get(ev.canonical_equipment).push(ev);
      }
    }

    // 1. Place all anchored entities first
    const allEntities = [...p.entities.values()].filter(e => !p.refs.has(e.id) && e.category !== 'document');
    for (const e of allEntities) {
      const anc = ANCHORS[e.label.toUpperCase().trim()];
      if (!anc) continue;
      const k = PSM.kind(p, e.id);
      const kpi = extractKpi(p, e.id);
      let world3d;
      if (anc.from3 && anc.to3) {
        const mx = (anc.from3[0] + anc.to3[0]) / 2;
        const my = (anc.from3[1] + anc.to3[1]) / 2;
        const mz = (anc.from3[2] + anc.to3[2]) / 2;
        const dx = anc.to3[0] - anc.from3[0];
        const dy = anc.to3[1] - anc.from3[1];
        const dz = anc.to3[2] - anc.from3[2];
        const span = Math.max(8, Math.hypot(dx, dy, dz));
        world3d = {
          mode: 'conveyor',
          from: anc.from3,
          to: anc.to3,
          x: mx, y: my, z: mz,
          w: 4.2, h: Math.max(4, Math.abs(dy) + 4), d: span,
          rotY: Math.atan2(dx, dz)
        };
      } else {
        const [x, y, z, w, h, d] = anc.w3;
        world3d = { mode: 'volume', x, y, z, w, h, d, rotY: 0 };
      }

      const stageId = anc.stage || [...(p.memberships.get(e.id) || [])][0] || 'unloading';
      const item = {
        id: e.id,
        label: e.label,
        commonName: PE.commonName(p, e.id) || '',
        kind: k,
        stageId,
        isPrimary: PE.isPrimaryEquipment(p, e.id),
        isEnclosure: Boolean(anc.isEnclosure),
        containerLabel: anc.container || null,
        stream: anc.stream || (/A$/i.test(e.label) ? 'A' : /B$/i.test(e.label) ? 'B' : null),
        netAnchor: anc.netAnchor || null,
        world3d,
        transit2d: { x: anc.t2[0], y: anc.t2[1], w: anc.t2[2], h: anc.t2[3] },
        elevation2d: { chainageM: anc.el[0], elevStart: anc.el[1], elevEnd: anc.el[2] },
        kpi,
        conflictCount: conflictsByEntity.get(e.id) || 0,
        eventCount: (eventsByEntity.get(e.id) || []).length
      };
      placements.set(e.id, item);
      if (!byKind.has(k)) byKind.set(k, []);
      byKind.get(k).push(item);
    }

    // 2. Host-resolution helper maps every child/auxiliary entity to its placed campus landmark ancestor
    const hostCache = new Map();
    const byLabelUpper = new Map([...placements.values()].map(pl => [pl.label.toUpperCase(), pl]));
    const resolveHostPlacement = (entityId) => {
      if (placements.has(entityId)) return placements.get(entityId);
      if (hostCache.has(entityId)) return hostCache.get(entityId);
      const queue = [entityId];
      const seen = new Set([entityId]);
      while (queue.length) {
        const cur = queue.shift();
        const preds = [
          ...(p.outgoing.get(cur) || []).filter(a => a.predicate === 'located_at' && a.canonical_object).map(a => a.canonical_object),
          ...PSM.closestParents(p, cur)
        ];
        for (const pid of preds) {
          if (placements.has(pid)) {
            const res = placements.get(pid);
            hostCache.set(entityId, res);
            return res;
          }
          if (!seen.has(pid)) {
            seen.add(pid);
            queue.push(pid);
          }
        }
      }
      hostCache.set(entityId, null);
      return null;
    };

    const resolveParentEnclosure = (entityId) => {
      if (!entityId) return null;
      const direct = placements.get(entityId);
      if (direct?.isEnclosure) return direct;
      if (direct?.containerLabel) {
        const enc = byLabelUpper.get(direct.containerLabel.toUpperCase());
        if (enc?.isEnclosure) return enc;
      }
      const host = resolveHostPlacement(entityId);
      if (host?.isEnclosure) return host;
      if (host?.containerLabel) {
        const enc = byLabelUpper.get(host.containerLabel.toUpperCase());
        if (enc?.isEnclosure) return enc;
      }
      const queue = [entityId];
      const seen = new Set([entityId]);
      while (queue.length) {
        const cur = queue.shift();
        const preds = [
          ...(p.outgoing.get(cur) || []).filter(a => a.predicate === 'located_at' && a.canonical_object).map(a => a.canonical_object),
          ...PSM.closestParents(p, cur)
        ];
        for (const pid of preds) {
          const pl = placements.get(pid);
          if (pl?.isEnclosure) return pl;
          if (pl?.containerLabel) {
            const enc = byLabelUpper.get(pl.containerLabel.toUpperCase());
            if (enc?.isEnclosure) return enc;
          }
          if (!seen.has(pid)) { seen.add(pid); queue.push(pid); }
        }
      }
      return null;
    };

    // 4. Build Campus-Level Multi-Discipline Network Edges between placed entities
    const campusEdges = [];
    const seenEdgeKey = new Set();
    for (const a of p.networks) {
      const net = a.context?.network || 'material';
      const uItem = resolveHostPlacement(a.canonical_subject);
      const vItem = resolveHostPlacement(a.canonical_object);
      if (!uItem || !vItem || uItem.id === vItem.id) continue;
      const ek = `${uItem.id}>${vItem.id}|${net}`;
      if (seenEdgeKey.has(ek)) continue;
      seenEdgeKey.add(ek);
      campusEdges.push({
        id: a.id,
        from: uItem.id,
        to: vItem.id,
        network: net,
        predicate: a.predicate,
        condition: a.context?.condition || '',
        fact: a
      });
    }

    // 5. Outliner zone tree
    const zones = p.stages.map(st => {
      const items = [...placements.values()]
        .filter(item => item.stageId === st.id && !item.containerLabel)
        .sort((a, b) => natCmp(a.label, b.label));
      return {
        id: st.id,
        number: st.number,
        title: st.title,
        short: st.short,
        description: st.description,
        items
      };
    });

    const cadIndex = compileCadIndex(p, opts.evidenceIndex, opts.documents);

    const world = {
      version: model.version,
      p,
      PSM,
      PE,
      placements,
      campusEdges,
      zones,
      cadIndex,
      resolveHostPlacement,
      resolveParentEnclosure,
      _evLen: (opts.evidenceIndex || []).length
    };
    _cache.set(model, world);
    return world;
  }

  // Gravity-aligned 3D interior layout for multi-deck buildings & articulated machines
  function compileInterior(world, entityId, kin = {}) {
    if (!world || !entityId) return null;
    const { p, PSM, PE } = world;
    const e = p.entities.get(entityId);
    if (!e) return null;
    const k = PSM.kind(p, entityId);
    const place = world.resolveHostPlacement(entityId);
    const base = place ? place.world3d : { x: 0, y: 0, z: 0, w: 20, h: 20, d: 20 };

    const items = [];
    const chutes = [];
    const decks = [];
    const asmNodes = p.assembly(entityId);
    const asmIds = asmNodes._ids || new Set(asmNodes.map(n => n.id));
    const located = (p.incoming.get(entityId) || [])
      .filter(a => a.predicate === 'located_at' && !asmIds.has(a.canonical_subject) && !p.refs.has(a.canonical_subject))
      .map(a => a.canonical_subject);
    const children = [...new Set([...asmNodes.slice(1).map(n => n.id), ...located])];

    const pushBox = (id, label, net, x, y, z, sx, sy, sz, shape = 'box', spec = '') => {
      items.push({ id, label, network: net, x, y, z, sx, sy, sz, shape, spec });
    };

    if (k === 'silo-house') {
      const cols = PSM.siloColumns(p, entityId);
      decks.push(
        { label: 'EL +36.6 m · Silo Roof & Tripper Deck', y: 36.6, w: 32, d: 24 },
        { label: 'EL +18.0 m · Mass-Flow Silo Hoppers', y: 18.0, w: 32, d: 24 },
        { label: 'EL +13.5 m · Rotary Plow Extractors', y: 13.5, w: 32, d: 24 },
        { label: 'EL +10.5 m · Belt Feeders & Gates', y: 10.5, w: 32, d: 24 }
      );
      cols.forEach((col, i) => {
        const cx = (i - (cols.length - 1) / 2) * 14;
        pushBox(col.vessel, p.entities.get(col.vessel)?.label || `EBB-${i + 1}`, 'material', cx, 27, 0, 10.5, 18, 10.5, 'cylinder', '3,000 t RCC Silo Shell');
        col.extractors.forEach(ex => {
          pushBox(ex, p.entities.get(ex)?.label || ex, 'mechanical', cx, 13.5, 0, 5.5, 2.6, 5.5, 'cylinder', 'Ø4,000 mm Rotary Plow Extractor');
          chutes.push({ from: [cx, 18, 0], to: [cx, 13.5, 0] });
        });
        col.feeders.forEach(fd => {
          pushBox(fd, p.entities.get(fd)?.label || fd, 'material', cx, 10.8, 0, 4.2, 2.2, 9.5, 'box', '8.0 m Silo Extraction Belt Feeder');
          chutes.push({ from: [cx, 13.5, 0], to: [cx, 10.8, 0] });
        });
        col.gates.forEach(gt => {
          pushBox(gt, p.entities.get(gt)?.label || gt, 'control', cx, 6.2, -5.5, 3.0, 2.6, 3.0, 'box', 'Motorized Flap Diverter Gate');
          chutes.push({ from: [cx, 10.8, -4.5], to: [cx, 6.2, -5.5] });
        });
      });
    } else if (k === 'crusher-house') {
      const cols = PSM.crusherColumns(p, entityId);
      decks.push(
        { label: 'EL +29.5 m · Inlet Diverters FG-15A/B', y: 29.5, w: 28, d: 22 },
        { label: 'EL +24.0 m · Secondary Grizzly Screens EBD-5/6', y: 24.0, w: 28, d: 22 },
        { label: 'EL +18.0 m · Ring Granulators EBC-1/2', y: 18.0, w: 28, d: 22 },
        { label: 'EL +10.9 m · Collector Belt Feeders KF-1/2', y: 10.9, w: 28, d: 22 }
      );
      cols.forEach((col, i) => {
        const cx = (i - (cols.length - 1) / 2) * 12;
        col.inletGates.forEach(g => pushBox(g, p.entities.get(g)?.label || g, 'control', cx, 29.5, 2, 3.0, 2.8, 3.0, 'box', 'Bypass / Screen Selector Gate'));
        col.screens.forEach(sc => {
          pushBox(sc, p.entities.get(sc)?.label || sc, 'material', cx, 24.0, 0, 4.2, 3.0, 7.0, 'box', '2,400×6,000 mm Grizzly Screen (20 mm cut)');
          chutes.push({ from: [cx, 29.5, 2], to: [cx, 24.0, 0] });
        });
        pushBox(col.crusher, p.entities.get(col.crusher)?.label || col.crusher, 'mechanical', cx, 18.0, -1, 5.2, 4.2, 5.8, 'cylinder', 'L&T 1019U Ring Granulator (750 kW)');
        chutes.push({ from: [cx, 24.0, 0], to: [cx, 18.0, -1] });
        col.feeders.forEach(fd => {
          pushBox(fd, p.entities.get(fd)?.label || fd, 'material', cx, 10.9, 0, 3.8, 2.2, 12.0, 'box', '17.0 m 3-Inlet Collector Belt Feeder');
          chutes.push({ from: [cx, 18.0, -1], to: [cx, 10.9, 0] });
        });
        col.outletGates.forEach(og => {
          pushBox(og, p.entities.get(og)?.label || og, 'control', cx, 5.5, -6, 3.0, 2.8, 3.0, 'box', 'Outlet Selector Flap Gate');
          chutes.push({ from: [cx, 10.9, -5.5], to: [cx, 5.5, -6] });
        });
      });
    } else if (k === 'screenhouse') {
      decks.push(
        { label: 'EL +23.5 m · Head Pulleys & Drive Deck', y: 23.5, w: 26, d: 22 },
        { label: 'EL +17.0 m · Rod & Bypass Gates', y: 17.0, w: 26, d: 22 },
        { label: 'EL +11.2 m · Primary Grizzly Screens EBD-1..4', y: 11.2, w: 26, d: 22 },
        { label: 'EL +6.5 m · Oversize Reject Bins', y: 6.5, w: 26, d: 22 }
      );
      const rg = children.filter(cid => /KB-RG/i.test(p.entities.get(cid)?.label || '')).sort((a, b) => natCmp(p.entities.get(a).label, p.entities.get(b).label));
      const rpg = children.filter(cid => /KB-RPG/i.test(p.entities.get(cid)?.label || '')).sort((a, b) => natCmp(p.entities.get(a).label, p.entities.get(b).label));
      const scr = children.filter(cid => /EBD-[1-4]/i.test(p.entities.get(cid)?.label || '')).sort((a, b) => natCmp(p.entities.get(a).label, p.entities.get(b).label));
      for (let i = 0; i < 4; i++) {
        const cx = -9 + i * 6;
        if (rg[i]) pushBox(rg[i], p.entities.get(rg[i]).label, 'control', cx, 19.0, 0, 3.2, 2.2, 3.2, 'box', 'Rod Gate');
        if (rpg[i]) pushBox(rpg[i], p.entities.get(rpg[i]).label, 'control', cx, 15.5, 0, 3.2, 2.4, 3.2, 'box', 'Rack & Pinion Bypass Gate');
        if (scr[i]) {
          pushBox(scr[i], p.entities.get(scr[i]).label, 'material', cx, 11.2, 0, 4.2, 3.0, 7.0, 'box', '2,700×7,000 mm Primary Screen (100 mm cut)');
          chutes.push({ from: [cx, 19.0, 0], to: [cx, 11.2, 0] });
        }
      }
    } else if (k === 'bunker-bay') {
      decks.push(
        { label: 'EL +49.3 m · Tripper Gallery & Dust Extraction', y: 49.3, w: base.w || 60, d: base.d || 24 },
        { label: 'EL +42.0 m · Diverter Gates & Sealing Belt', y: 42.0, w: base.w || 60, d: base.d || 24 },
        { label: 'EL +16.0 m · Mill Feeder Discharge Deck', y: 16.0, w: base.w || 60, d: base.d || 24 }
      );
      const bunkers = children
        .filter(cid => PSM.kind(p, cid) === 'bunker' || /^bunker-[a-f]/i.test(p.entities.get(cid)?.label || ''))
        .sort((a, b) => natCmp(p.entities.get(a).label, p.entities.get(b).label));
      const trippers = children
        .filter(cid => PSM.kind(p, cid) === 'tripper' || /^tt-/i.test(p.entities.get(cid)?.label || ''))
        .sort((a, b) => natCmp(p.entities.get(a).label, p.entities.get(b).label));
      const gates = children
        .filter(cid => PSM.kind(p, cid) === 'gate' || /^fg-/i.test(p.entities.get(cid)?.label || ''))
        .sort((a, b) => natCmp(p.entities.get(a).label, p.entities.get(b).label));

      bunkers.forEach((cid, i) => {
        const cx = (i - (bunkers.length - 1) / 2) * 9.0;
        pushBox(cid, p.entities.get(cid).label, 'material', cx, 28, 0, 7.2, 22, 7.2, 'cylinder', '926.25 m³ Raw Coal Bunker');
      });
      trippers.forEach((cid, i) => {
        const cx = (i - (trippers.length - 1) / 2) * 22;
        const cz = i % 2 === 0 ? -4.5 : 4.5;
        pushBox(cid, p.entities.get(cid).label, 'mechanical', cx, 49.3, cz, 5.2, 3.8, 5.6, 'box', 'Motorized S-Wrap Travelling Tripper');
      });
      gates.forEach((cid, i) => {
        const cx = (i - (gates.length - 1) / 2) * 22;
        const cz = i % 2 === 0 ? -4.5 : 4.5;
        pushBox(cid, p.entities.get(cid).label, 'control', cx, 43.2, cz, 3.0, 2.8, 3.0, 'box', 'Tripper Discharge Diverter Gate');
        chutes.push({ from: [cx, 49.0, cz], to: [cx, 43.2, cz] });
      });
      const placedIds = new Set(items.map(it => it.id));
      const aux = children.filter(cid => !placedIds.has(cid) && PE.isPrimaryEquipment(p, cid)).slice(0, 4);
      aux.forEach((cid, idx) => {
        const ck = PSM.kind(p, cid);
        const cx = -24 + idx * 16;
        pushBox(cid, p.entities.get(cid)?.label || cid, ck === 'de-house' || ck === 'spray-system' ? 'utility' : 'mechanical', cx, 49.8, 8.2, 4.2, 3.4, 3.8, 'box', ck);
      });
    } else if (k === 'transfer') {
      const topY = Math.max(18.0, (base.h || 20) * 0.85);
      const nDecks = topY > 30 ? 4 : 3;
      for (let d = 0; d < nDecks; d++) {
        const dy = Math.round(((d + 1) / nDecks) * topY * 10) / 10;
        decks.push({ label: `EL +${dy} m · Deck ${d + 1}`, y: dy, w: base.w || 20, d: base.d || 18 });
      }
      const cols = PSM.transferColumns(p, entityId);
      if (cols.length) {
        cols.forEach((col, i) => {
          const cx = (i - (cols.length - 1) / 2) * 6.5;
          pushBox(col.gate, p.entities.get(col.gate)?.label || col.gate, 'control', cx, topY * 0.55, 0, 3.4, 3.2, 3.4, 'box', 'Motorized Flap Gate / Flow Divider');
          chutes.push({ from: [cx, topY * 0.86, 3], to: [cx, topY * 0.55, 0] });
          chutes.push({ from: [cx, topY * 0.55, 0], to: [cx, topY * 0.25, -3] });
        });
      }
      const placedIds = new Set(items.map(it => it.id));
      const rem = children.filter(cid => !placedIds.has(cid) && (PE.isPrimaryEquipment(p, cid) || /^(FTR-|AT-|EAT-|QB-|FG-|KB-FD-|EAU-|SNC-)/i.test(p.entities.get(cid)?.label || ''))).slice(0, 14);
      rem.forEach((cid, idx) => {
        const lbl = p.entities.get(cid)?.label || cid;
        const ck = PSM.kind(p, cid);
        const cx = ((idx % 3) - 1) * 5.6;
        const cz = (Math.floor(idx / 3) - 1) * 4.5;
        const cy = ck === 'tripper' || ck === 'electromagnet' ? topY * 0.78 : ck === 'gate' ? topY * 0.52 : topY * 0.28;
        const net = ck === 'gate' ? 'control' : (ck === 'electromagnet' || ck === 'detector' || ck === 'weigher') ? 'electrical' : (ck === 'spray-system' || ck === 'de-house') ? 'utility' : 'mechanical';
        pushBox(cid, lbl, net, cx, cy, cz, 3.2, 2.8, 3.2, 'box', ck);
      });
    } else {
      // Articulated single machine / sub-assembly interior
      const subs = children.slice(0, 10);
      subs.forEach((cid, i) => {
        const lbl = p.entities.get(cid)?.label || cid;
        const ck = PSM.kind(p, cid);
        const cx = ((i % 4) - 1.5) * 3.8;
        const cz = (Math.floor(i / 4) - 0.5) * 3.6;
        const net = ['motor', 'switchboard', 'panel'].includes(ck) ? 'electrical' : ['spray', 'pump', 'tank', 'lubrication', 'hydraulic'].includes(ck) ? 'utility' : 'mechanical';
        pushBox(cid, lbl, net, cx, 2.2, cz, 2.6, 2.2, 2.6, ['motor', 'gearbox', 'coupling', 'pulley', 'silo'].includes(ck) ? 'cylinder' : 'box', ck);
      });
    }

    return {
      entityId,
      label: e.label,
      kind: k,
      base,
      decks,
      items,
      chutes,
      kin
    };
  }

  // Dual-Stream Concurrent Coal Flow & Contention Solver
  const STREAM_PRESETS = {
    jetty_y3: { label: 'Jetty SUL-1 → Yard-3 (EAC-11 / EAD-3)', start: 'Coal Ship Unloader-1', target: 'EAE-3', via: ['EAC-1A', 'UEF-1', 'EAC-2A', 'UEE-1', 'EAC-3A', 'UEF-3', 'EAC-4A', 'UEF-4', 'EAC-11', 'EAD-3'] },
    jetty_y4: { label: 'Jetty SUL-2 → Yard-4 (EAC-13 / EAD-4)', start: 'Coal Ship Unloader-2', target: 'EAE-4', via: ['EAC-1B', 'UEF-1', 'EAC-2B', 'UEE-1', 'EAC-3B', 'UEF-3', 'EAC-13', 'EAD-4'] },
    jetty_silos_b1: { label: 'Jetty SUL-1 → Silos → Unit-1 Bunkers', start: 'Coal Ship Unloader-1', target: 'Unit-1 Coal Bunker Bay', via: ['EAC-1A', 'EAC-2A', 'EAC-3A', 'EAC-4A', 'EAC-5A', 'EBA-6A', 'Coal Blending Silo House', 'EBA-17A', 'UEE-3', 'EBA-18A', 'EBA-19A'] },
    reclaim_y1_b2: { label: 'Yard-1 Reclaim → Silos → Unit-2 Bunkers', start: 'EAF-1', target: 'Unit-2 Coal Bunker Bay', via: ['EBA-8', 'UEF-11', 'EBA-15B', 'UEF-12', 'EBA-16B', 'Coal Blending Silo House', 'EBA-17B', 'UEE-3', 'EBA-18B', 'EBA-19B'] },
    reclaim_y2_b1: { label: 'Yard-2 Reclaim → Silos → Unit-1 Bunkers', start: 'EAF-2', target: 'Unit-1 Coal Bunker Bay', via: ['EBA-10', 'UEF-10', 'EBA-15A', 'UEF-12', 'EBA-16A', 'Coal Blending Silo House', 'EBA-17A', 'UEE-3', 'EBA-18A', 'EBA-19A'] },
    silo_to_b2: { label: 'Blending Silos → Crusher → Unit-2 Bunkers', start: 'Coal Blending Silo House', target: 'Unit-2 Coal Bunker Bay', via: ['EBA-17B', 'UEE-3', 'EBA-18B', 'EBA-19B'] }
  };

  function traceSingleStream(world, presetKey, gateOverrides = {}) {
    const preset = STREAM_PRESETS[presetKey];
    if (!preset) return { nodes: new Set(), edges: new Set(), pathLabels: [], tph: 0, bottleneck: '—', kw: 0 };
    const { p, placements, resolveHostPlacement } = world;
    const byLabel = new Map([...p.entities.values()].filter(e => !p.refs.has(e.id)).map(e => [e.label.toUpperCase(), e.id]));
    const startId = byLabel.get(preset.start.toUpperCase());
    const targetId = byLabel.get(preset.target.toUpperCase());
    if (!startId || !targetId) return { nodes: new Set(), edges: new Set(), pathLabels: [], tph: 0, bottleneck: '—', kw: 0 };

    // Build directed adjacency on host placements over material edges, honoring via hints & gate overrides
    const viaSet = new Set(preset.via.map(l => byLabel.get(l.toUpperCase())).filter(Boolean));
    const activeNodes = new Set();
    const activeEdges = new Set();

    // Shortest weighted path over campus material edges preferring preset.via members
    const adj = new Map();
    for (const a of p.material) {
      const u = resolveHostPlacement(a.canonical_subject)?.id;
      const v = resolveHostPlacement(a.canonical_object)?.id;
      if (!u || !v || u === v) continue;
      // Check optional gate override
      const uLbl = p.entities.get(u)?.label || '';
      const vLbl = p.entities.get(v)?.label || '';
      if (gateOverrides[uLbl] && gateOverrides[uLbl] !== vLbl) continue;
      if (!adj.has(u)) adj.set(u, []);
      adj.get(u).push({ to: v, fact: a });
    }

    const startHost = resolveHostPlacement(startId)?.id || startId;
    const targetHost = resolveHostPlacement(targetId)?.id || targetId;

    // Dijkstra favoring preset.via waypoints
    const dist = new Map([[startHost, 0]]);
    const prev = new Map();
    const visited = new Set();
    const pq = [[0, startHost]];

    while (pq.length) {
      pq.sort((a, b) => a[0] - b[0]);
      const [d, u] = pq.shift();
      if (visited.has(u)) continue;
      visited.add(u);
      if (u === targetHost) break;
      for (const edge of (adj.get(u) || [])) {
        const w = viaSet.has(edge.to) ? 1 : 25;
        const nd = d + w;
        if (nd < (dist.get(edge.to) ?? Infinity)) {
          dist.set(edge.to, nd);
          prev.set(edge.to, { from: u, fact: edge.fact });
          pq.push([nd, edge.to]);
        }
      }
    }

    const chain = [];
    if (prev.has(targetHost) || startHost === targetHost) {
      let cur = targetHost;
      while (cur) {
        chain.unshift(cur);
        activeNodes.add(cur);
        const step = prev.get(cur);
        if (!step) break;
        activeEdges.add(`${step.from}>${cur}|material`);
        cur = step.from;
      }
    } else {
      // Fallback directly from preset.via if graph link passes through unplaced intermediate chute
      for (const id of [startHost, ...viaSet, targetHost]) {
        if (placements.has(id)) {
          chain.push(id);
          activeNodes.add(id);
        }
      }
      for (let i = 0; i < chain.length - 1; i++) activeEdges.add(`${chain[i]}>${chain[i + 1]}|material`);
    }

    // Compute TPH bottleneck & total connected motor kW
    let minTph = Infinity;
    let bottleneck = '—';
    let totalKw = 0;
    for (const nid of activeNodes) {
      const pl = placements.get(nid);
      if (!pl) continue;
      if (pl.kpi.kw) totalKw += pl.kpi.kw;
      if (pl.kpi.tph && pl.kpi.tph >= 400 && pl.kpi.tph < minTph) {
        minTph = pl.kpi.tph;
        bottleneck = `${pl.label} (${pl.kpi.tph} t/h)`;
      }
    }
    return {
      presetKey,
      label: preset.label,
      nodes: activeNodes,
      edges: activeEdges,
      pathLabels: chain.map(id => p.entities.get(id)?.label || id),
      tph: Number.isFinite(minTph) ? minTph : 0,
      bottleneck,
      kw: Math.round(totalKw)
    };
  }

  function solveDualStreams(world, cfg = {}) {
    const aKey = cfg.streamA || 'jetty_y3';
    const bKey = cfg.streamB || 'reclaim_y1_b2';
    const streamA = aKey === 'off' ? { nodes: new Set(), edges: new Set(), pathLabels: [], tph: 0, bottleneck: 'Off', kw: 0 } : traceSingleStream(world, aKey, cfg.gatesA);
    const streamB = bKey === 'off' ? { nodes: new Set(), edges: new Set(), pathLabels: [], tph: 0, bottleneck: 'Off', kw: 0 } : traceSingleStream(world, bKey, cfg.gatesB);
    const contentions = new Set();
    for (const id of streamA.nodes) {
      if (streamB.nodes.has(id)) contentions.add(id);
    }
    return {
      streamA,
      streamB,
      contentions,
      totalTph: (streamA.tph || 0) + (streamB.tph || 0),
      totalKw: (streamA.kw || 0) + (streamB.kw || 0)
    };
  }

  // Cross-Discipline Blast Radius Solver (Electrical / Control / Utility -> Coal Impact)
  function solveBlastRadius(world, originId, opts = {}) {
    if (!world || !originId) return null;
    const { p, resolveHostPlacement } = world;
    const maxHops = Math.max(1, Math.min(6, Number(opts.maxHops) || 3));
    const direction = opts.direction || 'downstream';
    const nets = opts.networks instanceof Set && opts.networks.size
      ? opts.networks
      : new Set(['electrical', 'control', 'utility', 'mechanical', 'material']);

    // Expand start set with all owned sub-components (e.g. selecting a switchboard includes its bus sections & feeder cubicles)
    const asm = p.assembly(originId);
    const startIds = asm.length ? asm.map(n => n.id) : [originId];
    const visitedNodes = new Map();
    const visitedHosts = new Map();
    const touchedEdges = [];
    const hostEdges = new Set();
    const queue = [];

    for (const sid of startIds) {
      visitedNodes.set(sid, 0);
      queue.push({ id: sid, hop: 0 });
      const h = resolveHostPlacement(sid);
      if (h && !visitedHosts.has(h.id)) visitedHosts.set(h.id, 0);
    }

    for (let qi = 0; qi < queue.length; qi++) {
      const { id, hop } = queue[qi];
      if (hop >= maxHops) continue;
      const out = direction === 'upstream' ? [] : (p.outgoing.get(id) || []);
      const inc = direction === 'downstream' ? [] : (p.incoming.get(id) || []);

      const stepEdge = (a, nextId) => {
        if (!nextId || !a.context?.network) return;
        if (!nets.has(a.context.network)) return;
        if (a.context.kind !== 'connection' || a.origin === 'inferred') return;
        touchedEdges.push(a);
        const uh = resolveHostPlacement(a.canonical_subject);
        const vh = resolveHostPlacement(a.canonical_object);
        if (uh && vh && uh.id !== vh.id) hostEdges.add(`${uh.id}>${vh.id}|${a.context.network}`);
        // Also step from nextId up to its owning primary equipment so downstream motor/gate impact illuminates the machine
        const parentIds = world.PSM.closestParents(p, nextId);
        const nextList = [nextId, ...parentIds];
        for (const nid of nextList) {
          if (!visitedNodes.has(nid)) {
            visitedNodes.set(nid, hop + 1);
            queue.push({ id: nid, hop: hop + 1 });
          }
          const h = resolveHostPlacement(nid);
          if (h && !visitedHosts.has(h.id)) visitedHosts.set(h.id, hop + 1);
        }
      };

      for (const a of out) stepEdge(a, a.canonical_object);
      for (const a of inc) stepEdge(a, a.canonical_subject);
    }

    const impactedEquipment = [...visitedHosts.entries()]
      .filter(([id]) => id !== originId)
      .map(([id, hop]) => ({ id, hop, item: world.placements.get(id) }))
      .filter(x => x.item)
      .sort((a, b) => a.hop - b.hop || natCmp(a.item.label, b.item.label));

    const impactedA = impactedEquipment.filter(x => x.item.stream === 'A').length;
    const impactedB = impactedEquipment.filter(x => x.item.stream === 'B').length;
    return {
      originId,
      originLabel: p.entities.get(originId)?.label || originId,
      visitedNodes,
      visitedHosts,
      hostEdges,
      touchedEdges,
      impactedEquipment,
      summary: {
        totalHosts: impactedEquipment.length,
        impactedA,
        impactedB,
        survivesStream: impactedA === 0 ? 'Stream A unaffected' : impactedB === 0 ? 'Stream B unaffected' : 'Both A & B impacted'
      }
    };
  }

  // Structured Sub-Assembly & Located Equipment Breakdown (used by Outliner Tree, Inspector Parts Tab & 3D Breakdown)
  function classifySubsystem(kind, label) {
    const k = String(kind || '').toLowerCase();
    const l = String(label || '').toLowerCase();
    if (['motor', 'switchboard', 'panel', 'cable-reel', 'electromagnet', 'detector'].includes(k) || /\bmcc\b|vcb|switchboard|motor|feeder cubicle|busbar|cable reel/i.test(l)) return 'electrical';
    if (['sensor', 'level-sensor', 'protection', 'weigher', 'radiation-source', 'cabin', 'marker'].includes(k) || /switch|sensor|trip|interlock|relay|alarm|gauge|transmitter|cabin|plc|weigher|analyzer/i.test(l)) return 'control';
    if (['spray-system', 'spray', 'water', 'de-house', 'de-stream', 'lubrication', 'hydraulic', 'pump', 'compressor', 'dryer', 'receiver', 'filter', 'tank', 'cooler', 'valve', 'pipe', 'hose-reel', 'distributor-block', 'grease-pump', 'fan', 'airlock', 'cyclone', 'duct'].includes(k) || /dfds|spds|pwds|dust|lube|lubricat|grease|hydraulic|pump|water|air|oil cooler|filter|tank|spray|nozzle/i.test(l)) return 'utility';
    if (['conveyor', 'feeder', 'belt', 'chute', 'gate', 'rack-pinion', 'needle-rods', 'silo', 'bunker', 'screen', 'screen-plate', 'tripper', 'grab', 'sampler', 'sampler-system', 'collector', 'screw-conveyor', 'pile', 'scraper', 'blade', 'idler'].includes(k) || /belt|chute|hopper|gate|silo|bunker|screen|tripper|grab|sampler|idler|skirtboard|scraper/i.test(l)) return 'material';
    return 'mechanical';
  }

  function filterRoots(p, ids) {
    if (ids.length <= 1) return ids.slice();
    const set = new Set(ids);
    const nonRoots = new Set();
    for (const other of ids) {
      if (!(p.children.get(other)?.length)) continue;
      const asm = p.assembly(other);
      for (let j = 1; j < asm.length; j++) {
        const desc = asm[j].id;
        if (desc !== other && set.has(desc)) {
          const descAsm = p.assembly(desc);
          const descHasOther = descAsm._ids ? descAsm._ids.has(other) : descAsm.slice(1).some(n => n.id === other);
          if (!descHasOther) nonRoots.add(desc);
        }
      }
    }
    return ids.filter(id => set.has(id) && !nonRoots.has(id));
  }

  function getDirectBreakdownChildren(world, entityId) {
    if (!world || !entityId) return { owned: [], located: [], all: [] };
    const { p, PSM, PE } = world;
    const rawOwned = [...new Set((p.children.get(entityId) || []).map(a => a.canonical_subject))]
      .filter(cid => cid !== entityId && p.entities.has(cid) && !p.refs.has(cid));
    const ownedRoots = filterRoots(p, rawOwned);
    const ownedSet = new Set(ownedRoots);
    const asmIds = p.assembly(entityId)._ids || new Set(p.assembly(entityId).map(n => n.id));
    const rawLocated = [...new Set((p.incoming.get(entityId) || [])
      .filter(a => a.predicate === 'located_at' && a.canonical_subject !== entityId && !asmIds.has(a.canonical_subject) && p.entities.has(a.canonical_subject) && !p.refs.has(a.canonical_subject))
      .map(a => a.canonical_subject))];
    // Also include placed items whose containerLabel points to this entity
    const selfLbl = (p.entities.get(entityId)?.label || '').toUpperCase();
    for (const pl of world.placements.values()) {
      if (pl.containerLabel && pl.containerLabel.toUpperCase() === selfLbl && pl.id !== entityId && !ownedSet.has(pl.id) && !rawLocated.includes(pl.id)) {
        rawLocated.push(pl.id);
      }
    }
    const locatedRoots = filterRoots(p, rawLocated).filter(cid => !ownedSet.has(cid));

    const toEntry = (cid, relation) => {
      const ce = p.entities.get(cid);
      const ck = PSM.kind(p, cid);
      const subKids = [...new Set((p.children.get(cid) || []).map(a => a.canonical_subject))].filter(x => !p.refs.has(x));
      const subLoc = (p.incoming.get(cid) || []).filter(a => a.predicate === 'located_at' && !p.refs.has(a.canonical_subject)).length;
      const kpi = extractKpi(p, cid);
      return {
        id: cid,
        label: ce.label,
        commonName: PE.commonName(p, cid) || '',
        kind: ck,
        subsystem: classifySubsystem(ck, ce.label),
        relation,
        childCount: subKids.length + subLoc,
        kpi
      };
    };

    const owned = ownedRoots.map(cid => toEntry(cid, 'part_of')).sort((a, b) => b.childCount - a.childCount || natCmp(a.label, b.label));
    const located = locatedRoots.map(cid => toEntry(cid, 'located_at')).sort((a, b) => b.childCount - a.childCount || natCmp(a.label, b.label));
    return { owned, located, all: [...owned, ...located] };
  }

  function compileEquipmentBreakdown(world, entityId) {
    if (!world || !entityId) return null;
    const { p, PSM, PE } = world;
    const e = p.entities.get(entityId);
    if (!e) return null;
    const { owned, located, all } = getDirectBreakdownChildren(world, entityId);
    const asm = p.assembly(entityId);
    const totalDescendants = Math.max(0, asm.length - 1) + located.length;
    const totalKw = sumDriveKw(p, entityId);

    // Lineage breadcrumbs from closestParents + deduplicated located_at
    const chain = PSM.breadcrumbs(p, entityId);
    const chainSet = new Set(chain);
    const seenLoc = new Set();
    const locatedParents = [];
    for (const a of (p.outgoing.get(entityId) || [])) {
      if (a.predicate === 'located_at' && a.canonical_object && p.entities.has(a.canonical_object)) {
        const oid = a.canonical_object;
        if (!seenLoc.has(oid) && !chainSet.has(oid)) {
          seenLoc.add(oid);
          locatedParents.push({ id: oid, label: p.entities.get(oid).label });
        }
      }
    }

    const GROUP_META = [
      ['material', 'Material Handling & Process Path', 'var(--coal)'],
      ['mechanical', 'Mechanical Structure & Powertrain', 'var(--mech)'],
      ['electrical', 'Electrical Drives & Switchgear', 'var(--elec)'],
      ['control', 'Control, Instruments & Protection', 'var(--ctrl)'],
      ['utility', 'Hydraulics, Dust, Water & Lube', 'var(--util)']
    ];

    const groups = GROUP_META.map(([key, title, color]) => ({
      key,
      title,
      color,
      items: all.filter(it => it.subsystem === key)
    })).filter(g => g.items.length > 0);

    const sensorCount = asm.slice(1).filter(n => ['sensor', 'level-sensor', 'protection'].includes(PSM.kind(p, n.id))).length;

    return {
      entityId,
      label: e.label,
      kind: PSM.kind(p, entityId),
      lineage: chain.map(cid => ({ id: cid, label: p.entities.get(cid)?.label || cid })),
      locatedParents,
      owned,
      located,
      groups,
      rollups: {
        directCount: all.length,
        ownedCount: owned.length,
        locatedCount: located.length,
        totalDescendants,
        totalKw,
        sensorCount
      }
    };
  }

  return {
    compile,
    compileInterior,
    compileCadIndex,
    compileEquipmentBreakdown,
    getDirectBreakdownChildren,
    classifySubsystem,
    extractKpi,
    solveDualStreams,
    solveBlastRadius,
    STREAM_PRESETS,
    ANCHORS
  };
});
