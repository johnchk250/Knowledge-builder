/* Maitree CHP Continuum — Next-Gen WebGL2 Campus, Glass-Box X-Ray & Section-Cut Engine */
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

  // Geometry primitives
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
  function addCylinder(tris, p0, p1, r0, r1 = r0, segs = 12) {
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
  function addStockpile(tris, cx, cy, cz, len, height, width) {
    const x0 = cx - len / 2, x1 = cx + len / 2;
    const hw = width / 2;
    const segs = 6;
    for (let i = 0; i < segs; i++) {
      const t0 = i / segs, t1 = (i + 1) / segs;
      const xa = x0 + (x1 - x0) * t0, xb = x0 + (x1 - x0) * t1;
      const f0 = Math.min(1, Math.max(0.25, Math.min(t0, 1 - t0) * 4));
      const f1 = Math.min(1, Math.max(0.25, Math.min(t1, 1 - t1) * 4));
      const l0 = [xa, cy, cz - hw * (0.4 + 0.6 * f0)], r0 = [xa, cy, cz + hw * (0.4 + 0.6 * f0)], m0 = [xa, cy + height * f0, cz];
      const l1 = [xb, cy, cz - hw * (0.4 + 0.6 * f1)], r1 = [xb, cy, cz + hw * (0.4 + 0.6 * f1)], m1 = [xb, cy + height * f1, cz];
      pushQuad(tris, l0, l1, m1, m0);
      pushQuad(tris, m0, m1, r1, r0);
      if (i === 0) tris.push(l0, m0, r0);
      if (i === segs - 1) tris.push(r1, m1, l1);
    }
  }
  function addBoxWireframe(edges, cx, cy, cz, sx, sy, sz) {
    const hx = sx / 2, hy = sy / 2, hz = sz / 2;
    const p = [
      [cx - hx, cy - hy, cz - hz], [cx + hx, cy - hy, cz - hz], [cx + hx, cy + hy, cz - hz], [cx - hx, cy + hy, cz - hz],
      [cx - hx, cy - hy, cz + hz], [cx + hx, cy - hy, cz + hz], [cx + hx, cy + hy, cz + hz], [cx - hx, cy + hy, cz + hz]
    ];
    const pairs = [[0,1],[1,2],[2,3],[3,0],[4,5],[5,6],[6,7],[7,4],[0,4],[1,5],[2,6],[3,7]];
    for (const [a, b] of pairs) edges.push(p[a], p[b]);
  }

  function buildCampusGeometry(world, state) {
    const items = [];
    const envItems = [];
    const flowLines = [];
    const { placements, campusEdges } = world;
    const kin = state.kin || {};
    const explode = state.exploded ? 1 : 0;
    // Auto-open parent building glass-box if user explicitly focused it OR selected an equipment inside it
    let focusId = state.focusId || null;
    if (!focusId && state.selectedId && world.resolveParentEnclosure) {
      const enc = world.resolveParentEnclosure(state.selectedId);
      if (enc && enc.id !== state.selectedId) focusId = enc.id;
    }

    const pushMesh = (id, label, kind, tris, color, options = {}) => {
      if (!tris.length) return;
      let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      for (const v of tris) {
        for (let k = 0; k < 3; k++) {
          if (v[k] < lo[k]) lo[k] = v[k];
          if (v[k] > hi[k]) hi[k] = v[k];
        }
      }
      const centre = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
      const rec = {
        id,
        label,
        kind,
        color,
        centre,
        bbox: { lo, hi },
        vertices: tris,
        wireVertices: options.wireVertices || null,
        translucent: Boolean(options.translucent),
        isEnclosure: Boolean(options.isEnclosure),
        isInterior: Boolean(options.isInterior),
        labelPriority: options.labelPriority ?? 1,
        stream: options.stream || null,
        netAnchor: options.netAnchor || null,
        isEnv: Boolean(options.isEnv),
        anchorY: options.anchorY ?? hi[1] + 2
      };
      if (options.isEnv) envItems.push(rec);
      else items.push(rec);
    };

    // 1. Site Environment: Pussur River, Moored Coal Vessel Silhouette & Plant Berm Slab (Context only, non-pickable)
    const riverTris = [];
    addBox(riverTris, 24, -2.5, 315, 420, 2.0, 95);
    pushMesh('__env_river', 'Pussur River', 'env', riverTris, [0.06, 0.22, 0.34], { isEnv: true });

    const vesselTris = [];
    addBox(vesselTris, 22, 2.2, 304, 140, 8.5, 22);
    addBox(vesselTris, 78, 9.5, 304, 18, 8.0, 18); // Aft superstructure
    pushMesh('__env_vessel', '25,000 DWT Coal Carrier', 'env', vesselTris, [0.16, 0.22, 0.28], { isEnv: true });

    const groundTris = [];
    addBox(groundTris, 0, -0.6, -30, 560, 1.2, 635);
    pushMesh('__env_ground', 'Maitree CHP Site Grade', 'env', groundTris, [0.11, 0.15, 0.19], { isEnv: true });

    // 2. Build Campus Geometry for every placed primary entity
    const majorSpine = new Set(['EBA-18A', 'EAC-1A', 'EAC-2A', 'EBA-6A', 'EBA-15A', 'EBA-16A', 'EBA-17A', 'EBA-19A']);
    const focusLabelUpper = focusId ? (placements.get(focusId)?.label || '').toUpperCase() : '';
    for (const item of placements.values()) {
      if (item.label === 'Coal Stockpile Yard') continue;
      // Contained items are streamed cleanly via compileInterior when their building is focused,
      // OR shown directly when global X-Ray is enabled (unless their own building is already streaming interior)
      if (item.containerLabel) {
        if (!state.xrayMode) continue;
        if (focusLabelUpper && item.containerLabel.toUpperCase() === focusLabelUpper) continue;
      }
      const w3 = item.world3d;
      const k = item.kind;
      const isFocused = focusId === item.id;
      const tris = [];
      const wire = [];
      const lp = item.isEnclosure ? 3
        : (k === 'ship' || k === 'stacker' || k === 'reclaimer' || k === 'pile' || majorSpine.has(item.label)) ? 2
        : /^UAX-|^CV-|^QB-|^EAT-|^SNC-|^UEB-/i.test(item.label) ? 0
        : 1;

      if (w3.mode === 'conveyor') {
        const p0 = w3.from, p1 = w3.to;
        // Belt gallery bridge
        addOrientedBox(tris, p0, p1, 3.2, 2.2, [0, 1, 0]);
        // Support trestles at 22%, 50%, 78%
        for (const t of [0.22, 0.5, 0.78]) {
          const mp = V3.lerp(p0, p1, t);
          if (mp[1] > 3.5) addBox(tris, mp[0], mp[1] / 2, mp[2], 1.1, mp[1], 1.1);
        }
        // VGTU / HGTU tower accent on long inclined galleries
        if (Math.abs(p1[1] - p0[1]) > 15) {
          const tp = V3.lerp(p0, p1, 0.35);
          addBox(tris, tp[0], tp[1] / 2, tp[2], 2.8, tp[1] + 4, 2.8);
          addBoxWireframe(wire, tp[0], tp[1] / 2, tp[2], 2.8, tp[1] + 4, 2.8);
        }
        const col = item.stream === 'A' ? [0.76, 0.56, 0.24] : item.stream === 'B' ? [0.16, 0.64, 0.58] : [0.34, 0.52, 0.48];
        pushMesh(item.id, item.label, k, tris, col, { stream: item.stream, wireVertices: wire, labelPriority: lp, anchorY: Math.max(p0[1], p1[1]) + 3 });
        flowLines.push({ id: item.id, from: p0, to: p1, stream: item.stream, network: 'material' });
        continue;
      }

      const { x, y, z, w, h, d } = w3;
      if (k === 'ship') {
        const tx = isFocused ? Number(kin.travelM || 0) * 0.4 : 0;
        const luffRad = isFocused ? ((Number(kin.boomLuffDeg || 0) * Math.PI) / 180) : 0.08;
        const trolleyT = isFocused ? (Number(kin.trolleyX ?? -18) + 32) / 44 : 0.45;
        const grabH = isFocused ? Number(kin.grabHoistM ?? 6) : 6;
        const ux = x + tx;
        for (const lx of [-8, 8]) {
          for (const lz of [-8, 8]) addBox(tris, ux + lx, 11, z + lz, 1.8, 22, 1.8);
        }
        addBox(tris, ux, 22, z, 20, 4.5, 20);
        addBox(tris, ux, 33, z - 2, 14, 18, 12);
        addBoxWireframe(wire, ux, 33, z - 2, 14, 18, 12);
        const bStart = [ux, 24, z + 6];
        const bEnd = [ux, 24 + Math.sin(luffRad) * 30, z + 6 + Math.cos(luffRad) * 30];
        addOrientedBox(tris, bStart, bEnd, 4.2, 2.4, [0, 1, 0]);
        addOrientedBox(tris, [ux, 42, z - 2], bEnd, 0.8, 0.8, [1, 0, 0]);
        const gp = V3.lerp([ux, 24, z - 4], bEnd, trolleyT);
        addBox(tris, gp[0], gp[1] - 1.5, gp[2], 3.2, 1.6, 3.2);
        addCylinder(tris, [gp[0], gp[1] - 2, gp[2]], [gp[0], Math.max(2, gp[1] - 16 + grabH * 0.4), gp[2]], 0.35, 0.35, 8);
        addBox(tris, gp[0], Math.max(2, gp[1] - 16 + grabH * 0.4), gp[2], 3.8, 3.2, 3.8);
        pushMesh(item.id, item.label, k, tris, [0.82, 0.56, 0.22], { wireVertices: wire, labelPriority: lp, anchorY: 45 });
      } else if (k === 'stacker') {
        const slewRad = ((isFocused ? Number(kin.slewDeg ?? 48) : 48) * Math.PI) / 180;
        const luffRad = ((isFocused ? Number(kin.luffDeg ?? 8) : 8) * Math.PI) / 180;
        const tx = isFocused ? Number(kin.travelM || 0) : 0;
        const sx = x + tx;
        addBox(tris, sx, 3.0, z, 10, 6, 8.4);
        addCylinder(tris, [sx, 6, z], [sx, 8.2, z], 2.8, 2.8, 16);
        addBox(tris, sx, 11.5, z, 7, 5, 6);
        addBoxWireframe(wire, sx, 3.0, z, 10, 6, 8.4);
        const bLen = 36;
        const bx = sx + Math.cos(slewRad) * Math.cos(luffRad) * bLen;
        const by = 8.5 + Math.sin(luffRad) * bLen;
        const bz = z + Math.sin(slewRad) * Math.cos(luffRad) * bLen;
        addOrientedBox(tris, [sx, 8.5, z], [bx, by, bz], 2.8, 2.2, [0, 1, 0]);
        pushMesh(item.id, item.label, k, tris, [0.85, 0.62, 0.20], { wireVertices: wire, labelPriority: lp, anchorY: 18 });
      } else if (k === 'reclaimer') {
        const tx = isFocused ? Number(kin.travelM || 0) : 0;
        const rx = x + tx;
        addBox(tris, rx, 11, z - 16, 4.5, 22, 4.5);
        addBox(tris, rx, 11, z + 16, 4.5, 22, 4.5);
        addBox(tris, rx, 21.5, z, 5.2, 3.2, 36);
        addBoxWireframe(wire, rx, 21.5, z, 5.2, 3.2, 36);
        const mRad = ((isFocused ? Number(kin.mainBoomDeg ?? -14) : -14) * Math.PI) / 180;
        addOrientedBox(tris, [rx, 18, z - 12], [rx + 6, 18 + Math.sin(mRad) * 26, z + 10], 2.6, 2.0, [1, 0, 0]);
        pushMesh(item.id, item.label, k, tris, [0.22, 0.68, 0.60], { wireVertices: wire, labelPriority: lp, anchorY: 25 });
      } else if (k === 'pile') {
        addStockpile(tris, x, 0, z, w, h, d);
        pushMesh(item.id, item.label, k, tris, [0.18, 0.21, 0.24], { labelPriority: lp, anchorY: h + 2 });
      } else if (k === 'shed') {
        addBox(tris, x, h * 0.5, z - d / 2, w, h, 0.8);
        addBox(tris, x, h * 0.5, z + d / 2, w, h, 0.8);
        addBox(tris, x, h, z, w, 1.4, d + 1);
        addBoxWireframe(wire, x, h / 2, z, w, h, d);
        pushMesh(item.id, item.label, k, tris, [0.35, 0.50, 0.58], { translucent: true, wireVertices: wire, labelPriority: lp, anchorY: h + 2 });
      } else if (item.isEnclosure) {
        const glassActive = isFocused || state.xrayMode;
        addBox(tris, x, y + h / 2, z, w, h, d);
        addBoxWireframe(wire, x, y + h / 2, z, w, h, d);
        // Architectural roof details so key houses read cleanly from campus orbit
        if (k === 'silo-house' && !glassActive) {
          addCylinder(tris, [x - 8, y + h, z], [x - 8, y + h + 4.5, z], 6.0, 6.0, 16);
          addCylinder(tris, [x + 8, y + h, z], [x + 8, y + h + 4.5, z], 6.0, 6.0, 16);
        } else if ((k === 'crusher-house' || k === 'screenhouse') && !glassActive) {
          addBox(tris, x, y + h + 2.2, z, w * 0.62, 4.4, d * 0.72);
          addBoxWireframe(wire, x, y + h + 2.2, z, w * 0.62, 4.4, d * 0.72);
        } else if (k === 'bunker-bay' && !glassActive) {
          addBox(tris, x, y + h + 3.0, z, w * 0.94, 6.0, d * 0.58);
          addBoxWireframe(wire, x, y + h + 3.0, z, w * 0.94, 6.0, d * 0.58);
        }
        const col = k === 'bunker-bay' ? [0.28, 0.48, 0.56] : k === 'silo-house' ? [0.30, 0.54, 0.50] : k === 'crusher-house' ? [0.58, 0.44, 0.28] : [0.34, 0.50, 0.44];
        pushMesh(item.id, item.label, k, tris, col, { translucent: glassActive, isEnclosure: true, wireVertices: wire, labelPriority: lp, anchorY: y + h + 5 });
      } else if (item.netAnchor === 'electrical') {
        addBox(tris, x, y + h / 2, z, w, h, d);
        addBoxWireframe(wire, x, y + h / 2, z, w, h, d);
        pushMesh(item.id, item.label, k, tris, [0.24, 0.50, 0.86], { netAnchor: 'electrical', wireVertices: wire, labelPriority: lp, anchorY: y + h + 2 });
      } else if (item.netAnchor === 'utility') {
        addBox(tris, x, y + h / 2, z, w, h, d);
        addCylinder(tris, [x - w * 0.25, y + h, z], [x - w * 0.25, y + h + 3, z], 1.5, 1.5, 12);
        addBoxWireframe(wire, x, y + h / 2, z, w, h, d);
        pushMesh(item.id, item.label, k, tris, [0.12, 0.68, 0.78], { netAnchor: 'utility', wireVertices: wire, labelPriority: lp, anchorY: y + h + 4 });
      } else if (k === 'bunker' || k === 'silo') {
        addCylinder(tris, [x, y + h * 0.25, z], [x, y + h, z], w * 0.48, w * 0.48, 16);
        addCylinder(tris, [x, y, z], [x, y + h * 0.25, z], w * 0.16, w * 0.48, 16);
        pushMesh(item.id, item.label, k, tris, [0.46, 0.58, 0.54], { isInterior: Boolean(item.containerLabel), labelPriority: lp, anchorY: y + h + 2 });
      } else {
        addBox(tris, x, y + h / 2, z, w, h, d);
        addBoxWireframe(wire, x, y + h / 2, z, w, h, d);
        const col = k === 'gate' ? [0.85, 0.62, 0.22] : k === 'weigher' || k === 'detector' || k === 'electromagnet' || k === 'radiation-source' ? [0.36, 0.66, 0.88] : [0.44, 0.56, 0.52];
        pushMesh(item.id, item.label, k, tris, col, { wireVertices: wire, isInterior: Boolean(item.containerLabel), labelPriority: lp, anchorY: y + h + 2 });
      }
    }

    // 3. Stream internal gravity-aligned equipment inside focused enclosure (or auto-opened parent enclosure)
    if (focusId) {
      const focusItem = placements.get(focusId);
      if (focusItem && focusItem.isEnclosure) {
        const interior = window.SpatialCompiler.compileInterior(world, focusId, kin);
        if (interior) {
          const bx = focusItem.world3d.x, bz = focusItem.world3d.z;
          interior.decks.forEach((dk, di) => {
            const dTris = [];
            const exY = explode * (di - 1.5) * 3.5;
            addBox(dTris, bx, dk.y + exY, bz, dk.w, 0.35, dk.d);
            pushMesh(focusId, dk.label, 'deck', dTris, [0.38, 0.48, 0.54], { isEnv: true, translucent: true });
          });
          interior.chutes.forEach((ch, ci) => {
            const cTris = [];
            addOrientedBox(cTris, [bx + ch.from[0], ch.from[1], bz + ch.from[2]], [bx + ch.to[0], ch.to[1], bz + ch.to[2]], 1.4, 1.4, [1, 0, 0]);
            pushMesh(focusId, `Chute ${ci + 1}`, 'chute', cTris, [0.68, 0.54, 0.32], { isEnv: true });
          });
          interior.items.forEach((sub, si) => {
            const sTris = [];
            const sWire = [];
            const ex = explode ? [(si % 2 === 0 ? -1 : 1) * 3.5, (si % 3) * 1.5, 0] : [0, 0, 0];
            const px = bx + sub.x + ex[0], py = sub.y + ex[1], pz = bz + sub.z + ex[2];
            if (sub.shape === 'cylinder') {
              addCylinder(sTris, [px, py - sub.sy / 2, pz], [px, py + sub.sy / 2, pz], sub.sx * 0.45, sub.sx * 0.45, 16);
            } else {
              addBox(sTris, px, py, pz, sub.sx, sub.sy, sub.sz);
              addBoxWireframe(sWire, px, py, pz, sub.sx, sub.sy, sub.sz);
            }
            const col = sub.network === 'control' ? [0.88, 0.62, 0.22] : sub.network === 'mechanical' ? [0.62, 0.42, 0.88] : [0.22, 0.72, 0.64];
            pushMesh(sub.id, sub.label, sub.network, sTris, col, { wireVertices: sWire, isInterior: true, labelPriority: 4, anchorY: py + sub.sy / 2 + 1.5 });
          });
        }
      }
    }

    // 4. Cross-discipline network arcs for active non-material layers & blast radius
    const activeNets = state.activeNets || new Set(['material']);
    for (const ce of campusEdges) {
      if (ce.network === 'material') continue;
      if (!activeNets.has(ce.network) && !(state.blast && state.blast.hostEdges.has(`${ce.from}>${ce.to}|${ce.network}`))) continue;
      const u = placements.get(ce.from), v = placements.get(ce.to);
      if (!u || !v) continue;
      const p0 = [u.world3d.x, (u.world3d.y || 0) + (u.world3d.h || 6) * 0.6, u.world3d.z];
      const p1 = [v.world3d.x, (v.world3d.y || 0) + (v.world3d.h || 6) * 0.6, v.world3d.z];
      flowLines.push({ id: `${ce.from}>${ce.to}|${ce.network}`, from: p0, to: p1, network: ce.network, isBlast: Boolean(state.blast?.hostEdges.has(`${ce.from}>${ce.to}|${ce.network}`)) });
    }

    return { items, envItems, flowLines, activeFocusId: focusId };
  }

  class ContinuumCampusGL {
    constructor(canvas, callbacks = {}) {
      this.canvas = canvas;
      this.cb = callbacks;
      this.gl = canvas.getContext('webgl2', { antialias: true, alpha: false, preserveDrawingBuffer: true })
        || canvas.getContext('webgl', { antialias: true, alpha: false, preserveDrawingBuffer: true })
        || canvas.getContext('experimental-webgl', { antialias: true, alpha: false, preserveDrawingBuffer: true });
      this.is2DFallback = !this.gl;
      this.ctx2d = this.is2DFallback ? canvas.getContext('2d') : null;

      this.yaw = 0.62;
      this.pitch = 0.48;
      this.distance = 360;
      this.target = [0, 12, -20];
      this.flyGoal = null;
      this.disposed = false;
      this.buffers = [];
      this.items = [];
      this.envItems = [];
      this.flowLines = [];
      this.hovered = null;
      this.state = {};
      this.flowPhase = 0;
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
        varying vec3 vNorm, vWorld;
        varying float vDepth;
        void main() {
          vec3 rel = aPos - uEye;
          float z = dot(rel, uFwd);
          float x = dot(rel, uRight);
          float y = dot(rel, uUp);
          float f = 1.7320508;
          gl_Position = vec4(x * f / uAspect, y * f, (z * (uFar + uNear) - 2.0 * uFar * uNear) / (uFar - uNear), z);
          vNorm = aNorm;
          vWorld = aPos;
          vDepth = z;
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
        uniform float uDark;
        varying vec3 vNorm, vWorld;
        varying float vDepth;
        void main() {
          if (uClipOn > 0.5) {
            float coord = uClipAxis < 0.5 ? vWorld.x : (uClipAxis < 1.5 ? vWorld.y : vWorld.z);
            if (coord > uClipVal) discard;
          }
          if (uUnlit > 0.5) {
            gl_FragColor = vec4(uColor, uAlpha);
            return;
          }
          vec3 n = normalize(vNorm);
          vec3 keyDir = normalize(vec3(0.55, 0.80, 0.45));
          vec3 rimDir = normalize(vec3(-0.65, 0.35, -0.55));
          float hemi = 0.5 + 0.5 * n.y;
          float diff = max(dot(n, keyDir), 0.0) * 0.62 + max(dot(n, rimDir), 0.0) * 0.22;
          vec3 amb = mix(vec3(0.24, 0.28, 0.34), vec3(0.46, 0.52, 0.58), hemi);
          vec3 col = uColor * (amb + diff);
          if (uClipOn > 0.5) {
            float cutCoord = uClipAxis < 0.5 ? vWorld.x : (uClipAxis < 1.5 ? vWorld.y : vWorld.z);
            float cutEdge = 1.0 - smoothstep(0.0, 0.85, abs(cutCoord - uClipVal));
            col = mix(col, vec3(0.98, 0.65, 0.12), cutEdge * 0.85);
          }
          float fogT = clamp((vDepth - 380.0) / 760.0, 0.0, 0.52);
          vec3 fogCol = uDark > 0.5 ? vec3(0.035, 0.055, 0.082) : vec3(0.93, 0.94, 0.91);
          gl_FragColor = vec4(mix(col, fogCol, fogT), uAlpha);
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
      this.attr = {
        pos: gl.getAttribLocation(this.prog, 'aPos'),
        norm: gl.getAttribLocation(this.prog, 'aNorm')
      };
      this.uni = {};
      for (const u of ['uEye', 'uRight', 'uUp', 'uFwd', 'uAspect', 'uNear', 'uFar', 'uColor', 'uAlpha', 'uUnlit', 'uClipOn', 'uClipAxis', 'uClipVal', 'uDark']) {
        this.uni[u] = gl.getUniformLocation(this.prog, u);
      }
      gl.enable(gl.DEPTH_TEST);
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

    _saveCam() {
      if (!this.state || !this.state.camera) return;
      const cam = this.state.camera;
      cam.target = this.target.slice();
      cam.distance = this.distance;
      cam.yaw = this.yaw;
      cam.pitch = this.pitch;
      cam.flyGoal = this.flyGoal ? { ...this.flyGoal, target: this.flyGoal.target.slice() } : null;
    }

    _geomSignature(world, state) {
      let focusId = state.focusId || null;
      if (!focusId && state.selectedId && world?.resolveParentEnclosure) {
        const enc = world.resolveParentEnclosure(state.selectedId);
        if (enc && enc.id !== state.selectedId) focusId = enc.id;
      }
      const k = state.kin || {};
      const nets = state.activeNets ? [...state.activeNets].sort().join(',') : 'material';
      const bKey = state.blast ? `${state.blast.originId}:${state.blast.hostEdges.size}` : '';
      return `${world?.version || 0}|${focusId || ''}|${state.xrayMode ? 1 : 0}|${state.exploded ? 1 : 0}|${nets}|${bKey}|${k.slewDeg ?? ''}|${k.luffDeg ?? ''}|${k.travelM ?? ''}|${k.trolleyX ?? ''}|${k.grabHoistM ?? ''}|${k.boomLuffDeg ?? ''}|${k.mainBoomDeg ?? ''}`;
    }

    setScene(world, state, forceRebuild = false) {
      this.world = world;
      this.state = state;
      if (!this._camInitialized && state?.camera) {
        this.target = state.camera.target.slice();
        this.distance = state.camera.distance;
        this.yaw = state.camera.yaw;
        this.pitch = state.camera.pitch;
        this.flyGoal = state.camera.flyGoal ? { ...state.camera.flyGoal, target: state.camera.flyGoal.target.slice() } : null;
        this._camInitialized = true;
      }
      const sig = this._geomSignature(world, state);
      if (forceRebuild || sig !== this._lastGeomSig || !this.items.length) {
        this._lastGeomSig = sig;
        if (this.gl) {
          for (const b of this.buffers) this.gl.deleteBuffer(b);
          this.buffers = [];
        }
        const built = buildCampusGeometry(world, state);
        this.activeFocusId = built.activeFocusId || null;
        this.items = built.items.map(it => ({
          ...it,
          gpu: this.gl ? this._uploadTriangles(it.vertices) : null,
          wireGpu: this.gl && it.wireVertices?.length ? this._uploadLines(it.wireVertices) : null
        }));
        this.envItems = built.envItems.map(it => ({
          ...it,
          gpu: this.gl ? this._uploadTriangles(it.vertices) : null,
          wireGpu: this.gl && it.wireVertices?.length ? this._uploadLines(it.wireVertices) : null
        }));
        this.flowLines = built.flowLines;

        // Build campus grid
        if (this.gl) {
          const gVerts = [];
          for (let x = -280; x <= 280; x += 40) gVerts.push([x, 0.05, -350], [x, 0.05, 320]);
          for (let z = -340; z <= 320; z += 40) gVerts.push([-280, 0.05, z], [280, 0.05, z]);
          this.gridGpu = this._uploadLines(gVerts);
          this.pulseBuf = this.gl.createBuffer();
          this.buffers.push(this.pulseBuf);
        }
      }

      const needsLoop = Boolean(this.flyGoal || state.simActive || state.blast || state.kin?.animating);
      this._ensureLoop(needsLoop);
      this.draw();
    }

    _ensureLoop(active) {
      if (active && !this.rafId) {
        const step = () => {
          if (this.disposed) return;
          this.flowPhase = (this.flowPhase + 0.025) % 100;
          if (this.flyGoal) this._stepFly();
          this.draw();
          if (this.flyGoal || this.state.simActive || this.state.blast || this.state.kin?.animating) {
            this.rafId = requestAnimationFrame(step);
          } else {
            this.rafId = null;
          }
        };
        this.rafId = requestAnimationFrame(step);
      }
    }

    flyTo(targetPos, distance = 85, yaw = null, pitch = null) {
      this.flyGoal = {
        target: targetPos.slice(),
        distance,
        yaw: yaw ?? this.yaw,
        pitch: pitch ?? this.pitch
      };
      this._saveCam();
      this._ensureLoop(true);
    }

    setPreset(name) {
      const presets = {
        campus: { target: [0, 14, -20], distance: 370, yaw: 0.62, pitch: 0.48 },
        jetty: { target: [35, 14, 245], distance: 165, yaw: 0.45, pitch: 0.34 },
        yards: { target: [0, 10, 42], distance: 260, yaw: 0.72, pitch: 0.54 },
        silos: { target: [0, 22, -148], distance: 120, yaw: 0.56, pitch: 0.36 },
        bunkers: { target: [0, 32, -295], distance: 145, yaw: 0.48, pitch: 0.38 },
        plan: { target: [0, 10, -20], distance: 460, yaw: 0.0, pitch: 1.42 },
        side: { target: [0, 22, -20], distance: 420, yaw: Math.PI / 2, pitch: 0.12 }
      };
      const pr = presets[name] || presets.campus;
      this.flyGoal = { ...pr };
      this._saveCam();
      this._ensureLoop(true);
    }

    _stepFly() {
      const g = this.flyGoal;
      if (!g) return;
      const k = 0.18;
      this.target = V3.lerp(this.target, g.target, k);
      this.distance += (g.distance - this.distance) * k;
      this.yaw += (g.yaw - this.yaw) * k;
      this.pitch += (g.pitch - this.pitch) * k;
      if (V3.len(V3.sub(this.target, g.target)) < 0.4 && Math.abs(this.distance - g.distance) < 0.6) {
        this.target = g.target;
        this.distance = g.distance;
        this.yaw = g.yaw;
        this.pitch = g.pitch;
        this.flyGoal = null;
      }
      this._saveCam();
    }

    camera() {
      const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
      const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
      const offset = [this.distance * cp * sy, this.distance * sp, this.distance * cp * cy];
      const eye = V3.add(this.target, offset);
      const forward = V3.norm(V3.sub(this.target, eye));
      const right = V3.norm(V3.cross(forward, [0, 1, 0]));
      const up = V3.norm(V3.cross(right, forward));
      return { eye, forward, right, up };
    }

    project(pt) {
      const c = this.camera();
      const rel = V3.sub(pt, c.eye);
      const z = V3.dot(rel, c.forward);
      if (z <= 0.5) return null;
      const w = this.canvas.clientWidth || 960, h = this.canvas.clientHeight || 560;
      const f = 1.7320508;
      const x = (V3.dot(rel, c.right) * f * h / (2 * w * z) + 0.5) * w;
      const y = (0.5 - V3.dot(rel, c.up) * f / (2 * z)) * h;
      return { x, y, z };
    }

    raycast(x, y) {
      const w = this.canvas.clientWidth || 1, h = this.canvas.clientHeight || 1;
      const c = this.camera();
      const dir = V3.norm(V3.add(
        c.forward,
        V3.add(V3.mul(c.right, (2 * x - w) / (h * 1.7320508)), V3.mul(c.up, (h - 2 * y) / (h * 1.7320508)))
      ));

      const testPool = (pred) => {
        let best = Infinity, hit = null;
        for (const item of this.items) {
          if (!pred(item)) continue;
          const boxT = rayAABB(c.eye, dir, item.bbox.lo, item.bbox.hi);
          if (boxT > best) continue;
          for (let i = 0; i < item.vertices.length; i += 3) {
            const t = rayTriangle(c.eye, dir, item.vertices[i], item.vertices[i + 1], item.vertices[i + 2]);
            if (t !== null && t < best) { best = t; hit = item; }
          }
        }
        return hit;
      };

      // Pass 1: Interior equipment inside opened glass-box buildings ALWAYS gets top picking priority
      const interiorHit = testPool(it => it.isInterior && !it.translucent);
      if (interiorHit) return interiorHit;

      // Pass 2: Solid primary campus equipment & buildings (never blocked by translucent sheds/glass-boxes!)
      const solidHit = testPool(it => !it.translucent && !it.isInterior && it.kind !== 'shed');
      if (solidHit) return solidHit;

      // Pass 3: Screen-space proximity tolerance for thin conveyors, gates & interior items at campus distance
      let nearBest = 14, nearHit = null;
      for (const item of this.items) {
        if (item.translucent || item.kind === 'shed') continue;
        const pt = this.project(item.centre);
        if (!pt) continue;
        const d2d = Math.hypot(pt.x - x, pt.y - y);
        if (d2d < nearBest) { nearBest = d2d; nearHit = item; }
      }
      if (nearHit) return nearHit;

      // Pass 4: Fallback to translucent building glass-boxes (so user can still select the building shell)
      const shellHit = testPool(it => it.isEnclosure && it.translucent);
      if (shellHit) return shellHit;

      // Pass 5: Translucent yard sheds last
      return testPool(it => it.kind === 'shed');
    }

    draw() {
      if (this.disposed) return;
      const c = this.canvas;
      const cw = c.clientWidth || c.parentElement?.clientWidth || 960;
      const ch = c.clientHeight || c.parentElement?.clientHeight || 540;
      if (this.is2DFallback) {
        this._draw2DFallback(cw, ch);
        return;
      }

      const gl = this.gl;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const width = Math.max(1, Math.round(cw * dpr));
      const height = Math.max(1, Math.round(ch * dpr));
      if (c.width !== width || c.height !== height) { c.width = width; c.height = height; }

      const isDark = document.documentElement.getAttribute('data-theme') !== 'light';
      gl.viewport(0, 0, width, height);
      if (isDark) gl.clearColor(0.035, 0.055, 0.082, 1.0);
      else gl.clearColor(0.935, 0.942, 0.915, 1.0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.useProgram(this.prog);

      const cam = this.camera();
      gl.uniform3fv(this.uni.uEye, cam.eye);
      gl.uniform3fv(this.uni.uRight, cam.right);
      gl.uniform3fv(this.uni.uUp, cam.up);
      gl.uniform3fv(this.uni.uFwd, cam.forward);
      gl.uniform1f(this.uni.uAspect, width / height);
      gl.uniform1f(this.uni.uNear, Math.max(0.5, this.distance / 450));
      gl.uniform1f(this.uni.uFar, Math.max(1200, this.distance * 6));
      gl.uniform1f(this.uni.uDark, isDark ? 1.0 : 0.0);

      const clip = this.state.clip || {};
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

      // Ground & grid
      for (const env of this.envItems) {
        if (!env.translucent) {
          let envCol = env.color;
          if (!isDark) {
            envCol = env.id === '__env_river' ? [0.64, 0.78, 0.86]
              : env.id === '__env_ground' ? [0.85, 0.87, 0.83]
              : env.color;
          }
          drawBuf(env.gpu, envCol, 0, 1.0);
        }
      }
      drawBuf(this.gridGpu, isDark ? [0.16, 0.24, 0.32] : [0.76, 0.80, 0.76], 1, 0.55);

      const selId = this.state.selectedId || null;
      const dual = this.state.dual;
      const blast = this.state.blast;
      const activeNets = this.state.activeNets || new Set(['material']);
      const hasFilter = Boolean((dual && this.state.simActive) || blast);

      const resolveStyle = (item) => {
        let col = item.color;
        let alpha = item.translucent ? 0.16 : 1.0;
        const isSel = selId === item.id;
        const isHov = this.hovered?.id === item.id;
        const inA = this.state.simActive && dual?.streamA.nodes.has(item.id);
        const inB = this.state.simActive && dual?.streamB.nodes.has(item.id);
        const isCont = this.state.simActive && dual?.contentions.has(item.id);
        const inBlast = blast && (blast.originId === item.id || blast.visitedHosts.has(item.id));

        if (isCont) col = [0.94, 0.24, 0.24];
        else if (isSel) col = [0.96, 0.62, 0.12];
        else if (inBlast) col = blast.originId === item.id ? [0.96, 0.62, 0.12] : [0.24, 0.54, 0.96];
        else if (inA && !inB) col = [0.94, 0.60, 0.10];
        else if (inB && !inA) col = [0.10, 0.74, 0.66];
        else if (isHov) col = [0.88, 0.72, 0.26];
        else if (hasFilter && !item.translucent) {
          col = isDark ? [0.22, 0.28, 0.34] : [0.68, 0.72, 0.70];
          alpha = 0.45;
        } else if (!activeNets.has('material') && item.netAnchor && !activeNets.has(item.netAnchor)) {
          alpha = 0.22;
        }
        return { col, alpha };
      };

      // Opaque pass
      gl.depthMask(true);
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(1.0, 1.0);
      for (const item of this.items) {
        if (item.translucent) continue;
        const { col, alpha } = resolveStyle(item);
        drawBuf(item.gpu, col, 0, alpha);
      }
      gl.disable(gl.POLYGON_OFFSET_FILL);

      // Translucent Glass-Box pass
      gl.depthMask(false);
      for (const env of this.envItems) {
        if (env.translucent) drawBuf(env.gpu, env.color, 0, 0.22);
      }
      for (const item of this.items) {
        if (!item.translucent) continue;
        const { col, alpha } = resolveStyle(item);
        drawBuf(item.gpu, col, 0, alpha);
      }
      gl.depthMask(true);

      // CAD Wireframe crease lines on Glass-Boxes & electrical anchors
      for (const item of this.items) {
        if (!item.wireGpu) continue;
        const isSel = selId === item.id;
        drawBuf(item.wireGpu, isSel ? [0.96, 0.66, 0.18] : isDark ? [0.32, 0.62, 0.64] : [0.20, 0.42, 0.38], 1, isSel ? 0.95 : 0.45);
      }

      // Animated energy/flow pulses along active corridors & blast-radius arcs
      const pulseVerts = [];
      for (const fl of this.flowLines) {
        const inA = this.state.simActive && dual?.streamA.nodes.has(fl.id);
        const inB = this.state.simActive && dual?.streamB.nodes.has(fl.id);
        const show = inA || inB || fl.isBlast || (fl.network !== 'material' && activeNets.has(fl.network));
        if (!show) continue;
        const t = (this.flowPhase * 0.45) % 1;
        const pMid = V3.lerp(fl.from, fl.to, t);
        const pEnd = V3.lerp(fl.from, fl.to, Math.min(1, t + 0.16));
        pulseVerts.push([fl.from[0], fl.from[1] + 2.5, fl.from[2]], [fl.to[0], fl.to[1] + 2.5, fl.to[2]]);
        pulseVerts.push([pMid[0], pMid[1] + 3.2, pMid[2]], [pEnd[0], pEnd[1] + 3.2, pEnd[2]]);
      }
      if (pulseVerts.length && this.pulseBuf) {
        const arr = new Float32Array(pulseVerts.length * 6);
        for (let i = 0; i < pulseVerts.length; i++) {
          const idx = i * 6;
          arr[idx] = pulseVerts[i][0]; arr[idx + 1] = pulseVerts[i][1]; arr[idx + 2] = pulseVerts[i][2];
          arr[idx + 4] = 1;
        }
        gl.bindBuffer(gl.ARRAY_BUFFER, this.pulseBuf);
        gl.bufferData(gl.ARRAY_BUFFER, arr, gl.DYNAMIC_DRAW);
        const col = blast ? [0.30, 0.66, 1.0] : [0.98, 0.72, 0.18];
        drawBuf({ buf: this.pulseBuf, count: pulseVerts.length, lines: true }, col, 1, 0.92);
      }

      this._emitOverlay(cw, ch);
    }

    _draw2DFallback(cw, ch) {
      const ctx = this.ctx2d;
      if (!ctx) return;
      if (this.canvas.width !== cw || this.canvas.height !== ch) { this.canvas.width = cw; this.canvas.height = ch; }
      const isDark = document.documentElement.getAttribute('data-theme') !== 'light';
      ctx.fillStyle = isDark ? '#090e14' : '#f3f3ee';
      ctx.fillRect(0, 0, cw, ch);
      for (const item of this.items) {
        const pt = this.project(item.centre);
        if (!pt || pt.x < 0 || pt.x > cw || pt.y < 0 || pt.y > ch) continue;
        ctx.fillStyle = this.state.selectedId === item.id ? '#f59e0b' : '#14b8a6';
        ctx.fillRect(pt.x - 5, pt.y - 5, 10, 10);
      }
      this._emitOverlay(cw, ch);
    }

    _emitOverlay(cw, ch) {
      if (!this.cb.onFrame) return;
      const anchors = [];
      const placed = [];
      const selId = this.state.selectedId;
      const blast = this.state.blast;
      const priority = [...this.items].sort((a, b) => {
        const pa = (a.id === selId ? 10 : 0) + (blast?.visitedHosts.has(a.id) ? 5 : 0) + (a.labelPriority || 0);
        const pb = (b.id === selId ? 10 : 0) + (blast?.visitedHosts.has(b.id) ? 5 : 0) + (b.labelPriority || 0);
        return pb - pa;
      });
      const maxLabels = this.distance < 150 ? 22 : 14;
      for (const it of priority) {
        if (this.distance > 170 && it.labelPriority === 0 && it.id !== selId) continue;
        if (anchors.length >= maxLabels && it.id !== selId) continue;
        const pt = this.project([it.centre[0], it.anchorY, it.centre[2]]);
        if (!pt || pt.x < 48 || pt.x > cw - 48 || pt.y < 52 || pt.y > ch - 56) continue;
        if (it.id !== selId && placed.some(b => Math.abs(b.x - pt.x) < 110 && Math.abs(b.y - pt.y) < 28)) continue;
        placed.push(pt);
        anchors.push({
          id: it.id,
          label: it.label,
          x: Math.round(pt.x),
          y: Math.round(pt.y),
          isSelected: it.id === selId,
          isBlast: Boolean(blast?.visitedHosts.has(it.id))
        });
      }
      this.cb.onFrame({ anchors, distance: Math.round(this.distance) });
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
          if (hit?.id !== this.hovered?.id) {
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
          const cam = this.camera(), sc = this.distance / Math.max(240, c.clientHeight);
          this.target = V3.add(this.target, V3.add(V3.mul(cam.right, -dx * sc), V3.mul(cam.up, dy * sc)));
        } else {
          this.yaw -= dx * 0.007;
          this.pitch = Math.max(0.05, Math.min(1.48, this.pitch + dy * 0.007));
        }
        drag.x = e.clientX; drag.y = e.clientY;
        this._saveCam();
        this.draw();
      }, opts);

      c.addEventListener('pointerup', e => {
        if (drag && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 5) {
          const r = c.getBoundingClientRect();
          const hit = this.raycast(e.clientX - r.left, e.clientY - r.top);
          if (hit && this.cb.onSelect) this.cb.onSelect(hit.id);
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
        if (hit && this.cb.onDive) this.cb.onDive(hit.id);
      }, opts);

      c.addEventListener('contextmenu', e => e.preventDefault(), opts);
      c.addEventListener('wheel', e => {
        e.preventDefault();
        this.flyGoal = null;
        this.distance = Math.max(18, Math.min(720, this.distance * Math.exp(e.deltaY * 0.0011)));
        this._saveCam();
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

  root.ContinuumWebGL = { ContinuumCampusGL, buildCampusGeometry };
})(typeof globalThis !== 'undefined' ? globalThis : this);
