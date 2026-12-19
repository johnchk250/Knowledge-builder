/* Maitree CHP Continuum — True-Scale 1:1 3D Equipment & Structure Breakdown Engine
 * Combines PlantYard3D kinematic models (SUL-1..3, EAD-1..4, EAF-1..4, universal archetypes)
 * with bespoke multi-floor building breakdowns and separated conveyor powertrain assemblies,
 * rendered in Continuum's OLED Dark / Drafting Vellum WebGL2 engine with CAD creases,
 * X-Ray pass-through picking, live X/Y/Z section cuts, explode, dimensions & deep drill-down.
 */
(function (root) {
  'use strict';

  const V3 = {
    add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
    sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
    mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
    dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
    len: a => Math.hypot(a[0], a[1], a[2]),
    norm: a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
    lerp: (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
  };

  function rayAABB(o, d, lo, hi) {
    let tmin = -Infinity, tmax = Infinity;
    for (let k = 0; k < 3; k++) {
      if (Math.abs(d[k]) < 1e-8) {
        if (o[k] < lo[k] || o[k] > hi[k]) return Infinity;
      } else {
        const inv = 1 / d[k];
        let t1 = (lo[k] - o[k]) * inv, t2 = (hi[k] - o[k]) * inv;
        if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
        if (t1 > tmin) tmin = t1;
        if (t2 < tmax) tmax = t2;
        if (tmin > tmax) return Infinity;
      }
    }
    return tmax >= 0.05 ? Math.max(0, tmin) : Infinity;
  }

  function rayTriangle(o, d, a, b, c) {
    const e1 = V3.sub(b, a), e2 = V3.sub(c, a), h = V3.cross(d, e2), det = V3.dot(e1, h);
    if (Math.abs(det) < 1e-8) return null;
    const inv = 1 / det, s = V3.sub(o, a), u = V3.dot(s, h) * inv;
    if (u < 0 || u > 1) return null;
    const q = V3.cross(s, e1), v = V3.dot(d, q) * inv;
    if (v < 0 || u + v > 1) return null;
    const t = V3.dot(e2, q) * inv;
    return t > 0.05 ? t : null;
  }

  // Geometry primitives for bespoke Building & Conveyor 3D Breakdowns
  function pushQuad(tris, p0, p1, p2, p3) { tris.push(p0, p1, p2, p0, p2, p3); }
  function addBox(tris, cx, cy, cz, sx, sy, sz) {
    const hx = sx / 2, hy = sy / 2, hz = sz / 2;
    const p = [
      [cx - hx, cy - hy, cz - hz], [cx + hx, cy - hy, cz - hz], [cx + hx, cy + hy, cz - hz], [cx - hx, cy + hy, cz - hz],
      [cx - hx, cy - hy, cz + hz], [cx + hx, cy - hy, cz + hz], [cx + hx, cy + hy, cz + hz], [cx - hx, cy + hy, cz + hz]
    ];
    pushQuad(tris, p[4], p[5], p[6], p[7]);
    pushQuad(tris, p[1], p[0], p[3], p[2]);
    pushQuad(tris, p[5], p[1], p[2], p[6]);
    pushQuad(tris, p[0], p[4], p[7], p[3]);
    pushQuad(tris, p[3], p[7], p[6], p[2]);
    pushQuad(tris, p[0], p[1], p[5], p[4]);
  }
  function basisFromAxis(axis, upHint = [0, 1, 0]) {
    const fwd = V3.norm(axis);
    let right = V3.cross(fwd, upHint);
    if (V3.len(right) < 1e-4) right = V3.cross(fwd, [0, 0, 1]);
    right = V3.norm(right);
    const up = V3.norm(V3.cross(right, fwd));
    return { fwd, right, up };
  }
  function addOrientedBox(tris, p0, p1, w, h, upHint = [0, 1, 0]) {
    const diff = V3.sub(p1, p0);
    if (V3.len(diff) < 1e-4) return;
    const { right, up } = basisFromAxis(diff, upHint);
    const r = V3.mul(right, w / 2), u = V3.mul(up, h / 2);
    const a0 = V3.sub(V3.sub(p0, r), u), a1 = V3.sub(V3.add(p0, r), u), a2 = V3.add(V3.add(p0, r), u), a3 = V3.add(V3.sub(p0, r), u);
    const b0 = V3.sub(V3.sub(p1, r), u), b1 = V3.sub(V3.add(p1, r), u), b2 = V3.add(V3.add(p1, r), u), b3 = V3.add(V3.sub(p1, r), u);
    pushQuad(tris, a1, a0, a3, a2);
    pushQuad(tris, b0, b1, b2, b3);
    pushQuad(tris, a0, b0, b3, a3);
    pushQuad(tris, b1, a1, a2, b2);
    pushQuad(tris, a3, b3, b2, a2);
    pushQuad(tris, a0, a1, b1, b0);
  }
  function addCylinder(tris, p0, p1, r0, r1 = r0, segs = 16) {
    const diff = V3.sub(p1, p0);
    if (V3.len(diff) < 1e-4) return;
    const { right, up } = basisFromAxis(diff);
    const ring0 = [], ring1 = [];
    for (let i = 0; i < segs; i++) {
      const ang = (i / segs) * Math.PI * 2, c = Math.cos(ang), s = Math.sin(ang);
      const rad = V3.add(V3.mul(right, c), V3.mul(up, s));
      ring0.push(V3.add(p0, V3.mul(rad, r0)));
      ring1.push(V3.add(p1, V3.mul(rad, r1)));
    }
    for (let i = 0; i < segs; i++) {
      const ni = (i + 1) % segs;
      pushQuad(tris, ring0[i], ring1[i], ring1[ni], ring0[ni]);
      if (r0 > 1e-3) tris.push(p0, ring0[ni], ring0[i]);
      if (r1 > 1e-3) tris.push(p1, ring1[i], ring1[ni]);
    }
  }
  function addTruss(tris, p0, p1, width, height, bays, chordT = 0.16, braceT = 0.09, upHint = [0, 1, 0]) {
    const diff = V3.sub(p1, p0);
    if (V3.len(diff) < 1e-4) return;
    const { right, up } = basisFromAxis(diff, upHint);
    const hw = width / 2, hh = height / 2;
    const corner = (t, sx, sy) => V3.add(V3.lerp(p0, p1, t), V3.add(V3.mul(right, sx * hw), V3.mul(up, sy * hh)));
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) addOrientedBox(tris, corner(0, sx, sy), corner(1, sx, sy), chordT, chordT, up);
    }
    const nBays = Math.max(2, bays);
    for (let i = 0; i <= nBays; i++) {
      const t0 = i / nBays;
      const bl = corner(t0, -1, -1), br = corner(t0, 1, -1), tl = corner(t0, -1, 1), tr = corner(t0, 1, 1);
      addOrientedBox(tris, bl, tl, braceT, braceT, right);
      addOrientedBox(tris, br, tr, braceT, braceT, right);
      addOrientedBox(tris, bl, br, braceT, braceT, up);
      addOrientedBox(tris, tl, tr, braceT, braceT, up);
      if (i < nBays) {
        const t1 = (i + 1) / nBays;
        const nbl = corner(t1, -1, -1), nbr = corner(t1, 1, -1), ntl = corner(t1, -1, 1), ntr = corner(t1, 1, 1);
        if (i % 2 === 0) {
          addOrientedBox(tris, bl, ntl, braceT, braceT, right);
          addOrientedBox(tris, br, ntr, braceT, braceT, right);
        } else {
          addOrientedBox(tris, tl, nbl, braceT, braceT, right);
          addOrientedBox(tris, tr, nbr, braceT, braceT, right);
        }
      }
    }
  }
  function addTroughBelt(tris, p0, p1, bw = 2.0, deg = 35, upHint = [0, 1, 0]) {
    const diff = V3.sub(p1, p0);
    if (V3.len(diff) < 1e-4) return;
    const { right, up } = basisFromAxis(diff, upHint);
    const cw = bw * 0.38, ww = bw * 0.31, rad = deg * Math.PI / 180;
    const dy = Math.sin(rad) * ww, dx = Math.cos(rad) * ww;
    addOrientedBox(tris, p0, p1, cw, 0.06, up);
    for (const s of [-1, 1]) {
      const wOff = V3.add(V3.mul(right, s * (cw / 2 + dx / 2)), V3.mul(up, dy / 2));
      const wingUp = V3.norm(V3.add(V3.mul(up, Math.cos(rad)), V3.mul(right, -s * Math.sin(rad))));
      addOrientedBox(tris, V3.add(p0, wOff), V3.add(p1, wOff), ww, 0.055, wingUp);
    }
  }

  function normNetwork(rawNet, kind, label) {
    const n = String(rawNet || '').toLowerCase();
    if (n === 'material' || n === 'mechanical' || n === 'electrical' || n === 'utility' || n === 'control') return n;
    if (n === 'protection') return 'control';
    if (n === 'hydraulic' || n === 'water' || n === 'spray' || n === 'lubrication') return 'utility';
    if (root.SpatialCompiler?.classifySubsystem) return root.SpatialCompiler.classifySubsystem(kind, label);
    return 'mechanical';
  }

  function makePartHelper(items, explode) {
    let seq = 0;
    return (entityId, label, network, color, tris, specSummary, explodeVec = [0, 0, 0], isContext = false, kind = '') => {
      if (!tris || !tris.length) return;
      const verts = explode ? tris.map(v => [v[0] + explodeVec[0], v[1] + explodeVec[1], v[2] + explodeVec[2]]) : tris;
      let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      for (const v of verts) {
        for (let k = 0; k < 3; k++) {
          if (v[k] < lo[k]) lo[k] = v[k];
          if (v[k] > hi[k]) hi[k] = v[k];
        }
      }
      const centre = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
      items.push({
        partIdx: seq++,
        entity_id: entityId,
        part_key: `${entityId}#${seq}`,
        label,
        kind: kind || network,
        network: normNetwork(network, kind, label),
        color,
        spec: specSummary || label,
        isContext: Boolean(isContext),
        centre,
        bbox: { lo, hi, size: [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]] },
        vertices: verts
      });
    };
  }

  function buildEnrichedScene(world, entityId) {
    const { p, PSM, PE } = world;
    const sc = PSM.scene(p, entityId);
    const enrichedNodes = (sc.nodes || []).map(n => {
      const kpi = root.SpatialCompiler.extractKpi(p, n.id);
      const bits = [];
      if (kpi.tph) bits.push(`${kpi.tph} t/h`);
      if (kpi.kw) bits.push(`${kpi.kw} kW`);
      if (kpi.bw) bits.push(`${kpi.bw} mm`);
      if (kpi.len) bits.push(`${kpi.len} m`);
      const cn = PE.commonName(p, n.id);
      return {
        ...n,
        sub: bits.join(' · ') || cn || n.kind
      };
    });
    return { ...sc, nodes: enrichedNodes };
  }

  // Bespoke 1:1 Multi-Floor Structural & Equipment Breakdown for Buildings & Towers
  // (UEE-1 Screenhouse, UEE-2 Silo House, UEE-3 Crusher House, UEF-1..13 Transfer Towers, Unit-1/2 Bunker Bays)
  function buildMultiFloorBuilding3D(world, scene, state3d) {
    const { p, PSM, PE } = world;
    const explode = state3d.exploded ? 1 : 0;
    const items = [];
    const pushPart = makePartHelper(items, explode);
    const interior = root.SpatialCompiler.compileInterior(world, scene.id, state3d);
    const k = scene.kind;
    const title = scene.title || scene.id;

    const decks = interior?.decks?.length
      ? interior.decks
      : [
          { label: 'EL +0.0 m · Ground Floor', y: 0.4, w: 22, d: 18 },
          { label: 'EL +10.0 m · Operating Deck', y: 10.0, w: 22, d: 18 },
          { label: 'EL +20.0 m · Head & Hoist Deck', y: 20.0, w: 22, d: 18 }
        ];

    const bw = Math.max(...decks.map(d => d.w || 22), 20);
    const bd = Math.max(...decks.map(d => d.d || 18), 16);
    const maxY = Math.max(...decks.map(d => d.y), 18) + 6.5;

    // 1. Structural Steel Frame, Columns, Bracing & Roof Truss (Context shell — ghosts cleanly in X-Ray!)
    const frameTris = [];
    const colXs = [-bw / 2 + 0.5, -bw / 6, bw / 6, bw / 2 - 0.5];
    const colZs = [-bd / 2 + 0.5, bd / 2 - 0.5];
    for (const cx of colXs) {
      for (const cz of colZs) {
        addBox(frameTris, cx, maxY / 2, cz, 0.52, maxY, 0.52);
      }
    }
    // Roof frame & EOT crane beam
    addBox(frameTris, 0, maxY + 0.25, 0, bw + 0.8, 0.45, bd + 0.8);
    addOrientedBox(frameTris, [-bw / 2 + 0.5, maxY - 1.5, -bd / 2 + 0.5], [bw / 2 - 0.5, maxY - 1.5, -bd / 2 + 0.5], 0.4, 0.65);
    addOrientedBox(frameTris, [-bw / 2 + 0.5, maxY - 1.5, bd / 2 - 0.5], [bw / 2 - 0.5, maxY - 1.5, bd / 2 - 0.5], 0.4, 0.65);
    // Corner cross-bracing bays
    for (const cz of colZs) {
      addOrientedBox(frameTris, [colXs[0], 0.5, cz], [colXs[1], maxY * 0.5, cz], 0.18, 0.18, [0, 0, 1]);
      addOrientedBox(frameTris, [colXs[1], 0.5, cz], [colXs[0], maxY * 0.5, cz], 0.18, 0.18, [0, 0, 1]);
      addOrientedBox(frameTris, [colXs[2], maxY * 0.5, cz], [colXs[3], maxY - 0.5, cz], 0.18, 0.18, [0, 0, 1]);
      addOrientedBox(frameTris, [colXs[3], maxY * 0.5, cz], [colXs[2], maxY - 0.5, cz], 0.18, 0.18, [0, 0, 1]);
    }
    pushPart(scene.id, `${title} Structural Steel Frame & Roof`, 'mechanical', [0.38, 0.48, 0.52], frameTris, `${decks.length}-deck steel structure (EL +0.0 m to +${maxY.toFixed(1)} m) with EOT hoist runway`, [0, 0, 0], true, 'building');

    // 2. Elevation Floor Deck Plates (each deck explodes gently along Y)
    decks.forEach((dk, di) => {
      const dTris = [];
      addBox(dTris, 0, dk.y - 0.2, 0, dk.w || bw, 0.34, dk.d || bd);
      pushPart(scene.id, dk.label, 'mechanical', [0.34, 0.44, 0.48], dTris, `Structural operating floor deck at EL +${dk.y} m`, [0, (di - 1.5) * 3.0, 0], true, 'deck');
    });

    // 3. Gravity Transfer Chutes connecting floors
    if (interior?.chutes?.length) {
      const chTris = [];
      for (const ch of interior.chutes) {
        addOrientedBox(chTris, ch.from, ch.to, 1.5, 1.5, [1, 0, 0]);
      }
      pushPart(scene.id, `${title} Gravity Transfer Chutes`, 'material', [0.68, 0.54, 0.30], chTris, 'Hardox-400 lined inter-floor transfer chutes & dribble hoppers', [0, 0, 1.5], true, 'chute');
    }

    // 4. Every Internal Machine rendered with recognizable 3D silhouette & mapped to its canonical entity ID!
    const placedIds = new Set();
    const renderMachineShape = (cid, lbl, px, py, pz, sx, sy, sz, specText) => {
      placedIds.add(cid);
      const ck = PSM.kind(p, cid);
      const mTris = [];
      let col = [0.28, 0.62, 0.60];
      let net = root.SpatialCompiler.classifySubsystem(ck, lbl);

      if (ck === 'silo' || ck === 'bunker') {
        const r = Math.max(2.2, sx * 0.46);
        addCylinder(mTris, [px, py - sy * 0.5, pz], [px, py - sy * 0.12, pz], r * 0.32, r, 22);
        addCylinder(mTris, [px, py - sy * 0.12, pz], [px, py + sy * 0.5, pz], r, r, 22);
        addBox(mTris, px, py + sy * 0.52, pz, r * 1.1, 0.65, r * 1.1);
        col = [0.40, 0.58, 0.56];
      } else if (ck === 'extractor') {
        addCylinder(mTris, [px, py - 0.6, pz], [px, py + 0.6, pz], 2.5, 2.5, 20);
        for (let a = 0; a < 6; a++) {
          const rad = (a / 6) * Math.PI * 2;
          addOrientedBox(mTris, [px, py, pz], [px + Math.cos(rad) * 2.4, py, pz + Math.sin(rad) * 2.4], 0.35, 0.65, [0, 1, 0]);
        }
        col = [0.64, 0.46, 0.86];
      } else if (ck === 'crusher') {
        addBox(mTris, px, py, pz, sx, sy * 0.72, sz * 0.78);
        addCylinder(mTris, [px, py + 0.2, pz - sz * 0.52], [px, py + 0.2, pz + sz * 0.52], sy * 0.42, sy * 0.42, 18);
        addCylinder(mTris, [px + sx * 0.55, py, pz], [px + sx * 0.92, py, pz], 0.75, 0.75, 14); // 750 kW motor
        col = [0.84, 0.58, 0.20];
      } else if (ck === 'screen') {
        addOrientedBox(mTris, [px, py + 0.65, pz - sz * 0.45], [px, py - 0.55, pz + sz * 0.45], sx, 1.35, [0, 1, 0]);
        addCylinder(mTris, [px - sx * 0.32, py + 1.15, pz], [px + sx * 0.32, py + 1.15, pz], 0.42, 0.42, 14); // Exciters
        col = [0.88, 0.64, 0.22];
      } else if (ck === 'feeder') {
        addTroughBelt(mTris, [px, py + 0.2, pz - sz * 0.46], [px, py + 0.2, pz + sz * 0.46], Math.min(2.6, sx * 0.68), 20, [0, 1, 0]);
        addBox(mTris, px, py + 0.95, pz, Math.min(2.2, sx * 0.55), 0.95, sz * 0.76);
        col = [0.22, 0.68, 0.58];
      } else if (ck === 'tripper') {
        addBox(mTris, px, py + 0.4, pz, sx, sy * 0.72, sz);
        addCylinder(mTris, [px - sx * 0.35, py + 1.1, pz - sz * 0.35], [px - sx * 0.35, py + 1.1, pz + sz * 0.35], 0.55, 0.55, 14);
        addCylinder(mTris, [px + sx * 0.35, py - 0.3, pz - sz * 0.35], [px + sx * 0.35, py - 0.3, pz + sz * 0.35], 0.55, 0.55, 14);
        col = [0.82, 0.62, 0.24];
      } else if (ck === 'gate' || ck === 'rack-pinion' || ck === 'needle-rods') {
        addBox(mTris, px, py + 0.35, pz, sx * 0.85, sy * 0.55, sz * 0.85);
        addOrientedBox(mTris, [px, py, pz], [px - sx * 0.38, py - sy * 0.48, pz], sx * 0.42, sz * 0.48, [0, 0, 1]);
        addOrientedBox(mTris, [px, py, pz], [px + sx * 0.38, py - sy * 0.48, pz], sx * 0.42, sz * 0.48, [0, 0, 1]);
        col = [0.20, 0.72, 0.52];
      } else if (ck === 'electromagnet' || ck === 'detector' || ck === 'weigher') {
        addBox(mTris, px, py + 0.4, pz, sx * 0.95, sy * 0.65, sz * 0.95);
        addBox(mTris, px, py + sy * 0.55, pz, sx * 0.45, 0.5, sz * 0.45);
        col = [0.28, 0.56, 0.88];
      } else if (ck === 'de-house' || ck === 'spray-system' || ck === 'filter') {
        addBox(mTris, px, py + 0.5, pz, sx, sy * 0.85, sz);
        addCylinder(mTris, [px - sx * 0.22, py + sy * 0.5, pz], [px - sx * 0.22, py + sy * 0.95, pz], 0.55, 0.55, 14);
        col = [0.16, 0.68, 0.78];
      } else {
        addBox(mTris, px, py, pz, sx, sy, sz);
        col = net === 'electrical' ? [0.28, 0.56, 0.88] : net === 'utility' ? [0.16, 0.68, 0.78] : net === 'control' ? [0.20, 0.72, 0.52] : [0.58, 0.48, 0.82];
      }

      const exVec = [px * 0.28, (py - maxY * 0.45) * 0.22, pz * 0.32 + (pz >= 0 ? 1.8 : -1.8)];
      pushPart(cid, lbl, net, col, mTris, specText || `${lbl} (${ck})`, exVec, false, ck);
    };

    if (interior?.items?.length) {
      for (const sub of interior.items) {
        const kpi = root.SpatialCompiler.extractKpi(p, sub.id);
        const kpiBits = [kpi.tph ? `${kpi.tph} t/h` : '', kpi.kw ? `${kpi.kw} kW` : '', sub.spec || ''].filter(Boolean);
        renderMachineShape(sub.id, sub.label, sub.x, sub.y, sub.z, sub.sx, sub.sy, sub.sz, kpiBits.join(' · '));
      }
    }

    // Add remaining primary located equipment (DE, DFDS, Hoist, Sampling, etc.) neatly along house perimeter bays
    const extraNodes = (scene.nodes || []).filter(n => (n.role === 'located' || n.role === 'part') && !placedIds.has(n.id)).slice(0, 12);
    extraNodes.forEach((en, idx) => {
      const side = idx % 2 === 0 ? -1 : 1;
      const px = side * (bw * 0.36);
      const pz = -bd * 0.34 + (Math.floor(idx / 2) / Math.max(1, Math.ceil(extraNodes.length / 2) - 1 || 1)) * (bd * 0.68);
      const dkIdx = en.kind === 'hoist' ? decks.length - 1 : (en.kind === 'de-house' || en.kind === 'spray-system') ? 0 : Math.min(decks.length - 1, 1);
      const py = (decks[dkIdx]?.y ?? 2) + 1.8;
      renderMachineShape(en.id, en.label, px, py, pz, 2.6, 2.4, 2.4, en.sub);
    });

    // 5. Connected Incoming & Outgoing Conveyor Bridges
    const conns = (scene.nodes || []).filter(n => n.role === 'connected' && (n.kind === 'conveyor' || /EAC-|EBA-/i.test(n.label))).slice(0, 6);
    conns.forEach((cn, idx) => {
      const isIn = (p.material || []).some(a => a.canonical_subject === cn.id && (a.canonical_object === scene.id || placedIds.has(a.canonical_object)));
      const side = isIn ? -1 : 1;
      const cy = isIn ? Math.max(4, maxY - 5.5) : Math.min(8, (decks[0]?.y || 4) + 2);
      const cz = ((idx % 2) - 0.5) * 6.0;
      const cTris = [];
      const p0 = [side * (bw / 2 - 0.8), cy, cz];
      const p1 = [side * (bw / 2 + 12.0), Math.max(1.5, cy - (isIn ? 4.5 : -2.2)), cz];
      addTruss(cTris, p0, p1, 3.0, 2.4, 5, 0.14, 0.08, [0, 1, 0]);
      addTroughBelt(cTris, p0, p1, 1.8, 35, [0, 1, 0]);
      pushPart(cn.id, `${cn.label} (${isIn ? 'Incoming' : 'Outgoing'} Gallery)`, 'material', isIn ? [0.76, 0.56, 0.22] : [0.18, 0.66, 0.58], cTris, cn.sub || `${isIn ? 'Upstream feed' : 'Downstream discharge'} conveyor`, [side * 3.5, 0, 0], true, 'conveyor');
    });

    const topDeckEl = Math.max(...decks.map(d => Number(d.y) || 0), 0);
    const dimLines = [
      { a: [-bw / 2, maxY + 1.8, 0], b: [bw / 2, maxY + 1.8, 0], label: `${title} Span: ${bw.toFixed(1)} m × ${bd.toFixed(1)} m` },
      { a: [bw / 2 + 1.6, 0, -bd / 2], b: [bw / 2 + 1.6, maxY, -bd / 2], label: `Elevation: EL +0.0 m → +${topDeckEl.toFixed(1)} m` }
    ];
    const telemetry = [
      { label: 'STRUCTURE', value: title },
      { label: 'ELEVATIONS', value: `${decks.length} Decks (Max EL +${topDeckEl.toFixed(1)} m)` },
      { label: 'INTERIOR UNITS', value: `${placedIds.size} Clickable Assemblies` },
      { label: 'CONVEYOR LINKS', value: `${conns.length} Connected Galleries` }
    ];
    return { items, dimLines, telemetry, controlsMode: 'structure' };
  }

  // Bespoke 1:1 Separated-Powertrain Belt Conveyor / Belt Feeder 3D Breakdown
  function buildDetailedConveyor3D(world, scene, state3d) {
    const { p, PSM, PE } = world;
    const explode = state3d.exploded ? 1 : 0;
    const actPct = Number(state3d.actPct ?? 55);
    const drivePct = Number(state3d.drivePct ?? 75);
    const phase = Number(state3d.phase ?? 0);
    const items = [];
    const pushPart = makePartHelper(items, explode);

    const kpi = root.SpatialCompiler.extractKpi(p, scene.id);
    const title = scene.title || scene.id;
    const bwM = kpi.bw ? Math.max(1.0, Math.min(2.4, kpi.bw / 1000)) : (/EAC-|EBA-6|EBA-15|KF/i.test(title) ? 2.0 : 1.6);
    const isFlat = scene.kind === 'feeder' || (kpi.lift !== null && Math.abs(kpi.lift) < 2.5) || /^(EAC-7|EAC-9|EAC-11|EAC-13|KF-)/i.test(title);
    const tailY = 2.4;
    const headY = isFlat ? 3.0 : 7.8;
    const xTail = -19, xHead = 19;
    const gtStroke = (actPct / 100) * 2.2;

    // Collect full descendant assembly to map every physical sub-component to its real SQLite entity!
    const asmNodes = p.assembly(scene.id).slice(1).map(n => ({
      id: n.id,
      label: n.entity?.label || n.id,
      kind: PSM.kind(p, n.id),
      sub: PE.commonName(p, n.id) || PSM.kind(p, n.id)
    }));
    const sceneParts = (scene.nodes || []).filter(n => n.role === 'part' || n.role === 'located');
    const pool = [...sceneParts, ...asmNodes];
    const findPart = (rx, kindHint = null) => {
      const kHit = kindHint && pool.find(n => n.kind === kindHint && rx.test(n.label));
      if (kHit) return kHit;
      const rHit = pool.find(n => rx.test(n.label));
      if (rHit) return rHit;
      if (kindHint) {
        const kh = pool.find(n => n.kind === kindHint);
        if (kh) return kh;
      }
      return { id: scene.id, label: title, kind: kindHint || 'mechanical', sub: '' };
    };

    // 1. Structural Steel Gallery Truss & Support Bents (Context shell — ghosts in X-Ray)
    const galTris = [];
    addTruss(galTris, [xTail - 0.6, tailY + 0.5, 0], [xHead + 0.6, headY + 0.5, 0], bwM + 2.0, 2.8, 12, 0.16, 0.09, [0, 1, 0]);
    for (const bx of [-15, -5, 5, 15]) {
      const t = (bx - xTail) / (xHead - xTail);
      const by = tailY + t * (headY - tailY);
      addBox(galTris, bx, (by - 0.8) / 2, -(bwM / 2 + 0.9), 0.36, Math.max(1.2, by - 0.8), 0.36);
      addBox(galTris, bx, (by - 0.8) / 2, (bwM / 2 + 0.9), 0.36, Math.max(1.2, by - 0.8), 0.36);
    }
    pushPart(scene.id, `${title} Structural Gallery Truss & Trestles`, 'mechanical', [0.38, 0.49, 0.52], galTris, `${kpi.len ? kpi.len + ' m C/C · ' : ''}${kpi.lift ? '+' + kpi.lift + ' m lift · ' : ''}enclosed gallery bridge & walkway`, [0, -2.0, 0], true, 'building');

    // 2. Carrying & Return Belt + Idler Garlands
    const nBelt = findPart(/belt|carrying|idler|garland/i, 'belt');
    const beltTris = [];
    addTroughBelt(beltTris, [xTail, tailY + 0.42, 0], [xHead, headY + 0.42, 0], bwM, scene.kind === 'feeder' ? 20 : 35, [0, 1, 0]);
    addOrientedBox(beltTris, [xTail, tailY - 0.38, 0], [xHead, headY - 0.38, 0], bwM * 0.92, 0.06, [0, 1, 0]);
    for (let i = 0; i <= 14; i++) {
      const t = i / 14;
      const ix = xTail + 0.8 + t * (xHead - xTail - 1.6);
      const iy = tailY + t * (headY - tailY) + 0.24;
      addCylinder(beltTris, [ix, iy, -bwM * 0.52], [ix, iy, bwM * 0.52], 0.09, 0.09, 10);
    }
    // Animated coal bed wave along carrying strand
    for (let i = 0; i < 8; i++) {
      const t = ((i / 8) + (phase * 0.14 * (drivePct / 100))) % 0.94 + 0.03;
      const cx = xTail + t * (xHead - xTail);
      const cy = tailY + t * (headY - tailY) + 0.68;
      addBox(beltTris, cx, cy, 0, 1.6, 0.36, bwM * 0.62);
    }
    pushPart(nBelt.id, nBelt.id === scene.id ? `${Math.round(bwM * 1000)} mm 35° Troughed Belt & Idler Array` : nBelt.label, 'material', [0.24, 0.46, 0.40], beltTris, `${Math.round(bwM * 1000)} mm belt${kpi.spd ? ' · ' + kpi.spd + ' m/s' : ''}${kpi.tph ? ' · ' + kpi.tph + ' t/h' : ''}`, [0, 1.5, 0], false, 'belt');

    // 3. Tail Pulley, Impact Cradle & Sealed Feed Skirtboard
    const nTail = findPart(/tail|skirt|boot|impact|receiving/i, 'pulley');
    const tailTris = [];
    addCylinder(tailTris, [xTail, tailY, -bwM * 0.60], [xTail, tailY, bwM * 0.60], 0.50, 0.50, 18);
    addBox(tailTris, xTail + 1.8, tailY + 1.35, 0, 3.8, 1.55, bwM * 0.94);
    pushPart(nTail.id, nTail.id === scene.id ? 'Tail Pulley, Impact Bed & Sealed Skirtboard' : nTail.label, 'material', [0.76, 0.58, 0.28], tailTris, 'Heavy-duty tail pulley, impact cradle & Hardox feed skirtboard', [-2.8, 0.6, 0], false, 'chute');

    // 4. Gravity Take-Up Tower (VGTU / HGTU) & Counterweight Box
    const nTu = findPart(/take-?up|counterweight|vgtu|hgtu|tension/i, 'takeup');
    const tuX = 2.0;
    const tuBaseY = tailY + ((tuX - xTail) / (xHead - xTail)) * (headY - tailY);
    const tuTris = [];
    addTruss(tuTris, [tuX, 0.0, 0], [tuX, tuBaseY - 0.2, 0], 2.3, 2.3, 4, 0.14, 0.08, [1, 0, 0]);
    addCylinder(tuTris, [tuX - 1.1, tuBaseY - 0.5, -bwM * 0.55], [tuX - 1.1, tuBaseY - 0.5, bwM * 0.55], 0.36, 0.36, 14);
    addCylinder(tuTris, [tuX + 1.1, tuBaseY - 0.4, -bwM * 0.55], [tuX + 1.1, tuBaseY - 0.4, bwM * 0.55], 0.36, 0.36, 14);
    const cwY = Math.max(1.2, tuBaseY - 1.6 - gtStroke * 0.5);
    addCylinder(tuTris, [tuX, cwY + 0.9, -bwM * 0.55], [tuX, cwY + 0.9, bwM * 0.55], 0.44, 0.44, 16);
    addBox(tuTris, tuX, cwY, 0, 1.7, 1.3, bwM + 0.4);
    pushPart(nTu.id, nTu.id === scene.id ? 'Gravity Take-Up Tower (VGTU/HGTU) & Counterweight' : nTu.label, 'mechanical', [0.80, 0.58, 0.22], tuTris, `Automatic belt tensioning · active travel ${gtStroke.toFixed(1)} m`, [0, -2.8, 0], false, 'takeup');

    // 5. In-Line Instrumentation, Belt Weigher, Magnet / Detector & Safety Switches
    const nSafe = findPart(/protection|sway|pull-?cord|zero-?speed|weigher|magnet|detector|ilms/i, 'protection');
    const safeTris = [];
    const midY = (tailY + headY) / 2;
    addBox(safeTris, -5.5, midY + 1.8, 0, 2.4, 1.15, bwM + 1.1);
    addBox(safeTris, -9.5, midY + 0.2, 0, 2.6, 0.45, bwM + 0.7);
    for (const sx of [-13, -3, 7, 15]) {
      const sy = tailY + ((sx - xTail) / (xHead - xTail)) * (headY - tailY) + 1.25;
      addBox(safeTris, sx, sy, bwM / 2 + 0.85, 0.32, 0.42, 0.28);
    }
    pushPart(nSafe.id, nSafe.id === scene.id ? 'Walkway Protection Switches & In-Line Instruments' : nSafe.label, 'control', [0.16, 0.74, 0.56], safeTris, 'Pull-cord (PCS), belt-sway (BSS), zero-speed (ZSS) & inline instrumentation', [0, 2.4, 1.8], false, 'protection');

    // 6. Head Drive Pulley, Snub Pulley, Discharge Chute & Scrapers
    const nHeadPulley = findPart(/head.*pulley|drive pulley|discharge pulley|scraper/i, 'pulley');
    const hpTris = [];
    addCylinder(hpTris, [xHead, headY, -bwM * 0.64], [xHead, headY, bwM * 0.64], 0.64, 0.64, 20);
    addCylinder(hpTris, [xHead - 1.5, headY - 0.85, -bwM * 0.58], [xHead - 1.5, headY - 0.85, bwM * 0.58], 0.40, 0.40, 16);
    addBox(hpTris, xHead + 1.1, headY - 0.2, 0, 2.1, 2.5, bwM + 0.5);
    pushPart(nHeadPulley.id, nHeadPulley.id === scene.id ? 'Head Drive Pulley, Snub Pulley & Scrapers' : nHeadPulley.label, 'material', [0.74, 0.60, 0.34], hpTris, 'Ceramic-lagged head drive pulley, snub pulley, discharge hood & primary/secondary scrapers', [2.8, 0.8, 0], false, 'pulley');

    // 7. SEPARATED HEAD DRIVE POWERTRAIN: Gearbox + Brake + Fluid/Scoop Coupling + Main Electric Motor!
    const zDrive = bwM * 0.64 + 1.35;
    // 7a. Bevel-Helical Gearbox & Sprag Holdback
    const nGbox = findPart(/gearbox|reducer|holdback|backstop/i, 'gearbox');
    const gbTris = [];
    addBox(gbTris, xHead, headY, zDrive, 1.55, 1.45, 1.25);
    addCylinder(gbTris, [xHead, headY, bwM * 0.60], [xHead, headY, zDrive - 0.55], 0.24, 0.24, 14);
    addCylinder(gbTris, [xHead, headY + 0.25, zDrive + 0.65], [xHead, headY + 0.25, zDrive + 1.05], 0.34, 0.34, 14); // Holdback
    pushPart(nGbox.id, nGbox.id === scene.id ? 'Bevel-Helical Gearbox & Sprag Holdback' : nGbox.label, 'mechanical', [0.60, 0.44, 0.84], gbTris, '3-stage bevel-helical gearbox with output shrink-disc & anti-runback sprag holdback', [2.4, 0.8, 2.2], false, 'gearbox');

    // 7b. Electro-Hydraulic Thruster Drum Brake
    const nBrake = findPart(/brake|thruster/i, 'brake');
    const brTris = [];
    addCylinder(brTris, [xHead - 1.05, headY, zDrive], [xHead - 0.72, headY, zDrive], 0.38, 0.38, 16);
    addBox(brTris, xHead - 0.88, headY + 0.58, zDrive + 0.22, 0.44, 0.65, 0.38);
    pushPart(nBrake.id, nBrake.id === scene.id ? 'Electro-Hydraulic Thruster Drum Brake' : nBrake.label, 'control', [0.88, 0.52, 0.22], brTris, 'Fail-safe electro-hydraulic thruster drum brake on high-speed gearbox shaft', [1.4, 2.4, 2.6], false, 'brake');

    // 7c. Fluid / Scoop-Tube Coupling (PST-500..1150)
    const nCoup = findPart(/coupling|scoop|pst-/i, 'coupling');
    const cpTris = [];
    addCylinder(cpTris, [xHead - 2.15, headY, zDrive], [xHead - 1.15, headY, zDrive], 0.48, 0.48, 18);
    addBox(cpTris, xHead - 1.65, headY - 0.58, zDrive + 0.2, 0.95, 0.55, 0.85); // Oil sump
    pushPart(nCoup.id, nCoup.id === scene.id ? 'Fluid / Scoop-Tube Coupling' : nCoup.label, 'mechanical', [0.86, 0.68, 0.24], cpTris, 'Hydrodynamic fluid/scoop coupling for soft-start torque control & thermal protection', [0.4, 1.4, 3.0], false, 'coupling');

    // 7d. Main Electric Drive Motor (3.3 kV HT / 415 V LT)
    const nMot = findPart(/motor/i, 'motor');
    const mtTris = [];
    addCylinder(mtTris, [xHead - 4.05, headY, zDrive], [xHead - 2.28, headY, zDrive], 0.62, 0.62, 20);
    addBox(mtTris, xHead - 3.15, headY + 0.68, zDrive, 0.75, 0.38, 0.52); // Terminal box
    addBox(mtTris, xHead - 3.15, headY - 0.66, zDrive, 1.75, 0.22, 1.15); // Baseplate
    pushPart(nMot.id, nMot.id === scene.id ? `Main Electric Drive Motor${kpi.kw ? ' (' + kpi.kw + ' kW)' : ''}` : nMot.label, 'electrical', [0.24, 0.54, 0.88], mtTris, `${kpi.kw ? kpi.kw + ' kW ' : ''}squirrel-cage induction drive motor on head drive baseframe`, [-1.0, 0.8, 3.4], false, 'motor');

    // 8. Connected Upstream & Downstream Context Chutes
    const conns = (scene.nodes || []).filter(n => n.role === 'connected').slice(0, 2);
    conns.forEach((cn, idx) => {
      const side = idx === 0 ? -1 : 1;
      const cx = side < 0 ? xTail - 1.5 : xHead + 2.4;
      const cy = side < 0 ? tailY + 1.4 : headY - 1.6;
      const cTris = [];
      addBox(cTris, cx, cy, 0, 2.2, 2.8, bwM + 0.6);
      pushPart(cn.id, `${cn.label} Interface`, 'material', [0.50, 0.58, 0.56], cTris, cn.sub || 'Connected plant transfer interface', [side * 3.4, 0, 0], true, 'chute');
    });

    const dimLines = [
      { a: [xTail, headY + 2.2, 0], b: [xHead, headY + 2.2, 0], label: `${title}${kpi.len ? ' · ' + kpi.len + ' m C/C' : ''}${kpi.lift ? ' · +' + kpi.lift + ' m Lift' : ''}` },
      { a: [xTail, tailY + 0.8, -bwM / 2], b: [xTail, tailY + 0.8, bwM / 2], label: `Belt: ${Math.round(bwM * 1000)} mm${kpi.spd ? ' @ ' + kpi.spd + ' m/s' : ''}` },
      { a: [tuX, 0.3, 1.8], b: [tuX, tuBaseY, 1.8], label: `Take-Up Stroke: ${gtStroke.toFixed(1)} m` }
    ];
    const telemetry = [
      { label: 'CONVEYOR', value: title },
      { label: 'CAPACITY / BELT', value: `${kpi.tph ? kpi.tph + ' t/h · ' : ''}${Math.round(bwM * 1000)} mm${kpi.spd ? ' @ ' + kpi.spd + ' m/s' : ''}` },
      { label: 'DRIVE POWER', value: kpi.kw ? `${kpi.kw} kW Installed` : 'Head Powertrain' },
      { label: 'GEOMETRY', value: `${kpi.len ? kpi.len + ' m C/C' : 'Gallery'}${kpi.lift ? ' · +' + kpi.lift + ' m Lift' : ''}` }
    ];
    return { items, dimLines, telemetry, controlsMode: 'universal' };
  }

  function buildEquipmentSceneData(world, entityId, state3d = {}) {
    if (!world || !entityId) return null;
    const scene = buildEnrichedScene(world, entityId);
    const k = scene.kind || 'equipment';
    const py3d = root.PlantYard3D;
    let data = null;
    let controlsMode = 'universal';

    if (k === 'stacker' && py3d?.buildStackerScene3D) {
      data = py3d.buildStackerScene3D(scene, state3d);
      controlsMode = 'stacker';
    } else if (k === 'reclaimer' && py3d?.buildReclaimerScene3D) {
      data = py3d.buildReclaimerScene3D(scene, state3d);
      controlsMode = 'reclaimer';
    } else if (k === 'ship' && py3d?.buildShipUnloaderScene3D) {
      data = py3d.buildShipUnloaderScene3D(scene, state3d);
      controlsMode = 'ship';
    } else if (['silo-house', 'crusher-house', 'screenhouse', 'transfer', 'bunker-bay'].includes(k)) {
      data = buildMultiFloorBuilding3D(world, scene, state3d);
      controlsMode = 'structure';
    } else if (k === 'conveyor' || k === 'feeder') {
      data = buildDetailedConveyor3D(world, scene, state3d);
      controlsMode = 'universal';
    } else if (py3d?.buildUniversalEquipmentScene3D) {
      data = py3d.buildUniversalEquipmentScene3D(scene, state3d);
      controlsMode = 'universal';
    } else {
      data = buildMultiFloorBuilding3D(world, scene, state3d);
      controlsMode = 'structure';
    }

    // Normalize every item cleanly with unique part_key & normalized 5-discipline network
    const items = (data.items || []).map((it, idx) => ({
      ...it,
      partIdx: idx,
      part_key: it.part_key || `${it.entity_id || entityId}#${idx}`,
      entity_id: it.entity_id || entityId,
      network: normNetwork(it.network, it.kind, it.label)
    }));

    return {
      entityId,
      scene,
      kind: k,
      controlsMode,
      items,
      dimLines: data.dimLines || [],
      telemetry: data.telemetry || []
    };
  }

  // Native Continuum WebGL2 Renderer for 1:1 Equipment & Structure Breakdowns
  class EquipmentBreakdownGL {
    constructor(canvas, callbacks = {}) {
      this.canvas = canvas;
      this.cb = callbacks;
      this.gl = canvas.getContext('webgl2', { antialias: true, alpha: false, preserveDrawingBuffer: true })
        || canvas.getContext('webgl', { antialias: true, alpha: false, preserveDrawingBuffer: true })
        || canvas.getContext('experimental-webgl', { antialias: true, alpha: false, preserveDrawingBuffer: true });
      this.is2DFallback = !this.gl;
      this.ctx2d = this.is2DFallback ? canvas.getContext('2d') : null;

      this.yaw = 0.56;
      this.pitch = 0.30;
      this.distance = 45;
      this.target = [0, 6, 0];
      this.fitTarget = [0, 6, 0];
      this.fitDistance = 45;
      this.flyGoal = null;
      this.disposed = false;
      this.buffers = [];
      this.items = [];
      this.dimLines = [];
      this.hovered = null;
      this.externalHoverKey = null;
      this.selectedEntityId = null;
      this.selectedPartKey = null;
      this.sceneData = null;
      this.ui = {};
      this.rafId = null;

      if (this.gl) this._initGL();
      this._bindEvents();
      this.ro = new ResizeObserver(() => this.draw());
      this.ro.observe(canvas);
    }

    _initGL() {
      const gl = this.gl;
      const vs = `
        attribute vec3 aPos;
        attribute vec3 aNorm;
        uniform vec3 uEye, uRight, uUp, uFwd;
        uniform float uAspect, uNear, uFar;
        varying vec3 vNorm, vWorld, vView;
        void main() {
          vec3 rel = aPos - uEye;
          float z = dot(rel, uFwd);
          float x = dot(rel, uRight);
          float y = dot(rel, uUp);
          float f = 1.7320508;
          gl_Position = vec4(x * f / uAspect, y * f, (z * (uFar + uNear) - 2.0 * uFar * uNear) / (uFar - uNear), z);
          vNorm = aNorm;
          vWorld = aPos;
          vView = -rel;
        }
      `;
      const fs = `
        precision mediump float;
        uniform vec3 uColor;
        uniform float uAlpha;
        uniform float uUnlit;
        uniform float uClipOn;
        uniform float uClipAxis;
        uniform float uClipVal;
        varying vec3 vNorm, vWorld, vView;
        void main() {
          if (uClipOn > 0.5) {
            float coord = uClipAxis < 0.5 ? vWorld.x : (uClipAxis < 1.5 ? vWorld.y : vWorld.z);
            if (coord > uClipVal) discard;
          }
          if (uUnlit > 0.5) {
            gl_FragColor = vec4(uColor, uAlpha);
            return;
          }
          vec3 n = normalize(vNorm + vec3(0.00001));
          vec3 vd = normalize(vView + vec3(0.00001));
          vec3 keyDir = normalize(vec3(0.55, 0.85, 0.45));
          vec3 rimDir = normalize(vec3(-0.60, 0.35, -0.58));
          float diff = abs(dot(n, keyDir)) * 0.52 + max(dot(n, rimDir), 0.0) * 0.22;
          float hemi = 0.5 + 0.5 * n.y;
          vec3 hVec = normalize(keyDir + vd);
          float spec = pow(max(abs(dot(n, hVec)), 0.0), 22.0) * 0.16;
          vec3 amb = mix(vec3(0.30, 0.34, 0.40), vec3(0.52, 0.56, 0.62), hemi);
          vec3 col = uColor * (amb + diff) + vec3(spec);
          if (uClipOn > 0.5) {
            float cutCoord = uClipAxis < 0.5 ? vWorld.x : (uClipAxis < 1.5 ? vWorld.y : vWorld.z);
            float cutEdge = 1.0 - smoothstep(0.0, 0.35, abs(cutCoord - uClipVal));
            col = mix(col, vec3(0.98, 0.65, 0.12), cutEdge * 0.9);
          }
          gl_FragColor = vec4(clamp(col, 0.0, 1.0), uAlpha);
        }
      `;
      const comp = (type, src) => {
        const s = gl.createShader(type);
        gl.shaderSource(s, src);
        gl.compileShader(s);
        return s;
      };
      this.prog = gl.createProgram();
      gl.attachShader(this.prog, comp(gl.VERTEX_SHADER, vs));
      gl.attachShader(this.prog, comp(gl.FRAGMENT_SHADER, fs));
      gl.linkProgram(this.prog);
      this.attr = { pos: gl.getAttribLocation(this.prog, 'aPos'), norm: gl.getAttribLocation(this.prog, 'aNorm') };
      this.uni = {};
      for (const u of ['uEye', 'uRight', 'uUp', 'uFwd', 'uAspect', 'uNear', 'uFar', 'uColor', 'uAlpha', 'uUnlit', 'uClipOn', 'uClipAxis', 'uClipVal']) {
        this.uni[u] = gl.getUniformLocation(this.prog, u);
      }
      gl.enable(gl.DEPTH_TEST);
      gl.disable(gl.CULL_FACE);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    }

    _uploadTriangles(verts) {
      const gl = this.gl;
      const arr = new Float32Array(verts.length * 6);
      for (let i = 0; i < verts.length; i += 3) {
        const a = verts[i], b = verts[i + 1], c = verts[i + 2];
        const n = V3.norm(V3.cross(V3.sub(b, a), V3.sub(c, a)));
        const pts = [a, b, c];
        for (let k = 0; k < 3; k++) {
          const idx = (i + k) * 6;
          arr[idx] = pts[k][0]; arr[idx + 1] = pts[k][1]; arr[idx + 2] = pts[k][2];
          arr[idx + 3] = n[0]; arr[idx + 4] = n[1]; arr[idx + 5] = n[2];
        }
      }
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, arr, gl.STATIC_DRAW);
      this.buffers.push(buf);
      return { buf, count: verts.length, lines: false };
    }

    _uploadLines(verts) {
      const gl = this.gl;
      const arr = new Float32Array(verts.length * 6);
      for (let i = 0; i < verts.length; i++) {
        const idx = i * 6;
        arr[idx] = verts[i][0]; arr[idx + 1] = verts[i][1]; arr[idx + 2] = verts[i][2];
        arr[idx + 4] = 1;
      }
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, arr, gl.STATIC_DRAW);
      this.buffers.push(buf);
      return { buf, count: verts.length, lines: true };
    }

    loadSceneData(sceneData, ui, resetCamera = false) {
      this.sceneData = sceneData;
      this.ui = ui || {};
      this.selectedEntityId = ui.selectedId || sceneData.entityId;
      if (this.gl) {
        for (const b of this.buffers) this.gl.deleteBuffer(b);
        this.buffers = [];
      }
      this.items = (sceneData.items || []).map(it => {
        let edgeGpu = null;
        if (this.gl) {
          const edgeVerts = [];
          const v = it.vertices;
          for (let i = 0; i + 5 < v.length; i += 6) {
            edgeVerts.push(v[i], v[i + 1], v[i + 1], v[i + 2], v[i + 3], v[i + 4], v[i + 4], v[i + 5]);
          }
          edgeGpu = edgeVerts.length ? this._uploadLines(edgeVerts) : null;
        }
        return {
          ...it,
          gpu: this.gl ? this._uploadTriangles(it.vertices) : null,
          edgeGpu
        };
      });
      this.dimLines = sceneData.dimLines || [];

      if (this.gl) {
        // Compute tight scene bounds for metric floor grid & clip limits
        let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
        for (const it of this.items) {
          for (let k = 0; k < 3; k++) {
            if (it.bbox.lo[k] < lo[k]) lo[k] = it.bbox.lo[k];
            if (it.bbox.hi[k] > hi[k]) hi[k] = it.bbox.hi[k];
          }
        }
        this.bounds = { lo, hi };
        const span = Math.max(18, Math.ceil(Math.max(hi[0] - lo[0], hi[2] - lo[2]) * 0.85));
        const step = span > 55 ? 5 : span > 22 ? 2.5 : 1;
        const cx = Math.round((lo[0] + hi[0]) / 2 / step) * step;
        const cz = Math.round((lo[2] + hi[2]) / 2 / step) * step;
        const gy = Math.min(0, lo[1]) - 0.04;
        const gVerts = [];
        for (let d = -span; d <= span; d += step) {
          gVerts.push([cx - span, gy, cz + d], [cx + span, gy, cz + d], [cx + d, gy, cz - span], [cx + d, gy, cz + span]);
        }
        this.gridGpu = this._uploadLines(gVerts);

        const dimVerts = [];
        for (const dl of this.dimLines) dimVerts.push(dl.a, dl.b);
        this.dimGpu = dimVerts.length ? this._uploadLines(dimVerts) : null;
      }

      if (resetCamera) this.fitView(null, true);
      else this.draw();
    }

    syncState(ui) {
      this.ui = ui || {};
      this.selectedEntityId = ui.selectedId || this.sceneData?.entityId;
      this.draw();
    }

    setExternalHover(partKey) {
      if (this.externalHoverKey === partKey) return;
      this.externalHoverKey = partKey;
      this.draw();
    }

    fitView(focusItem = null, instant = false) {
      const core = this.items.filter(i => !i.isContext);
      const list = focusItem ? [focusItem] : (core.length ? core : this.items);
      if (!list.length) return;
      let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      for (const it of list) {
        for (let k = 0; k < 3; k++) {
          if (it.bbox.lo[k] < lo[k]) lo[k] = it.bbox.lo[k];
          if (it.bbox.hi[k] > hi[k]) hi[k] = it.bbox.hi[k];
        }
      }
      const tgt = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
      const rad = Math.max(2.5, Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2);
      const dist = rad * (focusItem ? 2.1 : 1.72);
      if (!focusItem) {
        this.fitTarget = tgt.slice();
        this.fitDistance = dist;
      }
      if (instant) {
        this.target = tgt;
        this.distance = dist;
        this.flyGoal = null;
        this.draw();
      } else {
        this.flyTo(tgt, dist);
      }
    }

    framePart(keyOrEntityId) {
      const hit = this.items.find(i => i.part_key === keyOrEntityId) || this.items.find(i => i.entity_id === keyOrEntityId);
      if (hit) {
        this.selectedPartKey = hit.part_key;
        this.selectedEntityId = hit.entity_id;
        this.fitView(hit, false);
      }
    }

    flyTo(targetPos, distance, yaw = null, pitch = null) {
      this.flyGoal = { target: targetPos.slice(), distance, yaw: yaw ?? this.yaw, pitch: pitch ?? this.pitch };
      this._ensureLoop();
    }

    setPreset(mode) {
      if (mode === 'iso') { this.flyGoal = { target: this.fitTarget.slice(), distance: this.fitDistance, yaw: 0.56, pitch: 0.30 }; this._ensureLoop(); }
      else if (mode === 'side') { this.flyGoal = { target: this.fitTarget.slice(), distance: this.fitDistance, yaw: 0, pitch: 0.08 }; this._ensureLoop(); }
      else if (mode === 'front') { this.flyGoal = { target: this.fitTarget.slice(), distance: this.fitDistance, yaw: Math.PI / 2, pitch: 0.12 }; this._ensureLoop(); }
      else if (mode === 'top') { this.flyGoal = { target: this.fitTarget.slice(), distance: this.fitDistance * 1.1, yaw: 0, pitch: 1.44 }; this._ensureLoop(); }
      else if (mode === 'fit-selected') {
        const sel = this.items.find(i => i.part_key === this.selectedPartKey) || this.items.find(i => i.entity_id === this.selectedEntityId);
        this.fitView(sel || null, false);
      } else {
        this.fitView(null, false);
      }
    }

    _ensureLoop() {
      if (this.rafId || this.disposed) return;
      const step = () => {
        if (this.disposed) return;
        if (this.flyGoal) {
          const g = this.flyGoal, k = 0.2;
          this.target = V3.lerp(this.target, g.target, k);
          this.distance += (g.distance - this.distance) * k;
          this.yaw += (g.yaw - this.yaw) * k;
          this.pitch += (g.pitch - this.pitch) * k;
          if (V3.len(V3.sub(this.target, g.target)) < 0.08 && Math.abs(this.distance - g.distance) < 0.15 && Math.abs(this.yaw - g.yaw) < 0.01 && Math.abs(this.pitch - g.pitch) < 0.01) {
            this.target = g.target; this.distance = g.distance; this.yaw = g.yaw; this.pitch = g.pitch;
            this.flyGoal = null;
          }
        }
        this.draw();
        if (this.flyGoal) this.rafId = requestAnimationFrame(step);
        else this.rafId = null;
      };
      this.rafId = requestAnimationFrame(step);
    }

    camera() {
      const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
      const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
      const eye = V3.add(this.target, [this.distance * cp * sy, this.distance * sp, this.distance * cp * cy]);
      const forward = V3.norm(V3.sub(this.target, eye));
      const right = V3.norm(V3.cross(forward, [0, 1, 0]));
      const up = V3.norm(V3.cross(right, forward));
      return { eye, forward, right, up };
    }

    project(pt) {
      const c = this.camera();
      const rel = V3.sub(pt, c.eye);
      const z = V3.dot(rel, c.forward);
      if (z <= 0.2) return null;
      const w = this.canvas.clientWidth || 960, h = this.canvas.clientHeight || 560;
      const f = 1.7320508;
      return {
        x: (V3.dot(rel, c.right) * f * h / (2 * w * z) + 0.5) * w,
        y: (0.5 - V3.dot(rel, c.up) * f / (2 * z)) * h,
        z
      };
    }

    raycast(x, y) {
      const w = this.canvas.clientWidth || 1, h = this.canvas.clientHeight || 1;
      const c = this.camera();
      const dir = V3.norm(V3.add(
        c.forward,
        V3.add(V3.mul(c.right, (2 * x - w) / (h * 1.7320508)), V3.mul(c.up, (h - 2 * y) / (h * 1.7320508)))
      ));
      const xray = Boolean(this.ui.xrayMode);
      const clip = this.ui.clip || {};

      const testPool = (pred) => {
        let best = Infinity, hit = null;
        for (const item of this.items) {
          if (!pred(item)) continue;
          const boxT = rayAABB(c.eye, dir, item.bbox.lo, item.bbox.hi);
          if (boxT > best) continue;
          for (let i = 0; i < item.vertices.length; i += 3) {
            const t = rayTriangle(c.eye, dir, item.vertices[i], item.vertices[i + 1], item.vertices[i + 2]);
            if (t !== null && t < best) {
              if (clip.enabled) {
                const hp = V3.add(c.eye, V3.mul(dir, t));
                const cv = clip.axis === 'x' ? hp[0] : clip.axis === 'z' ? hp[2] : hp[1];
                if (cv > Number(clip.offset ?? 28)) continue;
              }
              best = t; hit = item;
            }
          }
        }
        return hit;
      };

      // Pass 1: Non-context functional equipment parts ALWAYS get priority (even inside X-Ray shells)
      const solid = testPool(it => !it.isContext);
      if (solid) return solid;

      // Pass 2: Screen-space proximity tolerance for thin shafts/pipes/switches
      let nearBest = 12, nearHit = null;
      for (const it of this.items) {
        if (it.isContext) continue;
        const pt = this.project(it.centre);
        if (!pt) continue;
        const d2d = Math.hypot(pt.x - x, pt.y - y);
        if (d2d < nearBest) { nearBest = d2d; nearHit = it; }
      }
      if (nearHit) return nearHit;

      // Pass 3: Structural shells / connected context (unless X-Ray is explicitly ghosting them)
      return testPool(it => it.isContext && (!xray || it.entity_id !== this.sceneData?.entityId));
    }

    draw() {
      if (this.disposed) return;
      const c = this.canvas;
      const cw = c.clientWidth || c.parentElement?.clientWidth || 960;
      const ch = c.clientHeight || c.parentElement?.clientHeight || 540;
      if (this.is2DFallback) {
        const ctx = this.ctx2d;
        if (ctx) {
          if (c.width !== cw || c.height !== ch) { c.width = cw; c.height = ch; }
          ctx.fillStyle = document.documentElement.getAttribute('data-theme') === 'light' ? '#f3f3ee' : '#090e14';
          ctx.fillRect(0, 0, cw, ch);
        }
        this._emitFrame(cw, ch);
        return;
      }

      const gl = this.gl;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const width = Math.max(1, Math.round(cw * dpr));
      const height = Math.max(1, Math.round(ch * dpr));
      if (c.width !== width || c.height !== height) { c.width = width; c.height = height; }

      const isDark = document.documentElement.getAttribute('data-theme') !== 'light';
      gl.viewport(0, 0, width, height);
      if (isDark) gl.clearColor(0.038, 0.058, 0.088, 1.0);
      else gl.clearColor(0.942, 0.950, 0.928, 1.0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.useProgram(this.prog);

      const cam = this.camera();
      gl.uniform3fv(this.uni.uEye, cam.eye);
      gl.uniform3fv(this.uni.uRight, cam.right);
      gl.uniform3fv(this.uni.uUp, cam.up);
      gl.uniform3fv(this.uni.uFwd, cam.forward);
      gl.uniform1f(this.uni.uAspect, width / height);
      gl.uniform1f(this.uni.uNear, Math.max(0.15, this.distance / 450));
      gl.uniform1f(this.uni.uFar, Math.max(400, this.distance * 8));

      const clip = this.ui.clip || {};
      gl.uniform1f(this.uni.uClipOn, clip.enabled ? 1.0 : 0.0);
      gl.uniform1f(this.uni.uClipAxis, clip.axis === 'x' ? 0.0 : clip.axis === 'z' ? 2.0 : 1.0);
      gl.uniform1f(this.uni.uClipVal, Number(clip.offset ?? 28));

      const drawBuf = (gpu, color, unlit = 0, alpha = 1.0) => {
        if (!gpu || !gpu.count) return;
        gl.bindBuffer(gl.ARRAY_BUFFER, gpu.buf);
        gl.enableVertexAttribArray(this.attr.pos);
        gl.enableVertexAttribArray(this.attr.norm);
        gl.vertexAttribPointer(this.attr.pos, 3, gl.FLOAT, false, 24, 0);
        gl.vertexAttribPointer(this.attr.norm, 3, gl.FLOAT, false, 24, 12);
        gl.uniform3fv(this.uni.uColor, color);
        gl.uniform1f(this.uni.uUnlit, unlit);
        gl.uniform1f(this.uni.uAlpha, alpha);
        gl.drawArrays(gpu.lines ? gl.LINES : gl.TRIANGLES, 0, gpu.count);
      };

      drawBuf(this.gridGpu, isDark ? [0.16, 0.24, 0.32] : [0.76, 0.81, 0.77], 1, 0.52);
      if (this.ui.showDims && this.dimGpu) {
        drawBuf(this.dimGpu, isDark ? [0.22, 0.78, 0.72] : [0.06, 0.46, 0.43], 1, 0.92);
      }

      const activeNets = this.ui.activeNets instanceof Set ? this.ui.activeNets : null;
      const isDefaultCampusNet = Boolean(activeNets && activeNets.size === 1 && activeNets.has('material'));
      const filterByNet = Boolean(activeNets && activeNets.size > 0 && activeNets.size < 5 && !isDefaultCampusNet);
      const xray = Boolean(this.ui.xrayMode);

      const classify = (item) => {
        const isSel = (this.selectedPartKey && item.part_key === this.selectedPartKey) ||
          (!this.selectedPartKey && this.selectedEntityId && item.entity_id === this.selectedEntityId && item.entity_id !== this.sceneData?.entityId);
        const isHov = (this.hovered && this.hovered.part_key === item.part_key) ||
          (this.externalHoverKey && item.part_key === this.externalHoverKey);
        const netMatch = !filterByNet || activeNets.has(item.network);
        const ghost = (xray && item.isContext) || (!netMatch && !isSel && !isHov);
        let col = item.color;
        let alpha = 1.0;
        if (isSel) col = [0.96, 0.60, 0.12];
        else if (isHov) col = [0.92, 0.74, 0.24];
        else if (ghost) {
          col = isDark ? [0.26, 0.36, 0.44] : [0.68, 0.74, 0.72];
          alpha = xray && item.isContext ? 0.13 : 0.22;
        }
        return { col, alpha, ghost, isSel, isHov };
      };

      // Opaque pass
      gl.depthMask(true);
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(1.0, 1.0);
      for (const item of this.items) {
        const st = classify(item);
        if (st.ghost) continue;
        drawBuf(item.gpu, st.col, 0, st.alpha);
      }
      gl.disable(gl.POLYGON_OFFSET_FILL);

      // CAD wireframe crease pass on opaque parts
      for (const item of this.items) {
        if (!item.edgeGpu) continue;
        const st = classify(item);
        if (st.ghost) continue;
        const eCol = st.isSel ? [0.98, 0.78, 0.36] : st.isHov ? [0.98, 0.86, 0.45]
          : isDark ? item.color.map(v => Math.min(1, v * 0.42)) : item.color.map(v => Math.max(0.08, v * 0.48));
        drawBuf(item.edgeGpu, eCol, 1, st.isSel || st.isHov ? 0.92 : 0.45);
      }

      // Translucent / X-Ray ghost pass
      gl.depthMask(false);
      for (const item of this.items) {
        const st = classify(item);
        if (!st.ghost) continue;
        drawBuf(item.gpu, st.col, 0, st.alpha);
        if (item.edgeGpu) drawBuf(item.edgeGpu, isDark ? [0.30, 0.58, 0.62] : [0.34, 0.50, 0.46], 1, 0.34);
      }
      gl.depthMask(true);

      this._emitFrame(cw, ch);
    }

    _emitFrame(cw, ch) {
      if (!this.cb.onFrame) return;
      const parts = this.items.map(i => ({
        part_key: i.part_key,
        entity_id: i.entity_id,
        label: i.label,
        spec: i.spec,
        network: i.network,
        isContext: i.isContext,
        isSelected: (this.selectedPartKey && i.part_key === this.selectedPartKey) ||
          (!this.selectedPartKey && this.selectedEntityId === i.entity_id && i.entity_id !== this.sceneData?.entityId),
        screen: this.project(i.centre)
      }));
      const dims = this.dimLines.map(d => ({
        label: d.label,
        mid: this.project(V3.lerp(d.a, d.b, 0.5))
      }));
      this.cb.onFrame({ parts, dims, cw, ch });
    }

    _bindEvents() {
      const c = this.canvas;
      this.abort = new AbortController();
      const opts = { signal: this.abort.signal };
      let drag = null;

      c.addEventListener('pointerdown', e => {
        c.setPointerCapture(e.pointerId);
        this.flyGoal = null;
        drag = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, pan: e.button === 2 || e.shiftKey };
      }, opts);

      c.addEventListener('pointermove', e => {
        const r = c.getBoundingClientRect();
        if (!drag) {
          const hit = this.raycast(e.clientX - r.left, e.clientY - r.top);
          c.style.cursor = hit ? 'pointer' : 'grab';
          if (hit?.part_key !== this.hovered?.part_key) {
            this.hovered = hit;
            this.draw();
            if (this.cb.onHover) this.cb.onHover(hit, e.clientX - r.left, e.clientY - r.top);
          } else if (hit && this.cb.onHover) {
            this.cb.onHover(hit, e.clientX - r.left, e.clientY - r.top);
          }
          return;
        }
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (drag.pan) {
          const cam = this.camera(), sc = this.distance / Math.max(220, c.clientHeight);
          this.target = V3.add(this.target, V3.add(V3.mul(cam.right, -dx * sc), V3.mul(cam.up, dy * sc)));
        } else {
          this.yaw -= dx * 0.0075;
          this.pitch = Math.max(-1.25, Math.min(1.45, this.pitch + dy * 0.0075));
        }
        drag.x = e.clientX; drag.y = e.clientY;
        this.draw();
      }, opts);

      c.addEventListener('pointerup', e => {
        if (drag && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 5) {
          const r = c.getBoundingClientRect();
          const hit = this.raycast(e.clientX - r.left, e.clientY - r.top);
          if (hit) {
            this.selectedPartKey = hit.part_key;
            this.selectedEntityId = hit.entity_id;
            this.draw();
            if (this.cb.onSelect) this.cb.onSelect(hit);
          }
        }
        drag = null;
      }, opts);

      c.addEventListener('pointerleave', () => {
        if (this.hovered) {
          this.hovered = null;
          this.draw();
          if (this.cb.onHover) this.cb.onHover(null, 0, 0);
        }
      }, opts);

      c.addEventListener('dblclick', e => {
        const r = c.getBoundingClientRect();
        const hit = this.raycast(e.clientX - r.left, e.clientY - r.top);
        if (hit && this.cb.onDrill) this.cb.onDrill(hit);
      }, opts);

      c.addEventListener('contextmenu', e => e.preventDefault(), opts);
      c.addEventListener('wheel', e => {
        e.preventDefault();
        this.flyGoal = null;
        this.distance = Math.max(3, Math.min(280, this.distance * Math.exp(e.deltaY * 0.0011)));
        this.draw();
      }, { ...opts, passive: false });
    }

    dispose() {
      if (this.disposed) return;
      this.disposed = true;
      if (this.rafId) cancelAnimationFrame(this.rafId);
      this.abort?.abort();
      this.ro?.disconnect();
      if (this.gl) {
        for (const b of this.buffers) this.gl.deleteBuffer(b);
        if (this.prog) this.gl.deleteProgram(this.prog);
        this.gl.getExtension('WEBGL_lose_context')?.loseContext();
      }
      this.buffers = [];
    }
  }

  root.ContinuumEquipment3D = {
    buildEquipmentSceneData,
    EquipmentBreakdownGL
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
