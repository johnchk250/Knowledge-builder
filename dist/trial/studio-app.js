/* Maitree CHP Continuum Studio — Zero-Flicker Controller, 3D Campus + 1:1 Equipment 3D Breakdown & Event Wiring */
(function () {
  'use strict';

  const $ = (s, r = document) => r.querySelector(s);
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const clientId = 'ct-' + (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
  let token = '';
  let state = null;
  let world = null;
  let glViewer = null;
  let eqViewer = null;
  let eqSceneData = null;
  let eqAnimRaf = null;
  let toastTimer = null;

  const ui = {
    mode: 'studio',
    workspace: 'plant',
    projection: 'campus3d',
    selectedId: null,
    selectedPartKey: null,
    focusId: null,
    detailId: null,
    activeStage: 'unloading',
    inspTab: 'specs',
    inspWidth: null,
    specQuery: '',
    activeCad: null,
    outlinerOpen: typeof window !== 'undefined' ? window.innerWidth > 960 : true,
    outlinerQuery: '',
    openZones: new Set(['unloading', 'crushing']),
    expandedNodes: new Set(),
    partsDrawerOpen: false,
    showLabels: true,
    showDims: false,
    activeNets: new Set(['material']),
    simActive: false,
    simCfg: { streamA: 'jetty_y3', streamB: 'reclaim_y1_b2' },
    dual: null,
    blast: null,
    xrayMode: false,
    exploded: false,
    camera: { target: [0, 12, -20], distance: 360, yaw: 0.62, pitch: 0.48, flyGoal: null },
    clip: { enabled: false, axis: 'y', offset: 28 },
    kin: { slewDeg: 48, luffDeg: 8, travelM: 0, trolleyX: -16, grabHoistM: 4, boomLuffDeg: 0, mainBoomDeg: -14, auxBoomDeg: -16, actPct: 65, drivePct: 75, openPct: 20, phase: 0, animating: false },
    mapState: { x: 0, y: 0, scale: 0.45, initialized: false },
    loupeState: { x: 0, y: 0, scale: 1 },
    docFacet: 'all',
    docQuery: '',
    vaultDocId: null,
    vaultEvId: null,
    vaultActiveBox: null,
    govTab: 'conflicts',
    govQuery: '',
    triageId: null
  };

  function toast(msg, err = false) {
    const el = $('#ct-toast');
    if (!el) return;
    el.textContent = msg;
    el.className = 'is-show' + (err ? ' is-error' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.className = ''; }, err ? 8000 : 3800);
  }

  async function api(path, body, opts = {}) {
    const headers = { 'X-Workspace': ui.workspace, ...opts.headers };
    if (body !== undefined) {
      headers['X-CHP-Token'] = token;
      if (!(body instanceof File)) {
        headers['Content-Type'] = 'application/json';
        body = JSON.stringify(body);
      }
    }
    const res = await fetch(path, { method: body === undefined ? 'GET' : 'POST', body, headers });
    if (!res.ok) {
      let msg = 'Request failed';
      try { msg = (await res.json()).error || msg; } catch {}
      throw new Error(msg);
    }
    return res.json();
  }

  function applyTheme(theme) {
    const t = theme === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', t);
    try { localStorage.setItem('chp_trial_theme_v1', t); } catch {}
    const lbl = $('#ct-theme-lbl');
    const icoEl = $('#ct-theme-ico');
    if (lbl) lbl.textContent = t === 'dark' ? 'Vellum' : 'OLED';
    if (icoEl && window.ContinuumIcons) icoEl.innerHTML = window.ContinuumIcons.icon(t === 'dark' ? 'sun' : 'moon', 18);
    glViewer?.draw();
    eqViewer?.draw();
  }

  function disposeAllGL() {
    if (eqAnimRaf) { cancelAnimationFrame(eqAnimRaf); eqAnimRaf = null; }
    if (glViewer) { glViewer.dispose(); glViewer = null; }
    if (eqViewer) { eqViewer.dispose(); eqViewer = null; }
  }

  function syncRailAndClassicLink() {
    document.querySelectorAll('.ct-rail-btn[data-mode]').forEach(b => b.classList.toggle('is-active', b.dataset.mode === ui.mode));
    const classic = $('#ct-classic-link');
    if (classic) classic.href = ui.selectedId ? `/#overview?equipment=${encodeURIComponent(ui.selectedId)}` : '/';
    if (state && world) {
      const vc = $('#ct-ver-chip');
      if (vc) vc.textContent = 'v' + world.version;
      const dc = $('#ct-badge-docs');
      if (dc) dc.textContent = String((state.documents || []).length || '');
      const gc = $('#ct-badge-govern');
      const conf = (state.model?.conflicts || []).length;
      if (gc) gc.textContent = conf ? String(conf) : '';
      const oc = $('#ct-badge-ops');
      const openEv = (state.events || []).filter(e => e.current_status === 'open').length;
      if (oc) oc.textContent = openEv ? String(openEv) : '';
    }
    const wsLbl = $('#ct-ws-lbl');
    if (wsLbl) wsLbl.textContent = ui.workspace === 'demo' ? 'Demo' : 'Plant';
  }

  function recomputeSim() {
    if (!world) return;
    ui.dual = ui.simActive ? window.SpatialCompiler.solveDualStreams(world, ui.simCfg) : null;
  }

  function expandAncestorsInOutliner(id) {
    if (!world || !id) return;
    const chain = world.PSM.breadcrumbs(world.p, id);
    for (let i = 0; i < chain.length - 1; i++) ui.expandedNodes.add(chain[i]);
    const enc = world.resolveParentEnclosure?.(id);
    if (enc && enc.id !== id) ui.expandedNodes.add(enc.id);
    const pl = world.resolveHostPlacement(id);
    if (pl) {
      ui.activeStage = pl.stageId;
      ui.openZones.add(pl.stageId);
    }
  }

  function selectEntity(id, opts = {}) {
    if (!world || !id || !world.p.entities.has(id)) return;
    const changedEntity = ui.selectedId !== id;
    ui.selectedId = id;
    ui.selectedPartKey = opts.partKey || null;
    if (changedEntity) {
      ui.specQuery = '';
      ui.activeCad = (world.cadIndex.byEntityId.get(id) || [])[0] || null;
    }
    expandAncestorsInOutliner(id);

    if (opts.openBreakdown) {
      openEquipmentBreakdown(id);
      return;
    }

    if (opts.dive) {
      openEquipmentBreakdown(id);
      return;
    }

    // If on 3D Campus and user picked an equipment inside an enclosure, auto-open that glass-box & fly to it!
    const pl = world.resolveHostPlacement(id);
    if (ui.projection === 'campus3d') {
      const enc = world.resolveParentEnclosure?.(id);
      if (enc && enc.id !== id && !ui.focusId) {
        ui.focusId = enc.id;
      }
      render();
      if (opts.fly && glViewer && pl) {
        const w3 = pl.world3d;
        const dist = (enc && enc.id !== id) ? 58 : pl.isEnclosure ? 86 : 112;
        glViewer.flyTo([w3.x, (w3.y || 0) + (w3.h || 12) * 0.48, w3.z], dist);
      }
      return;
    }

    if (ui.projection === 'detail3d') {
      render();
      if (opts.framePart && eqViewer) {
        eqViewer.framePart(opts.partKey || id);
      }
      return;
    }

    render();
  }

  function openEquipmentBreakdown(id) {
    if (!world || !id || !world.p.entities.has(id)) return;
    ui.mode = 'studio';
    ui.projection = 'detail3d';
    ui.detailId = id;
    ui.selectedId = id;
    ui.selectedPartKey = null;
    ui.specQuery = '';
    ui.activeCad = (world.cadIndex.byEntityId.get(id) || [])[0] || null;
    ui.kin.animating = false;
    expandAncestorsInOutliner(id);
    eqSceneData = window.ContinuumEquipment3D.buildEquipmentSceneData(world, id, { ...ui.kin, exploded: ui.exploded });
    render({ resetDetailCam: true });
  }

  // Smooth in-place anchor pin updates on 3D Campus (never drops clicks during animation!)
  const campusPinMap = new Map();
  function updateCampusAnchors(anchors) {
    const ov = $('#ct-gl-overlay');
    if (!ov) return;
    const activeIds = new Set(anchors.map(a => a.id));
    for (const [id, btn] of campusPinMap.entries()) {
      if (!activeIds.has(id) || btn.parentElement !== ov) {
        btn.remove();
        campusPinMap.delete(id);
      }
    }
    for (const a of anchors) {
      let btn = campusPinMap.get(a.id);
      if (!btn) {
        btn = document.createElement('button');
        btn.type = 'button';
        btn.dataset.action = 'pick-entity';
        btn.dataset.id = a.id;
        btn.textContent = a.label;
        ov.appendChild(btn);
        campusPinMap.set(a.id, btn);
      }
      btn.className = `ct-anchor-pin${a.isSelected ? ' is-selected' : ''}${a.isBlast ? ' is-blast' : ''}`;
      btn.style.transform = `translate3d(${a.x}px,${a.y}px,0) translate(-50%,-100%)`;
    }
  }

  // Margin leader-line part callouts + 3D dimension labels for 1:1 Equipment Breakdown
  function updateDetailOverlay({ parts, dims, cw, ch }) {
    const ov = $('#ct-eq3d-overlay');
    if (!ov) return;
    const html = [];
    const placedBoxes = [];

    if (ui.showDims && dims?.length) {
      for (const d of dims) {
        if (!d.mid) continue;
        let dx = Math.round(d.mid.x), dy = Math.round(d.mid.y);
        if (dx < 60 || dx > cw - 60 || dy < 52 || dy > ch - 60) continue;
        for (let step = 0; step < 5; step++) {
          if (!placedBoxes.some(b => Math.abs(b.x - dx) < 175 && Math.abs(b.y - dy) < 26)) break;
          dy += (step % 2 === 0 ? 1 : -1) * (step + 1) * 24;
        }
        if (dy < 52 || dy > ch - 60) continue;
        placedBoxes.push({ x: dx, y: dy });
        html.push(`<div class="ct-3d-dim-tag" style="left:${dx}px;top:${dy}px">${esc(d.label)}</div>`);
      }
    }

    if (ui.showLabels && parts?.length) {
      const hostTitle = eqSceneData?.scene?.title || '';
      const seenKeys = new Set();
      const leftItems = [], rightItems = [];
      const midX = cw / 2;
      const minLeftX = ui.partsDrawerOpen ? 295 : 14;
      const sorted = [...parts]
        .filter(p => !p.isContext || p.isSelected)
        .sort((a, b) => (b.isSelected ? 1 : 0) - (a.isSelected ? 1 : 0));

      const entries = [];
      for (const p of sorted) {
        if (!p.screen || seenKeys.has(p.part_key)) continue;
        const sx = Math.round(p.screen.x), sy = Math.round(p.screen.y);
        if (sx < 36 || sx > cw - 36 || sy < 56 || sy > ch - 86) continue;
        seenKeys.add(p.part_key);
        let shortName = p.label.split('(')[0].trim();
        if (hostTitle && shortName.toLowerCase().startsWith(hostTitle.toLowerCase() + ' ')) {
          shortName = shortName.slice(hostTitle.length + 1).trim();
        }
        shortName = shortName
          .replace(/^Belt and mechanical assemblies\s+/i, '')
          .replace(/^Tail bend and take-up pulley group\s+/i, '')
          .replace(/^Drive assembly\s+/i, '')
          .replace(/^Screen body and deck\s+/i, '')
          .replace(/^Vibrating drive assembly\s+/i, '')
          .replace(/^Springs and supports\s+/i, '');
        if (shortName.length > 24) shortName = shortName.slice(0, 22) + '…';
        entries.push({ part_key: p.part_key, id: p.entity_id, sx, sy, label: shortName, spec: p.spec || '', isSel: p.isSelected });
      }
      if (ui.partsDrawerOpen) {
        rightItems.push(...entries);
      } else {
        // Split cleanly by screen X so left & right margins balance symmetrically around the 3D machine
        const byX = [...entries].sort((a, b) => a.sx - b.sx);
        const splitIdx = Math.floor(byX.length / 2);
        byX.forEach((en, idx) => {
          if (idx < splitIdx && en.sx <= cw * 0.62) leftItems.push(en);
          else rightItems.push(en);
        });
      }

      const layoutCol = (list, isLeft) => {
        list.sort((a, b) => a.sy - b.sy);
        const maxPerCol = Math.max(4, Math.min(10, Math.floor((ch - 165) / 30)));
        const kept = list.slice(0, maxPerCol);
        const minY = 66, maxY = ch - 96, pitch = 29;
        let lastY = minY - pitch;
        for (const it of kept) {
          it.ly = Math.max(minY, Math.max(lastY + pitch, it.sy));
          lastY = it.ly;
        }
        if (kept.length && kept[kept.length - 1].ly > maxY) {
          let curY = maxY;
          for (let i = kept.length - 1; i >= 0; i--) {
            kept[i].ly = Math.min(kept[i].ly, curY);
            curY = kept[i].ly - pitch;
          }
        }
        return kept.map(it => ({ ...it, isLeft }));
      };

      const allPlaced = [...layoutCol(leftItems, true), ...layoutCol(rightItems, false)];
      const svgLines = allPlaced.map(it => {
        const anchorX = it.isLeft ? Math.min(minLeftX + 166, Math.round(cw * 0.22)) : Math.max(cw - 180, Math.round(cw * 0.78));
        const elbowX = it.isLeft ? anchorX + 14 : anchorX - 14;
        const stroke = it.isSel ? '#f59e0b' : 'rgba(20, 184, 166, 0.52)';
        return `<polyline points="${anchorX},${it.ly} ${elbowX},${it.ly} ${it.sx},${it.sy}" fill="none" stroke="${stroke}" stroke-width="${it.isSel ? 1.9 : 1.15}"/><circle cx="${it.sx}" cy="${it.sy}" r="${it.isSel ? 4.2 : 2.8}" fill="${it.isSel ? '#f59e0b' : '#14b8a6'}"/>`;
      }).join('');
      if (svgLines) html.push(`<svg class="ct-3d-leader-svg" viewBox="0 0 ${cw} ${ch}" width="${cw}" height="${ch}" aria-hidden="true">${svgLines}</svg>`);
      for (const it of allPlaced) {
        const pos = it.isLeft ? `left:${minLeftX}px;top:${it.ly}px` : `right:12px;top:${it.ly}px`;
        html.push(`<button type="button" class="ct-3d-callout ${it.isLeft ? 'is-left' : 'is-right'} ${it.isSel ? 'is-selected' : ''}" style="${pos}" data-action="pick-3d-part" data-part-key="${esc(it.part_key)}" data-id="${esc(it.id)}" title="${esc(it.spec)}">${esc(it.label)}</button>`);
      }
    }
    ov.innerHTML = html.join('');
  }

  function syncCampusGL() {
    if (eqViewer) { eqViewer.dispose(); eqViewer = null; }
    if (eqAnimRaf) { cancelAnimationFrame(eqAnimRaf); eqAnimRaf = null; }
    const canvas = $('#ct-gl-canvas');
    if (!canvas || ui.mode !== 'studio' || ui.projection !== 'campus3d') {
      if (glViewer) { glViewer.dispose(); glViewer = null; }
      return;
    }
    if (!glViewer || glViewer.canvas !== canvas || glViewer.disposed) {
      glViewer?.dispose();
      campusPinMap.clear();
      glViewer = new window.ContinuumWebGL.ContinuumCampusGL(canvas, {
        onSelect: id => selectEntity(id, { fly: false }),
        onDive: id => openEquipmentBreakdown(id),
        onHover: (hit, x, y) => {
          const tip = $('#ct-gl-tooltip');
          if (!tip) return;
          if (!hit) { tip.hidden = true; return; }
          const kpi = window.SpatialCompiler.extractKpi(world.p, hit.id);
          const kpiStr = [kpi.tph ? `${kpi.tph} t/h` : '', kpi.kw ? `${kpi.kw} kW` : '', hit.kind].filter(Boolean).join(' · ');
          tip.hidden = false;
          tip.style.left = Math.max(12, Math.min(canvas.clientWidth - 275, x + 14)) + 'px';
          tip.style.top = Math.max(12, y - 18) + 'px';
          tip.innerHTML = `<strong>${esc(hit.label)}</strong><span>${esc(kpiStr)}</span><small>Click to inspect · Double-click for 3D Breakdown</small>`;
        },
        onFrame: ({ anchors }) => updateCampusAnchors(anchors)
      });
    }
    glViewer.setScene(world, ui);
  }

  function syncDetailGL(resetCam = false, rebuildGeom = false) {
    if (glViewer) { glViewer.dispose(); glViewer = null; }
    const canvas = $('#ct-eq3d-canvas');
    if (!canvas || ui.mode !== 'studio' || ui.projection !== 'detail3d') {
      if (eqViewer) { eqViewer.dispose(); eqViewer = null; }
      return;
    }
    const targetId = ui.detailId || ui.selectedId || world.zones[0]?.items[0]?.id;
    ui.detailId = targetId;
    if (!eqSceneData || eqSceneData.entityId !== targetId || rebuildGeom) {
      eqSceneData = window.ContinuumEquipment3D.buildEquipmentSceneData(world, targetId, { ...ui.kin, exploded: ui.exploded });
      rebuildGeom = true;
    }

    const isFresh = !eqViewer || eqViewer.canvas !== canvas || eqViewer.disposed;
    if (isFresh) {
      eqViewer?.dispose();
      eqViewer = new window.ContinuumEquipment3D.EquipmentBreakdownGL(canvas, {
        onSelect: hit => {
          selectEntity(hit.entity_id, { partKey: hit.part_key, fly: false });
        },
        onDrill: hit => {
          if (hit.entity_id && hit.entity_id !== ui.detailId) {
            openEquipmentBreakdown(hit.entity_id);
          } else {
            eqViewer?.framePart(hit.part_key);
          }
        },
        onHover: (hit, x, y) => {
          const tip = $('#ct-eq3d-tooltip');
          if (!tip) return;
          if (!hit) { tip.hidden = true; return; }
          tip.hidden = false;
          tip.style.left = Math.max(12, Math.min(canvas.clientWidth - 285, x + 14)) + 'px';
          tip.style.top = Math.max(12, y - 18) + 'px';
          const drillHint = hit.entity_id && hit.entity_id !== ui.detailId ? 'Click to inspect · Double-click to drill deeper' : 'Click to inspect · Structural part';
          tip.innerHTML = `<strong>${esc(hit.label)}</strong><span>${esc(hit.spec)}</span><small>${drillHint}</small>`;
        },
        onFrame: frame => updateDetailOverlay(frame)
      });
      eqViewer.loadSceneData(eqSceneData, ui, true);
    } else if (rebuildGeom || resetCam) {
      eqViewer.loadSceneData(eqSceneData, ui, resetCam);
    } else {
      eqViewer.selectedPartKey = ui.selectedPartKey;
      eqViewer.syncState(ui);
    }

    // Manage detail kinematic animation loop cleanly
    if (ui.kin?.animating && !eqAnimRaf) {
      const tick = () => {
        if (!ui.kin?.animating || ui.projection !== 'detail3d' || !eqViewer || eqViewer.disposed) {
          eqAnimRaf = null;
          return;
        }
        ui.kin.phase = (ui.kin.phase || 0) + 0.03;
        if (eqSceneData?.controlsMode === 'stacker') {
          ui.kin.slewDeg = Math.round((50 + 34 * Math.sin(ui.kin.phase * 0.35)) * 10) / 10;
        } else if (eqSceneData?.controlsMode === 'ship') {
          ui.kin.trolleyX = Math.round((-11 + 12 * Math.sin(ui.kin.phase * 0.45)) * 10) / 10;
          ui.kin.grabHoistM = Math.round((9 + 7 * Math.cos(ui.kin.phase * 0.45)) * 10) / 10;
        } else if (eqSceneData?.controlsMode === 'universal') {
          ui.kin.actPct = Math.round(50 + 38 * Math.sin(ui.kin.phase * 0.55));
        }
        eqSceneData = window.ContinuumEquipment3D.buildEquipmentSceneData(world, ui.detailId, { ...ui.kin, exploded: ui.exploded });
        eqViewer.loadSceneData(eqSceneData, ui, false);
        eqAnimRaf = requestAnimationFrame(tick);
      };
      eqAnimRaf = requestAnimationFrame(tick);
    } else if (!ui.kin?.animating && eqAnimRaf) {
      cancelAnimationFrame(eqAnimRaf);
      eqAnimRaf = null;
    }
  }

  function bindInspectorDynamic() {
    const specInp = $('#ct-spec-search');
    if (specInp) {
      specInp.addEventListener('input', () => {
        const pos = specInp.selectionStart;
        ui.specQuery = specInp.value;
        updateInspectorSlot();
        const next = $('#ct-spec-search');
        if (next) { next.focus(); next.setSelectionRange(pos, pos); }
      });
    }
    const lStage = $('#ct-loupe-stage');
    if (lStage && ui.inspTab === 'cad') {
      const cadList = world.cadIndex.byEntityId.get(ui.selectedId) || [];
      const activeCad = ui.activeCad || cadList[0] || null;
      window.ContinuumCadLoupe.bindLoupeInteractions(lStage, ui.loupeState, activeCad?.region);
    }
  }

  function bindOutlinerDynamic() {
    const outInput = $('#ct-outliner-search');
    if (outInput) {
      outInput.addEventListener('input', () => {
        const pos = outInput.selectionStart;
        ui.outlinerQuery = outInput.value;
        updateOutlinerSlot();
        const next = $('#ct-outliner-search');
        if (next) { next.focus(); next.setSelectionRange(pos, pos); }
      });
    }
  }

  function bindHudSlidersAndSubbar() {
    const simA = $('#ct-sim-a'), simB = $('#ct-sim-b');
    if (simA) simA.addEventListener('change', () => { ui.simCfg.streamA = simA.value; render(); });
    if (simB) simB.addEventListener('change', () => { ui.simCfg.streamB = simB.value; render(); });
    const camSel = $('#ct-detail-cam-sel');
    if (camSel) camSel.addEventListener('change', () => { eqViewer?.setPreset(camSel.value); });

    document.querySelectorAll('input[data-kin-prop]').forEach(inp => {
      inp.addEventListener('input', () => {
        const prop = inp.dataset.kinProp;
        const val = Number(inp.value);
        if (prop === '__clip') {
          ui.clip.offset = val;
          glViewer?.draw();
          eqViewer?.draw();
        } else {
          ui.kin[prop] = val;
          if (ui.projection === 'campus3d') {
            glViewer?.setScene(world, ui);
          } else if (ui.projection === 'detail3d') {
            syncDetailGL(false, true);
          }
        }
        const b = inp.closest('label')?.querySelector('b');
        if (b) b.textContent = String(val) + (prop.includes('Deg') ? '°' : prop.includes('Pct') ? '%' : 'm');
      });
    });

    // Hovering a row in the 3D Parts Breakdown drawer highlights the exact part in WebGL!
    document.querySelectorAll('[data-part-hover]').forEach(row => {
      row.addEventListener('pointerenter', () => eqViewer?.setExternalHover(row.dataset.partHover));
      row.addEventListener('pointerleave', () => eqViewer?.setExternalHover(null));
    });
  }

  function bindResizer() {
    const resizer = $('#ct-resizer');
    const insp = $('#ct-slot-inspector');
    if (!resizer || !insp || resizer._bound) return;
    resizer._bound = true;
    let dragging = false;
    resizer.addEventListener('pointerdown', e => {
      e.preventDefault();
      dragging = true;
      resizer.classList.add('is-dragging');
      resizer.setPointerCapture(e.pointerId);
    });
    resizer.addEventListener('pointermove', e => {
      if (!dragging) return;
      const bodyRect = $('.ct-studio-body').getBoundingClientRect();
      const nextW = Math.max(340, Math.min(Math.round(bodyRect.width * 0.58), Math.round(bodyRect.right - e.clientX)));
      ui.inspWidth = nextW;
      insp.style.setProperty('--ct-insp-w', nextW + 'px');
    });
    resizer.addEventListener('pointerup', () => { dragging = false; resizer.classList.remove('is-dragging'); });
  }

  function updateOutlinerSlot() {
    const out = $('#ct-slot-outliner');
    if (!out) return;
    const prevScroll = $('#ct-tree-scroll')?.scrollTop || 0;
    out.classList.toggle('is-collapsed', !ui.outlinerOpen);
    out.innerHTML = window.ContinuumWorkspaces.renderStudioOutliner(world, state, ui);
    const sc = $('#ct-tree-scroll');
    if (sc) sc.scrollTop = prevScroll;
    bindOutlinerDynamic();
  }

  function updateInspectorSlot() {
    const insp = $('#ct-slot-inspector');
    if (!insp) return;
    if (ui.inspWidth) insp.style.setProperty('--ct-insp-w', ui.inspWidth + 'px');
    insp.innerHTML = window.ContinuumWorkspaces.renderInspectorInner(world, state, ui);
    bindInspectorDynamic();
  }

  // Zero-flicker Studio renderer: reuses existing Studio shell & live WebGL canvases whenever possible!
  function render(opts = {}) {
    if (!world || !state) return;
    recomputeSim();
    syncRailAndClassicLink();
    const app = $('#ct-app');
    if (!app) return;

    if (ui.mode === 'ops') {
      disposeAllGL();
      app.innerHTML = window.ContinuumWorkspaces.renderShiftOps(world, state, ui);
      return;
    }
    if (ui.mode === 'vault') {
      disposeAllGL();
      app.innerHTML = window.ContinuumWorkspaces.renderDrawingVault(world, state, ui);
      const lStage = $('#ct-loupe-stage');
      if (lStage) window.ContinuumCadLoupe.bindLoupeInteractions(lStage, ui.loupeState, ui.vaultActiveBox?.region);
      return;
    }
    if (ui.mode === 'govern') {
      disposeAllGL();
      app.innerHTML = window.ContinuumWorkspaces.renderGovernance(world, state, ui);
      return;
    }

    // Mode === 'studio'
    if (ui.projection === 'detail3d') {
      const targetId = ui.detailId || ui.selectedId || world.zones[0]?.items[0]?.id;
      ui.detailId = targetId;
      if (!eqSceneData || eqSceneData.entityId !== targetId || opts.rebuildDetail) {
        eqSceneData = window.ContinuumEquipment3D.buildEquipmentSceneData(world, targetId, { ...ui.kin, exploded: ui.exploded });
      }
    }

    const studioRoot = $('#ct-studio-root');
    const viewport = $('#ct-viewport');
    const prevProj = viewport?.dataset.proj;

    if (!studioRoot || !viewport) {
      disposeAllGL();
      app.innerHTML = window.ContinuumWorkspaces.renderStudio(world, state, ui, eqSceneData);
      bindResizer();
      bindOutlinerDynamic();
      bindInspectorDynamic();
      bindHudSlidersAndSubbar();
    } else {
      // Update peripheral slots IN-PLACE without touching the live WebGL canvas!
      const tb = $('#ct-slot-topbar');
      if (tb) tb.innerHTML = window.ContinuumWorkspaces.renderStudioTopbar(world, state, ui);
      updateOutlinerSlot();
      const sb = $('#ct-slot-subbar');
      if (sb) sb.innerHTML = window.ContinuumWorkspaces.renderStudioSubbar(world, state, ui);
      const scr = $('#ct-slot-scrubber');
      if (scr) scr.innerHTML = window.ContinuumWorkspaces.renderStudioScrubber(world, state, ui);
      updateInspectorSlot();

      const sameWebGL = (prevProj === 'campus3d' && ui.projection === 'campus3d') ||
        (prevProj === 'detail3d' && ui.projection === 'detail3d');

      if (!sameWebGL) {
        if (prevProj === 'campus3d' || prevProj === 'detail3d') disposeAllGL();
        viewport.dataset.proj = ui.projection;
        viewport.innerHTML = window.ContinuumWorkspaces.renderViewportContent(world, state, ui, eqSceneData);
      } else if (ui.projection === 'campus3d') {
        const ht = $('#ct-slot-hud-top'), hb = $('#ct-slot-hud-bottom');
        if (ht) ht.innerHTML = window.ContinuumWorkspaces.renderCampusHudTop(ui);
        if (hb) hb.innerHTML = window.ContinuumWorkspaces.renderCampusHudBottom(world, ui);
      } else if (ui.projection === 'detail3d') {
        const ht = $('#ct-slot-hud-top'), hb = $('#ct-slot-hud-bottom'), pd = $('#ct-slot-parts-drawer');
        if (ht) ht.innerHTML = window.ContinuumWorkspaces.renderDetailHudTop(world, ui, eqSceneData);
        if (pd) pd.innerHTML = window.ContinuumWorkspaces.renderDetailPartsDrawer(world, ui, eqSceneData);
        if (hb) hb.innerHTML = window.ContinuumWorkspaces.renderDetailHudBottom(world, ui, eqSceneData);
      }
      bindHudSlidersAndSubbar();
    }

    if (ui.projection === 'campus3d') {
      syncCampusGL();
    } else if (ui.projection === 'detail3d') {
      syncDetailGL(Boolean(opts.resetDetailCam), Boolean(opts.rebuildDetail));
    } else {
      disposeAllGL();
      const mapStage = $('#ct-map-stage');
      if (mapStage) window.ContinuumMaps.bindMapInteractions(mapStage, ui.mapState, id => openEquipmentBreakdown(id));
    }
  }

  function bindGlobalEvents() {
    document.addEventListener('input', e => {
      if (e.target.id === 'ct-vault-search') {
        const pos = e.target.selectionStart;
        ui.docQuery = e.target.value;
        render();
        const next = $('#ct-vault-search');
        if (next) { next.focus(); next.setSelectionRange(pos, pos); }
      } else if (e.target.id === 'ct-gov-search') {
        const pos = e.target.selectionStart;
        ui.govQuery = e.target.value;
        render();
        const next = $('#ct-gov-search');
        if (next) { next.focus(); next.setSelectionRange(pos, pos); }
      }
    });

    document.addEventListener('dblclick', e => {
      const callout = e.target.closest('[data-action="pick-3d-part"]');
      if (callout && callout.dataset.id && callout.dataset.id !== ui.detailId) {
        openEquipmentBreakdown(callout.dataset.id);
        return;
      }
      const treeBtn = e.target.closest('.ct-tree-btn[data-id]');
      if (treeBtn && treeBtn.dataset.id) {
        openEquipmentBreakdown(treeBtn.dataset.id);
        return;
      }
      const pin = e.target.closest('.ct-anchor-pin[data-id]');
      if (pin && pin.dataset.id) {
        openEquipmentBreakdown(pin.dataset.id);
      }
    });

    document.addEventListener('click', async e => {
      const modeBtn = e.target.closest('.ct-rail-btn[data-mode]');
      if (modeBtn) {
        ui.mode = modeBtn.dataset.mode;
        render();
        return;
      }

      const el = e.target.closest('[data-action]');
      if (!el) return;
      const act = el.dataset.action;

      if (act === 'pick-entity') {
        const fly = ui.projection === 'campus3d' && !e.target.closest('.ct-anchor-pin');
        selectEntity(el.dataset.id, { fly });
        return;
      }
      if (act === 'pick-3d-part') {
        selectEntity(el.dataset.id, { partKey: el.dataset.partKey, framePart: true });
        return;
      }
      if (act === 'open-3d-breakdown' || act === 'dive-entity') {
        openEquipmentBreakdown(el.dataset.id);
        return;
      }
      if (act === 'peek-enclosure') {
        const eid = el.dataset.id;
        ui.focusId = ui.focusId === eid ? null : eid;
        render();
        if (ui.focusId && glViewer) {
          const pl = world.placements.get(ui.focusId);
          if (pl) glViewer.flyTo([pl.world3d.x, (pl.world3d.y || 0) + (pl.world3d.h || 16) * 0.45, pl.world3d.z], 72);
        }
        return;
      }
      if (act === 'focus-campus-sel') {
        if (ui.selectedId && glViewer) {
          const pl = world.resolveHostPlacement(ui.selectedId);
          if (pl) glViewer.flyTo([pl.world3d.x, (pl.world3d.y || 0) + (pl.world3d.h || 12) * 0.5, pl.world3d.z], pl.isEnclosure ? 78 : 95);
        }
        return;
      }
      if (act === 'dive-label') {
        const hit = [...world.p.entities.values()].find(x => x.label.toUpperCase() === el.dataset.label.toUpperCase());
        if (hit) openEquipmentBreakdown(hit.id);
        return;
      }
      if (act === 'locate-in-3d') {
        ui.mode = 'studio';
        ui.projection = 'campus3d';
        selectEntity(el.dataset.id, { fly: true });
        return;
      }
      if (act === 'clear-selection') {
        ui.selectedId = null;
        ui.selectedPartKey = null;
        ui.focusId = null;
        if (ui.projection === 'detail3d') ui.projection = 'campus3d';
        render();
        return;
      }
      if (act === 'reset-campus') {
        ui.focusId = null; ui.selectedId = null; ui.selectedPartKey = null; ui.detailId = null;
        ui.xrayMode = false; ui.exploded = false; ui.kin.animating = false;
        ui.projection = 'campus3d';
        ui.camera = { target: [0, 12, -20], distance: 360, yaw: 0.62, pitch: 0.48, flyGoal: null };
        render();
        glViewer?.setPreset('campus');
        return;
      }
      if (act === 'toggle-outliner') { ui.outlinerOpen = !ui.outlinerOpen; render(); return; }
      if (act === 'toggle-zone') {
        const z = el.dataset.zone;
        if (ui.openZones.has(z)) ui.openZones.delete(z); else ui.openZones.add(z);
        updateOutlinerSlot();
        return;
      }
      if (act === 'toggle-node') {
        const nid = el.dataset.id;
        if (ui.expandedNodes.has(nid)) ui.expandedNodes.delete(nid); else ui.expandedNodes.add(nid);
        updateOutlinerSlot();
        return;
      }
      if (act === 'toggle-net') {
        const n = el.dataset.net;
        if (ui.activeNets.has(n)) { if (ui.activeNets.size > 1) ui.activeNets.delete(n); }
        else ui.activeNets.add(n);
        render();
        return;
      }
      if (act === 'set-proj') {
        const next = el.dataset.proj;
        if (next === 'detail3d') {
          const targetId = ui.selectedId || ui.detailId || ui.focusId || world.zones[0]?.items[0]?.id;
          openEquipmentBreakdown(targetId);
          return;
        }
        ui.projection = next;
        ui.kin.animating = false;
        if (ui.projection === 'transit2d' || ui.projection === 'elevation') ui.focusId = null;
        ui.mapState.initialized = false;
        render();
        return;
      }
      if (act === 'cam-preset') { glViewer?.setPreset(el.dataset.preset); return; }
      if (act === 'detail-cam') { eqViewer?.setPreset(el.dataset.preset); return; }
      if (act === 'toggle-parts-drawer') { ui.partsDrawerOpen = !ui.partsDrawerOpen; render(); return; }
      if (act === 'toggle-labels') { ui.showLabels = !ui.showLabels; render(); return; }
      if (act === 'toggle-dims') { ui.showDims = !ui.showDims; render(); return; }
      if (act === 'toggle-anim') { ui.kin.animating = !ui.kin.animating; render(); return; }
      if (act === 'map-fit') { $('#ct-map-stage')?._fitMap?.(); return; }
      if (act === 'loupe-fit') { $('#ct-loupe-stage')?._fitLoupe?.(); return; }
      if (act === 'toggle-sim') { ui.simActive = !ui.simActive; render(); return; }
      if (act === 'toggle-xray') { ui.xrayMode = !ui.xrayMode; render(); return; }
      if (act === 'toggle-explode') {
        ui.exploded = !ui.exploded;
        render({ rebuildDetail: ui.projection === 'detail3d' });
        return;
      }
      if (act === 'toggle-clip') { ui.clip.enabled = !ui.clip.enabled; render(); return; }
      if (act === 'cycle-clip-axis') {
        const ord = ['y', 'x', 'z'];
        ui.clip.axis = ord[(ord.indexOf(ui.clip.axis) + 1) % 3];
        render();
        return;
      }
      if (act === 'jump-stage') {
        ui.activeStage = el.dataset.stage;
        ui.openZones.add(el.dataset.stage);
        if (ui.projection === 'detail3d') ui.projection = 'campus3d';
        const zone = world.zones.find(z => z.id === el.dataset.stage);
        const target = zone?.items[0];
        render();
        if (target && glViewer) glViewer.flyTo([target.world3d.x, 12, target.world3d.z], 145);
        return;
      }
      if (act === 'insp-tab') {
        ui.inspTab = el.dataset.tab;
        updateInspectorSlot();
        return;
      }
      if (act === 'pick-insp-cad') {
        const cadList = world.cadIndex.byEntityId.get(ui.selectedId) || [];
        const sheets = [];
        const seenEv = new Set();
        for (const item of cadList) {
          if (seenEv.has(item.evidenceId)) continue;
          seenEv.add(item.evidenceId);
          sheets.push(item);
        }
        const picked = sheets[Number(el.dataset.idx)];
        if (picked) { ui.activeCad = picked; updateInspectorSlot(); }
        return;
      }
      if (act === 'open-conflicts-for') {
        ui.mode = 'govern';
        ui.govTab = 'conflicts';
        ui.govQuery = el.dataset.label || '';
        render();
        return;
      }
      if (act === 'blast-from') {
        ui.mode = 'studio';
        ui.selectedId = el.dataset.id;
        ui.blast = window.SpatialCompiler.solveBlastRadius(world, el.dataset.id, { maxHops: 3 });
        if (ui.projection === 'circuit' || ui.projection === 'detail3d') ui.projection = 'campus3d';
        render();
        toast(`Blast Radius: ${ui.blast.summary.totalHosts} impacted assets (${ui.blast.summary.survivesStream}).`);
        return;
      }
      if (act === 'clear-blast') { ui.blast = null; render(); return; }
      if (act === 'toggle-watch') {
        const id = el.dataset.id;
        let arr = [];
        try { arr = JSON.parse(localStorage.getItem('chp_shift_watchlist_v1') || '[]'); } catch {}
        const idx = arr.indexOf(id);
        if (idx >= 0) arr.splice(idx, 1); else arr.unshift(id);
        try { localStorage.setItem('chp_shift_watchlist_v1', JSON.stringify(arr.slice(0, 24))); } catch {}
        render();
        toast(idx >= 0 ? 'Removed from Shift Watchlist.' : 'Pinned to Shift Watchlist.');
        return;
      }
      if (act === 'open-fact-cad') {
        const aid = el.dataset.id;
        const fact = world.p.facts.find(f => f.id === aid);
        const sup = fact?.evidence?.[0];
        if (sup) {
          const evList = world.cadIndex.byEvidenceId.get(sup.evidence_id) || [];
          const hit = evList.find(x => x.assertion.id === aid) || evList[0] || {
            assertion: fact, support: sup, evidenceId: sup.evidence_id,
            entityId: fact.canonical_subject,
            entityLabel: world.p.entities.get(fact.canonical_subject)?.label || fact.canonical_subject,
            predicate: fact.predicate,
            valueText: String(fact.value ?? ''),
            region: sup.region, page: 1
          };
          ui.mode = 'studio';
          ui.selectedId = fact.canonical_subject;
          ui.inspTab = 'cad';
          ui.activeCad = hit;
          render();
        }
        return;
      }
      if (act === 'loupe-pick-box') {
        const boxes = world.cadIndex.byEvidenceId.get(el.dataset.ev) || [];
        const picked = boxes[Number(el.dataset.idx)];
        if (picked) {
          if (ui.mode === 'vault') { ui.vaultActiveBox = picked; render(); }
          else { ui.activeCad = picked; updateInspectorSlot(); }
        }
        return;
      }
      if (act === 'vault-facet') { ui.docFacet = el.dataset.facet; render(); return; }
      if (act === 'vault-pick-doc') { ui.vaultDocId = el.dataset.id; ui.vaultEvId = null; ui.vaultActiveBox = null; render(); return; }
      if (act === 'vault-pick-ev') {
        ui.vaultEvId = el.dataset.ev;
        ui.vaultActiveBox = (world.cadIndex.byEvidenceId.get(el.dataset.ev) || [])[0] || null;
        render();
        return;
      }
      if (act === 'gov-tab') { ui.govTab = el.dataset.tab; render(); return; }
      if (act === 'set-triage') { ui.triageId = el.dataset.id; render(); return; }
      if (act === 'open-log-modal') { openLogModal(el.dataset.id, el.dataset.symptom || ''); return; }
    });

    $('#ct-theme-btn')?.addEventListener('click', () => {
      const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      applyTheme(next);
    });
    $('#ct-ws-btn')?.addEventListener('click', async () => {
      ui.workspace = ui.workspace === 'plant' ? 'demo' : 'plant';
      ui.selectedId = null; ui.focusId = null; ui.detailId = null; ui.blast = null; ui.dual = null;
      ui.projection = 'campus3d';
      await loadState();
    });
    $('#ct-dialog-close')?.addEventListener('click', () => $('#ct-dialog')?.close());
    $('#ct-open-cmd')?.addEventListener('click', openCmd);
    $('#ct-cmd-close')?.addEventListener('click', () => $('#ct-cmd')?.close());
    $('#ct-cmd-input')?.addEventListener('input', e => renderCmdResults(e.target.value));
    $('#ct-cmd-input')?.addEventListener('keydown', e => {
      if (!cmdItems.length) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        cmdIndex = (cmdIndex + 1) % cmdItems.length;
        syncCmdSelection();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        cmdIndex = (cmdIndex - 1 + cmdItems.length) % cmdItems.length;
        syncCmdSelection();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const item = cmdItems[cmdIndex];
        if (item) { $('#ct-cmd')?.close(); item.run(); }
      }
    });
    $('#ct-cmd-results')?.addEventListener('click', e => {
      const row = e.target.closest('[data-cmd-idx]');
      if (!row) return;
      const item = cmdItems[Number(row.dataset.cmdIdx)];
      if (item) { $('#ct-cmd')?.close(); item.run(); }
    });

    document.addEventListener('keydown', e => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openCmd(); }
      else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') { e.preventDefault(); ui.outlinerOpen = !ui.outlinerOpen; render(); }
      else if (e.key === 'Escape' && !$('#ct-dialog')?.open && !$('#ct-cmd')?.open) {
        if (ui.projection === 'detail3d') {
          ui.projection = 'campus3d'; ui.kin.animating = false; render();
        } else if (ui.focusId) {
          ui.focusId = null; render(); glViewer?.setPreset('campus');
        }
      }
    });

    window.addEventListener('resize', () => {
      if (window.innerWidth <= 760 && ui.outlinerOpen) {
        ui.outlinerOpen = false;
        updateOutlinerSlot();
      }
    });
  }

  let cmdItems = [];
  let cmdIndex = 0;
  function syncCmdSelection() {
    const rows = document.querySelectorAll('#ct-cmd-results .ct-cmd-row');
    rows.forEach((r, i) => {
      const active = i === cmdIndex;
      r.classList.toggle('is-selected', active);
      if (active) r.scrollIntoView({ block: 'nearest' });
    });
  }

  function openCmd() {
    const dlg = $('#ct-cmd');
    if (!dlg) return;
    if (!dlg.open) dlg.showModal();
    const inp = $('#ct-cmd-input');
    if (inp) { inp.value = ''; inp.focus(); renderCmdResults(''); }
  }

  function renderCmdResults(raw) {
    const box = $('#ct-cmd-results');
    if (!box || !world) return;
    const q = String(raw || '').trim();
    cmdItems = [];
    cmdIndex = 0;
    const groups = [];

    if (q.toLowerCase().startsWith('b:')) {
      const sub = q.slice(2).trim();
      const hits = world.PE.searchEntities(world.p, sub || 'MCC').slice(0, 12);
      groups.push({
        title: 'Cross-Discipline Blast Radius X-Ray',
        rows: hits.map(e => ({
          title: e.label,
          sub: 'Trace electrical, control & utility impact across campus',
          tag: 'Blast',
          run: () => { ui.mode = 'studio'; ui.projection = 'campus3d'; ui.selectedId = e.id; ui.blast = window.SpatialCompiler.solveBlastRadius(world, e.id); render(); }
        }))
      });
    } else if (q.toLowerCase().startsWith('d:')) {
      const sub = q.slice(2).trim().toLowerCase();
      const docs = (state.documents || []).filter(d => !sub || (d.name + ' ' + (d.authority || '') + ' ' + (d.revision || '')).toLowerCase().includes(sub)).slice(0, 14);
      groups.push({
        title: 'Drawing Vault & Originals',
        rows: docs.map(d => ({
          title: d.name,
          sub: `${d.authority || 'Original PDF'} · ${d.evidence_count} blocks`,
          tag: 'Vault',
          run: () => { ui.mode = 'vault'; ui.vaultDocId = d.id; ui.vaultEvId = null; ui.vaultActiveBox = null; render(); }
        }))
      });
    } else if (q.toLowerCase().startsWith('c:')) {
      const confs = (state.model?.conflicts || []).slice(0, 16);
      groups.push({
        title: 'Design Conflicts',
        rows: confs.map(c => ({
          title: world.p.entities.get(c.subject)?.label || c.subject,
          sub: String(c.predicate).replaceAll('_', ' '),
          tag: 'Conflict',
          run: () => { ui.mode = 'govern'; ui.govTab = 'conflicts'; ui.govQuery = world.p.entities.get(c.subject)?.label || ''; render(); }
        }))
      });
    } else if (q.toLowerCase().startsWith('s:')) {
      groups.push({
        title: 'Dual-Stream Concurrent Route Presets',
        rows: Object.entries(window.SpatialCompiler.STREAM_PRESETS).map(([k, v]) => ({
          title: v.label,
          sub: 'Activate on Stream A in Dual-Stream Simulator',
          tag: 'Route',
          run: () => { ui.mode = 'studio'; ui.projection = 'campus3d'; ui.simActive = true; ui.simCfg.streamA = k; render(); }
        }))
      });
    } else {
      if (q) {
        const hits = world.PE.searchEntities(world.p, q).filter(e => !world.p.refs.has(e.id) && e.category !== 'document').slice(0, 10);
        groups.push({
          title: 'Equipment — 1:1 3D Breakdown',
          rows: hits.map(e => ({
            title: e.label,
            sub: world.PE.commonName(world.p, e.id) || world.PSM.kind(world.p, e.id),
            tag: '3D Breakdown',
            run: () => openEquipmentBreakdown(e.id)
          }))
        });
        groups.push({
          title: 'Equipment — Locate on 3D Campus',
          rows: hits.slice(0, 5).map(e => ({
            title: e.label,
            sub: 'Fly to campus location & open glass-box interior if enclosed',
            tag: 'Campus 3D',
            run: () => { ui.mode = 'studio'; ui.projection = 'campus3d'; selectEntity(e.id, { fly: true }); }
          }))
        });
      }
      groups.push({
        title: 'Workspaces',
        rows: [
          ['Plant Studio — 3D Campus', 'True geography + Glass-Box interiors', 'studio', 'campus3d'],
          ['1:1 3D Equipment Breakdown', 'Clickable true-scale sub-assemblies, explode & section cut', 'studio', 'detail3d'],
          ['Twin-Stream Transit Map', 'Drawing 175001 metro topology', 'studio', 'transit2d'],
          ['Longitudinal Elevation Cascade', 'EL +0m to +68.3m profile', 'studio', 'elevation'],
          ['Shift & Fault Triage', 'Watchlist & trip cascades', 'ops', null],
          ['Drawing Vault & CAD Pin Browser', '270 PDFs & 46,688 regions', 'vault', null],
          ['Governance & Conflict Comparator', 'Compare competing claims', 'govern', null]
        ].map(([t, s, m, pr]) => ({
          title: t, sub: s, tag: m.toUpperCase(),
          run: () => {
            if (pr === 'detail3d') openEquipmentBreakdown(ui.selectedId || world.zones[0]?.items[0]?.id);
            else { ui.mode = m; if (pr) ui.projection = pr; render(); }
          }
        }))
      });
    }

    let html = '';
    for (const g of groups) {
      if (!g.rows.length) continue;
      html += `<div class="ct-cmd-group">${esc(g.title)}</div>`;
      for (const r of g.rows) {
        const idx = cmdItems.length;
        cmdItems.push(r);
        html += `<button type="button" class="ct-cmd-row ${idx === 0 ? 'is-selected' : ''}" data-cmd-idx="${idx}"><div><strong>${esc(r.title)}</strong><small>${esc(r.sub)}</small></div><span class="ct-cmd-tag">${esc(r.tag)}</span></button>`;
      }
    }
    box.innerHTML = html || '<div style="padding:14px;color:var(--muted)">No match found.</div>';
  }

  function openLogModal(equipId, preset = '') {
    const dlg = $('#ct-dialog');
    if (!dlg) return;
    $('#ct-dialog-title').textContent = 'Record Shift Observation / Breakdown';
    const eqLbl = world.p.entities.get(equipId)?.label || '';
    const local = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    $('#ct-dialog-body').innerHTML = `
      <form id="ct-event-form">
        <div class="ct-form-grid">
          <label class="ct-field">Equipment Tag<input id="ct-ev-eq" value="${esc(eqLbl)}" required></label>
          <label class="ct-field">Record Type<select id="ct-ev-type"><option>observation</option><option>breakdown</option><option>inspection</option><option>repair</option><option>reading</option></select></label>
          <label class="ct-field">Occurred At<input id="ct-ev-time" type="datetime-local" value="${local}" required></label>
          <label class="ct-field">Status<select id="ct-ev-status"><option value="open">Open issue</option><option value="recorded">Recorded</option><option value="closed">Closed</option></select></label>
        </div>
        <label class="ct-field">Summary<input id="ct-ev-sum" value="${esc(preset)}" required></label>
        <label class="ct-field">Details &amp; Observations<textarea id="ct-ev-det" rows="4" required></textarea></label>
        <label class="ct-field">Operator Name<input id="ct-ev-auth" required></label>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px">
          <button type="submit" class="ct-btn">Save Operating Record</button>
        </div>
      </form>
    `;
    dlg.showModal();
    $('#ct-event-form').addEventListener('submit', async ev => {
      ev.preventDefault();
      const qTag = $('#ct-ev-eq').value.trim();
      const hit = world.PE.searchEntities(world.p, qTag)[0];
      const eq = hit?.id || equipId || world.zones[0]?.items[0]?.id;
      try {
        await api('/api/events', {
          expected_version: state.model.version,
          author: $('#ct-ev-auth').value,
          reason: $('#ct-ev-det').value,
          event: {
            op: 'event', equipment: eq, event_type: $('#ct-ev-type').value,
            occurred_at: new Date($('#ct-ev-time').value).toISOString(),
            summary: $('#ct-ev-sum').value, details: $('#ct-ev-det').value,
            status: $('#ct-ev-status').value, measurements: []
          }
        });
        dlg.close();
        await loadState();
        toast('Shift operating record saved.');
      } catch (err) { toast(err.message, true); }
    });
  }

  async function startClientLease() {
    const res = await fetch('/api/client/lease', {
      method: 'POST',
      headers: { 'X-CHP-Token': token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ client_id: clientId })
    });
    if (!res.ok) return;
    const reader = res.body?.getReader();
    if (!reader) return;
    (async () => { try { while (!(await reader.read()).done) {} } catch {} })();
  }

  function closeClient() {
    if (!token) return;
    try {
      fetch('/api/client/close', {
        method: 'POST',
        headers: { 'X-CHP-Token': token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ client_id: clientId }),
        keepalive: true
      });
    } catch {}
  }

  function unpackTrialState(raw) {
    if (typeof window.__chpUnpackState === 'function') return window.__chpUnpackState(raw);
    if (!raw || typeof raw !== 'object') return raw;
    if (Array.isArray(raw.packed_evidence_index) && (!raw.evidence_index || !raw.evidence_index.length)) {
      const docs = raw.documents || [];
      raw.evidence_index = raw.packed_evidence_index.map(r => ({
        id: r[0], document_id: typeof r[1] === 'number' ? (docs[r[1]]?.id || '') : r[1], page: r[2], locator: r[3]
      }));
      raw.packed_evidence_index = null;
    }
    const m = raw.model;
    if (m && m.packed && Array.isArray(m.packed_assertions)) {
      const ents = m.entities || [], preds = m.pred_table || [], units = m.unit_table || [], ctxs = m.ctx_table || [], evs = m.ev_table || [];
      m.assertions = m.packed_assertions.map(r => {
        const si = r[1], oi = r[4], ui = r[5], orig = r[7];
        const c_subj = typeof si === 'number' ? ents[si].id : si;
        const c_obj = oi === null ? null : (typeof oi === 'number' ? ents[oi].id : oi);
        return {
          id: r[0], subject: r.length > 11 ? r[11] : c_subj, canonical_subject: c_subj,
          predicate: preds[r[2]], value: r[3], object_entity: r.length > 12 ? r[12] : c_obj, canonical_object: c_obj,
          unit: ui === null ? null : units[ui], confidence: r[6], origin: orig === 0 ? 'explicit' : orig,
          evidence: evs[r[8]], created_version: r[9], context: ctxs[r[10]], retirement: null, suppressed: false
        };
      });
      m.packed_assertions = m.pred_table = m.unit_table = m.ctx_table = m.ev_table = null;
      m.packed = false;
    }
    return raw;
  }

  async function loadState(prefetchedRaw = null) {
    state = unpackTrialState(prefetchedRaw || await api('/api/state?view=lite'));
    world = window.SpatialCompiler.compile(state.model, {
      evidenceIndex: state.evidence_index,
      documents: state.documents,
      events: state.events
    });
    render();
  }

  async function boot() {
    window.ContinuumIcons?.hydrate(document);
    try { applyTheme(localStorage.getItem('chp_trial_theme_v1') || 'dark'); } catch { applyTheme('dark'); }
    bindGlobalEvents();
    window.addEventListener('pagehide', closeClient);
    try {
      const pf = (window.__chpPrefetch && window.__chpPrefetch.workspace === ui.workspace) ? window.__chpPrefetch : null;
      if (pf) window.__chpPrefetch = null;
      const bootPromise = pf ? pf.bootstrap : api('/api/bootstrap');
      const statePromise = pf ? pf.state : api('/api/state?view=lite');
      const leasePromise = bootPromise.then(bootData => {
        token = bootData.token;
        return startClientLease().catch(() => {});
      });
      const rawState = await statePromise;
      await bootPromise;
      await loadState(rawState);
      void leasePromise;
      const params = new URLSearchParams(location.hash.split('?')[1] || '');
      const eq = params.get('equipment');
      const view = params.get('view');
      if (eq && world.p.entities.has(eq)) {
        if (view === '3d') openEquipmentBreakdown(eq);
        else selectEntity(eq, { fly: true });
      }
    } catch (err) {
      toast(err.message || 'Could not reach local CHP server.', true);
    }
  }

  boot();
})();
