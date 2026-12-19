/* Maitree CHP Continuum — 4 Cohesive Workspaces (Studio, Shift & Triage, Drawing Vault, Governance)
 * Exports slot-based Studio renderers so studio-app.js updates UI panels in-place
 * without destroying active WebGL canvases or dropping double-clicks.
 */
(function (root) {
  'use strict';

  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ico = (name, sz = 14) => (root.ContinuumIcons ? root.ContinuumIcons.icon(name, sz) : '');
  const fmt = d => { try { return new Date(d).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }); } catch { return String(d || ''); } };

  const NET_DOT = {
    material: 'var(--coal)',
    mechanical: 'var(--mech)',
    electrical: 'var(--elec)',
    utility: 'var(--util)',
    control: 'var(--ctrl)'
  };

  function getWatchSet() {
    try {
      const arr = JSON.parse(localStorage.getItem('chp_shift_watchlist_v1') || '[]');
      return new Set(Array.isArray(arr) ? arr : []);
    } catch { return new Set(); }
  }

  function shortLabel(lbl, parentLbl) {
    if (!lbl) return '';
    let s = lbl;
    if (parentLbl && s.toLowerCase().startsWith(parentLbl.toLowerCase() + ' ')) {
      s = s.slice(parentLbl.length + 1).trim();
    }
    s = s
      .replace(/^Belt and mechanical assemblies\s+/i, '')
      .replace(/^Tail bend and take-up pulley group\s+/i, '')
      .replace(/^Drive assembly\s+/i, '')
      .replace(/^Screen body and deck\s+/i, '')
      .replace(/^Vibrating drive assembly\s+/i, '')
      .replace(/^Springs and supports\s+/i, '');
    return s || lbl;
  }

  function formatKpiLine(kpi, fallback = '') {
    if (!kpi) return fallback;
    const bits = [];
    if (kpi.tph) bits.push(`${kpi.tph} t/h`);
    if (kpi.kw) bits.push(`${kpi.kw} kW`);
    if (kpi.bw) bits.push(`${kpi.bw} mm`);
    if (kpi.len) bits.push(`${kpi.len} m`);
    if (kpi.lift) bits.push(`+${kpi.lift} m`);
    return bits.slice(0, 3).join(' · ') || fallback;
  }

  // === SLOT 1: TOPBAR ===
  function renderStudioTopbar(world, state, ui) {
    const selId = ui.selectedId;
    const selEntity = selId ? world.p.entities.get(selId) : null;
    const detailId = ui.detailId;
    const detailEntity = detailId ? world.p.entities.get(detailId) : null;

    // Build full clickable lineage breadcrumbs when viewing detail3d or a deep sub-assembly
    let crumbsHtml = `<button type="button" data-action="reset-campus">Maitree CHP</button>`;
    const activeTarget = ui.projection === 'detail3d' ? (detailId || selId) : (selId || ui.focusId);
    if (activeTarget && world.p.entities.has(activeTarget)) {
      const chain = world.PSM.breadcrumbs(world.p, activeTarget);
      // Prepend enclosing building if located_at
      const firstId = chain[0];
      const locParent = (world.p.outgoing.get(firstId) || []).find(a => a.predicate === 'located_at' && a.canonical_object && world.p.entities.has(a.canonical_object));
      const fullChain = locParent && !chain.includes(locParent.canonical_object) ? [locParent.canonical_object, ...chain] : chain;
      fullChain.forEach((cid, idx) => {
        const lbl = world.p.entities.get(cid)?.label || cid;
        const isLast = idx === fullChain.length - 1;
        crumbsHtml += `<span>/</span>`;
        if (isLast) {
          crumbsHtml += `<strong>${esc(lbl)}</strong>`;
        } else {
          const act = ui.projection === 'detail3d' ? 'open-3d-breakdown' : 'pick-entity';
          crumbsHtml += `<button type="button" data-action="${act}" data-id="${esc(cid)}">${esc(lbl)}</button>`;
        }
      });
    } else if (ui.focusId && world.p.entities.get(ui.focusId)) {
      crumbsHtml += `<span>/</span><strong>${esc(world.p.entities.get(ui.focusId).label)}</strong>`;
    }

    return `
      <div class="ct-top-left">
        <button type="button" class="ct-pill-btn ${ui.outlinerOpen ? 'is-active' : ''}" data-action="toggle-outliner" title="Toggle Asset Hierarchy Outliner (Ctrl+B)">${ico('tree', 14)} Outliner</button>
        <div class="ct-crumbs">${crumbsHtml}</div>
      </div>
      <div class="ct-top-center">
        <div class="ct-seg" role="tablist" aria-label="Spatial Projection">
          <button type="button" class="ct-seg-btn ${ui.projection === 'campus3d' ? 'is-active' : ''}" data-action="set-proj" data-proj="campus3d">${ico('campus3d', 14)} 3D Campus</button>
          <button type="button" class="ct-seg-btn ${ui.projection === 'detail3d' ? 'is-active' : ''}" data-action="set-proj" data-proj="detail3d" title="True-scale 1:1 3D structural & sub-assembly breakdown of the selected equipment">${ico('breakdown', 14)} 3D Breakdown${detailEntity && ui.projection === 'detail3d' ? '' : ''}</button>
          <button type="button" class="ct-seg-btn ${ui.projection === 'transit2d' ? 'is-active' : ''}" data-action="set-proj" data-proj="transit2d">${ico('transit2d', 14)} Twin-Stream</button>
          <button type="button" class="ct-seg-btn ${ui.projection === 'elevation' ? 'is-active' : ''}" data-action="set-proj" data-proj="elevation">${ico('elevation', 14)} Elevation</button>
          <button type="button" class="ct-seg-btn ${ui.projection === 'circuit' ? 'is-active' : ''}" data-action="set-proj" data-proj="circuit">${ico('circuit', 14)} Z3 Circuit</button>
        </div>
      </div>
      <div class="ct-top-right">
        <button type="button" class="ct-pill-btn is-amber ${ui.simActive ? 'is-active' : ''}" data-action="toggle-sim">${ico('dualStream', 14)} Dual-Stream</button>
        ${(ui.focusId || ui.projection === 'detail3d') ? `<button type="button" class="ct-pill-btn" data-action="reset-campus">${ico('back', 13)} Campus</button>` : ''}
      </div>
    `;
  }

  // === SLOT 2: MULTI-LEVEL EXPANDABLE OUTLINER TREE ===
  function renderTreeBranch(world, ui, entityId, parentLabel, depth) {
    if (depth > 3) return '';
    const { owned, located } = root.SpatialCompiler.getDirectBreakdownChildren(world, entityId);
    const kids = [...owned, ...located];
    if (!kids.length) return '';
    const selId = ui.selectedId;
    return `<div class="ct-tree-branch">${kids.slice(0, 60).map(ch => {
      const isOpen = ui.expandedNodes?.has(ch.id);
      const isSel = selId === ch.id;
      const isDetail = ui.projection === 'detail3d' && ui.detailId === ch.id;
      const hasKids = ch.childCount > 0;
      const disp = shortLabel(ch.label, parentLabel);
      return `
        <div class="ct-tree-node">
          <div class="ct-tree-row ${isSel ? 'is-selected' : ''} ${isDetail ? 'is-detail-root' : ''}">
            ${hasKids
              ? `<button type="button" class="ct-tree-exp" data-action="toggle-node" data-id="${esc(ch.id)}" aria-label="Expand ${esc(disp)}">${ico(isOpen ? 'chevDown' : 'chevRight', 11)}</button>`
              : `<span class="ct-tree-exp is-leaf"><span class="ct-dot" style="background:${NET_DOT[ch.subsystem] || 'var(--muted)'}"></span></span>`}
            <button type="button" class="ct-tree-btn" data-action="pick-entity" data-id="${esc(ch.id)}" title="${esc(ch.label)}${ch.commonName ? ' — ' + ch.commonName : ''}">
              <span class="ct-tree-lbl">${esc(disp)}</span>
              ${hasKids ? `<span class="ct-tree-cnt">${ch.childCount}</span>` : ''}
            </button>
            <button type="button" class="ct-tree-dive" data-action="open-3d-breakdown" data-id="${esc(ch.id)}" title="Open 3D Structural Breakdown">${ico('breakdown', 12)}</button>
          </div>
          ${isOpen ? renderTreeBranch(world, ui, ch.id, ch.label, depth + 1) : ''}
        </div>
      `;
    }).join('')}</div>`;
  }

  function renderStudioOutliner(world, state, ui) {
    const selId = ui.selectedId;
    const activeNets = ui.activeNets || new Set(['material']);
    const qStr = (ui.outlinerQuery || '').trim().toLowerCase();
    const netConfig = [
      ['material', 'Coal', 'var(--coal)'],
      ['electrical', 'Power', 'var(--elec)'],
      ['mechanical', 'Drive', 'var(--mech)'],
      ['utility', 'Fluid', 'var(--util)'],
      ['control', 'Ctrl', 'var(--ctrl)']
    ];

    const treeBody = qStr ? (() => {
      const hits = world.PE.searchEntities(world.p, qStr).filter(e => !world.p.refs.has(e.id) && e.category !== 'document').slice(0, 60);
      return `<div class="ct-tree-meta">${hits.length} matching tags / components</div>` +
        hits.map(e => {
          const k = world.PSM.kind(world.p, e.id);
          return `
            <div class="ct-tree-row ${selId === e.id ? 'is-selected' : ''}">
              <span class="ct-tree-exp is-leaf"><span class="ct-dot" style="background:${NET_DOT[root.SpatialCompiler.classifySubsystem(k, e.label)] || 'var(--accent)'}"></span></span>
              <button type="button" class="ct-tree-btn" data-action="pick-entity" data-id="${esc(e.id)}" title="${esc(e.label)}">
                <span class="ct-tree-lbl">${esc(e.label)}</span>
              </button>
              <button type="button" class="ct-tree-dive" data-action="open-3d-breakdown" data-id="${esc(e.id)}" title="Open 3D Structural Breakdown">${ico('breakdown', 12)}</button>
            </div>
          `;
        }).join('');
    })() : world.zones.map(z => {
      const isOpen = ui.openZones.has(z.id);
      return `
        <div class="ct-zone-grp">
          <button type="button" class="ct-zone-hdr" data-action="toggle-zone" data-zone="${esc(z.id)}">
            <span><span class="mono">${esc(z.number)}</span>${esc(z.short)}</span>
            <span class="ct-zone-cnt">${z.items.length}</span>
          </button>
          ${isOpen ? `<div class="ct-zone-items">${z.items.map(it => {
            const kids = root.SpatialCompiler.getDirectBreakdownChildren(world, it.id).all;
            const hasKids = kids.length > 0;
            const nodeOpen = ui.expandedNodes?.has(it.id);
            const isDetail = ui.projection === 'detail3d' && ui.detailId === it.id;
            return `
              <div class="ct-tree-node">
                <div class="ct-tree-row ${selId === it.id ? 'is-selected' : ''} ${isDetail ? 'is-detail-root' : ''}">
                  ${hasKids
                    ? `<button type="button" class="ct-tree-exp" data-action="toggle-node" data-id="${esc(it.id)}" aria-label="Expand ${esc(it.label)}">${ico(nodeOpen ? 'chevDown' : 'chevRight', 11)}</button>`
                    : `<span class="ct-tree-exp is-leaf"><span class="ct-dot" style="background:${it.stream === 'A' ? 'var(--coal)' : it.stream === 'B' ? 'var(--stream-b)' : 'var(--accent)'}"></span></span>`}
                  <button type="button" class="ct-tree-btn" data-action="pick-entity" data-id="${esc(it.id)}" title="${esc(it.label)}${it.commonName ? ' — ' + it.commonName : ''}">
                    <span class="ct-tree-lbl">${esc(it.label)}</span>
                    <span class="ct-tree-dots">
                      ${hasKids ? `<span class="ct-tree-cnt">${kids.length}</span>` : ''}
                      ${it.conflictCount ? '<span class="ct-dot is-warn" title="Conflicts"></span>' : ''}
                      ${it.eventCount ? '<span class="ct-dot is-event" title="Events"></span>' : ''}
                    </span>
                  </button>
                  <button type="button" class="ct-tree-dive" data-action="open-3d-breakdown" data-id="${esc(it.id)}" title="Open 3D Structural Breakdown">${ico('breakdown', 12)}</button>
                </div>
                ${nodeOpen ? renderTreeBranch(world, ui, it.id, it.label, 1) : ''}
              </div>
            `;
          }).join('')}</div>` : ''}
        </div>
      `;
    }).join('');

    return `
      <div class="ct-outliner-head">
        <input type="search" id="ct-outliner-search" class="ct-search-input" placeholder="Filter 5,801 tags, KKS or aliases…" value="${esc(ui.outlinerQuery || '')}">
        <div class="ct-layer-mixer" role="group" aria-label="5-Discipline Layer Mixer">
          ${netConfig.map(([k, lbl, col]) => `
            <button type="button" class="ct-net-chip ${activeNets.has(k) ? 'is-on' : ''}" data-action="toggle-net" data-net="${k}" style="--net-c:${col}">
              ${ico(k, 13)}
              <span>${lbl}</span>
            </button>
          `).join('')}
        </div>
      </div>
      <div class="ct-tree-scroll" id="ct-tree-scroll">${treeBody}</div>
    `;
  }

  // === SLOT 3: SIMULATOR / BLAST SUBBAR ===
  function renderStudioSubbar(world, state, ui) {
    const dual = ui.dual;
    const blast = ui.blast;
    if (ui.simActive && dual) {
      return `
        <div class="ct-subbar">
          <div class="ct-subbar-grp">
            <span class="mono" style="color:var(--coal);font-weight:700">STREAM A</span>
            <select id="ct-sim-a">
              <option value="off">Off</option>
              ${Object.entries(root.SpatialCompiler.STREAM_PRESETS).map(([k, v]) => `<option value="${k}" ${ui.simCfg.streamA === k ? 'selected' : ''}>${esc(v.label)}</option>`).join('')}
            </select>
            <span class="mono" style="color:var(--stream-b);font-weight:700;margin-left:6px">STREAM B</span>
            <select id="ct-sim-b">
              <option value="off">Off</option>
              ${Object.entries(root.SpatialCompiler.STREAM_PRESETS).map(([k, v]) => `<option value="${k}" ${ui.simCfg.streamB === k ? 'selected' : ''}>${esc(v.label)}</option>`).join('')}
            </select>
          </div>
          <div class="ct-subbar-grp">
            <span class="ct-kpi-pill"><span>Total</span><strong>${dual.totalTph.toLocaleString()} t/h</strong></span>
            <span class="ct-kpi-pill"><span>Connected</span><strong>${(dual.totalKw / 1000).toFixed(2)} MW</strong></span>
            <span class="ct-kpi-pill ${dual.contentions.size ? 'is-warn' : ''}"><span>Contention</span><strong>${dual.contentions.size ? dual.contentions.size + ' shared' : 'Clear'}</strong></span>
          </div>
        </div>
      `;
    }
    if (blast) {
      return `
        <div class="ct-subbar">
          <div class="ct-subbar-grp">
            <span class="mono" style="color:var(--elec);font-weight:700">BLAST RADIUS X-RAY</span>
            <strong>${esc(blast.originLabel)}</strong>
            <span class="ct-kpi-pill"><span>Impacted Units</span><strong>${blast.summary.totalHosts}</strong></span>
            <span class="ct-kpi-pill"><span>Coal Impact</span><strong>${esc(blast.summary.survivesStream)}</strong></span>
          </div>
          <button type="button" class="ct-pill-btn is-danger" data-action="clear-blast">Clear X-Ray</button>
        </div>
      `;
    }
    return '';
  }

  // === SLOT 4: VIEWPORT HUDs (CAMPUS 3D & EQUIPMENT 3D BREAKDOWN) ===
  function renderCampusHudTop(ui) {
    return `
      <div class="ct-hud-card">
        ${['campus', 'jetty', 'yards', 'silos', 'bunkers', 'plan', 'side'].map(pr => `
          <button type="button" class="ct-pill-btn" data-action="cam-preset" data-preset="${pr}">${esc(pr.charAt(0).toUpperCase() + pr.slice(1))}</button>
        `).join('')}
      </div>
      <div class="ct-hud-card">
        <button type="button" class="ct-pill-btn ${ui.clip?.enabled ? 'is-active' : ''}" data-action="toggle-clip">${ico('section', 13)} Section Cut</button>
        ${ui.clip?.enabled ? `<button type="button" class="ct-pill-btn" data-action="cycle-clip-axis">Axis: ${(ui.clip.axis || 'y').toUpperCase()}</button>` : ''}
        <button type="button" class="ct-pill-btn ${ui.xrayMode ? 'is-active' : ''}" data-action="toggle-xray" title="Ghost building shells and click internal machines directly">${ico('xray', 13)} X-Ray</button>
      </div>
    `;
  }

  function renderCampusHudBottom(world, ui) {
    const selId = ui.selectedId;
    const selEntity = selId ? world.p.entities.get(selId) : null;
    const pl = selId ? world.placements.get(selId) : null;
    const enc = selId ? world.resolveParentEnclosure?.(selId) : null;
    const kpi = selId ? root.SpatialCompiler.extractKpi(world.p, selId) : null;
    const kin = ui.kin || {};
    const clip = ui.clip || {};

    const sliders = [];
    const kinTarget = (ui.focusId && world.placements.get(ui.focusId)) || pl;
    if (kinTarget?.kind === 'stacker') {
      sliders.push(['Slew', 'slewDeg', 0, 100, 1, kin.slewDeg ?? 48, '°']);
      sliders.push(['Luff', 'luffDeg', -8, 14, 0.5, kin.luffDeg ?? 8, '°']);
      sliders.push(['Travel', 'travelM', -18, 18, 0.5, kin.travelM ?? 0, 'm']);
    } else if (kinTarget?.kind === 'ship') {
      sliders.push(['Trolley', 'trolleyX', -32, 12, 0.5, kin.trolleyX ?? -18, 'm']);
      sliders.push(['Hoist', 'grabHoistM', -7, 22, 0.5, kin.grabHoistM ?? 6, 'm']);
      sliders.push(['Boom', 'boomLuffDeg', 0, 75, 1, kin.boomLuffDeg ?? 4, '°']);
      sliders.push(['Travel', 'travelM', -18, 18, 0.5, kin.travelM ?? 0, 'm']);
    } else if (kinTarget?.kind === 'reclaimer') {
      sliders.push(['Main Boom', 'mainBoomDeg', -28, 10, 0.5, kin.mainBoomDeg ?? -14, '°']);
      sliders.push(['Travel', 'travelM', -18, 18, 0.5, kin.travelM ?? 0, 'm']);
    }
    if (clip.enabled) {
      const range = clip.axis === 'x' ? [-260, 260] : clip.axis === 'z' ? [-340, 310] : [0, 68];
      sliders.push(['Cut ' + (clip.axis || 'Y').toUpperCase(), '__clip', range[0], range[1], 1, Math.max(range[0], Math.min(range[1], clip.offset ?? 28)), 'm']);
    }

    const actionPill = selEntity ? (() => {
      const kpiTxt = formatKpiLine(kpi, world.PSM.kind(world.p, selId));
      const canPeek = Boolean(pl?.isEnclosure || (enc && enc.id !== selId));
      const peekTargetId = pl?.isEnclosure ? selId : enc?.id;
      const isPeeking = Boolean(peekTargetId && ui.focusId === peekTargetId);
      const childCnt = root.SpatialCompiler.getDirectBreakdownChildren(world, selId).all.length;
      return `
        <div class="ct-sel-dock">
          <div class="ct-sel-meta">
            <strong>${esc(selEntity.label)}</strong>
            <span class="mono">${esc(kpiTxt)}${childCnt ? ` · ${childCnt} parts` : ''}</span>
          </div>
          <div class="ct-sel-btns">
            <button type="button" class="ct-btn is-sm" data-action="open-3d-breakdown" data-id="${esc(selId)}">${ico('breakdown', 13)} 3D Breakdown</button>
            ${canPeek ? `<button type="button" class="ct-pill-btn ${isPeeking ? 'is-active' : ''}" data-action="peek-enclosure" data-id="${esc(peekTargetId)}">${ico('xray', 13)} ${isPeeking ? 'Close Shell' : 'Peek Inside'}</button>` : ''}
            <button type="button" class="ct-pill-btn" data-action="focus-campus-sel">${ico('focus', 13)} Fly</button>
            <button type="button" class="ct-pill-btn is-elec" data-action="blast-from" data-id="${esc(selId)}">${ico('blast', 13)} Blast</button>
          </div>
        </div>
      `;
    })() : `<div class="ct-canvas-tip">Click any structure or machine to inspect · Double-click to open 1:1 3D Structural Breakdown · Drag to orbit · Shift+Drag to pan</div>`;

    const kinBar = (sliders.length || (ui.focusId && world.placements.get(ui.focusId)?.isEnclosure)) ? `
      <div class="ct-kin-hud">
        ${sliders.map(([lbl, prop, min, max, step, val, unit]) => `
          <label class="ct-kin-slider">
            <span>${esc(lbl)} <b>${esc(val)}${esc(unit)}</b></span>
            <input type="range" min="${min}" max="${max}" step="${step}" value="${val}" data-kin-prop="${esc(prop)}">
          </label>
        `).join('')}
        ${ui.focusId && world.placements.get(ui.focusId)?.isEnclosure ? `<button type="button" class="ct-pill-btn ${ui.exploded ? 'is-active' : ''}" data-action="toggle-explode">${ico('explode', 13)} Explode</button>` : ''}
      </div>
    ` : '';

    return `${actionPill}${kinBar}`;
  }

  function renderDetailHudTop(world, ui, sceneData) {
    const detailId = ui.detailId || ui.selectedId;
    const parentIds = detailId ? world.PSM.closestParents(world.p, detailId) : [];
    const locParent = detailId ? (world.p.outgoing.get(detailId) || []).find(a => a.predicate === 'located_at' && a.canonical_object && world.p.entities.has(a.canonical_object))?.canonical_object : null;
    const upParentId = parentIds[0] || locParent || null;
    const upParentLbl = upParentId ? world.p.entities.get(upParentId)?.label : null;
    const partCount = sceneData ? sceneData.items.filter(i => !i.isContext).length : 0;

    return `
      <div class="ct-hud-card ct-hud-compact">
        <button type="button" class="ct-pill-btn" data-action="set-proj" data-proj="campus3d" title="Back to 3D Plant Campus">${ico('back', 12)} Campus</button>
        ${upParentId ? `<button type="button" class="ct-pill-btn" data-action="open-3d-breakdown" data-id="${esc(upParentId)}" title="Step up to ${esc(upParentLbl)}">${ico('up', 12)} ${esc(upParentLbl.length > 13 ? upParentLbl.slice(0, 11) + '…' : upParentLbl)}</button>` : ''}
        <select class="ct-hud-select" id="ct-detail-cam-sel" aria-label="3D Camera Angle" title="Select 3D Camera Angle">
          <option value="iso">3D Iso</option>
          <option value="side">GA Side</option>
          <option value="front">Front / Span</option>
          <option value="top">Plan View</option>
          <option value="fit-selected">Fit Selected</option>
          <option value="fit">Fit All</option>
        </select>
      </div>
      <div class="ct-hud-card ct-hud-compact">
        <button type="button" class="ct-pill-btn ${ui.partsDrawerOpen ? 'is-active' : ''}" data-action="toggle-parts-drawer" title="Toggle docked 3D Parts Breakdown list">${ico('parts', 12)} Parts (${partCount})</button>
        <button type="button" class="ct-pill-btn ${ui.exploded ? 'is-active' : ''}" data-action="toggle-explode">${ico('explode', 12)} Explode</button>
        <button type="button" class="ct-pill-btn ${ui.xrayMode ? 'is-active' : ''}" data-action="toggle-xray">${ico('xray', 12)} X-Ray</button>
        <button type="button" class="ct-pill-btn ${ui.clip?.enabled ? 'is-active' : ''}" data-action="toggle-clip">${ico('section', 12)} Cut</button>
        ${ui.clip?.enabled ? `<button type="button" class="ct-pill-btn" data-action="cycle-clip-axis">${(ui.clip.axis || 'y').toUpperCase()}</button>` : ''}
        <button type="button" class="ct-pill-btn ${ui.showLabels ? 'is-active' : ''}" data-action="toggle-labels">${ico('tag', 12)} Labels</button>
        <button type="button" class="ct-pill-btn ${ui.showDims ? 'is-active' : ''}" data-action="toggle-dims">${ico('ruler', 12)} Dims</button>
        <button type="button" class="ct-pill-btn is-amber ${ui.kin?.animating ? 'is-active' : ''}" data-action="toggle-anim" title="Animate mechanism">${ico(ui.kin?.animating ? 'pause' : 'play', 11)}</button>
      </div>
    `;
  }

  function renderDetailPartsDrawer(world, ui, sceneData) {
    if (!ui.partsDrawerOpen || !sceneData) return '';
    const detailId = sceneData.entityId;
    const hostTitle = sceneData.scene?.title || '';
    const core = sceneData.items.filter(i => !i.isContext);
    const ctx = sceneData.items.filter(i => i.isContext);
    const byNet = new Map();
    for (const it of core) {
      if (!byNet.has(it.network)) byNet.set(it.network, []);
      byNet.get(it.network).push(it);
    }
    const netNames = { material: 'Material & Process', mechanical: 'Mechanical & Structure', electrical: 'Electrical & Drives', control: 'Control & Protection', utility: 'Utilities, Fluid & Dust' };

    const renderRow = (it) => {
      const isSel = ui.selectedPartKey === it.part_key || (!ui.selectedPartKey && ui.selectedId === it.entity_id && it.entity_id !== detailId);
      const canDrill = it.entity_id && it.entity_id !== detailId;
      const swatch = `rgb(${Math.round(it.color[0] * 255)},${Math.round(it.color[1] * 255)},${Math.round(it.color[2] * 255)})`;
      const disp = shortLabel(it.label.split('(')[0].trim(), hostTitle) || it.label;
      return `
        <div class="ct-part-row ${isSel ? 'is-selected' : ''}" data-part-hover="${esc(it.part_key)}">
          <button type="button" class="ct-part-main" data-action="pick-3d-part" data-part-key="${esc(it.part_key)}" data-id="${esc(it.entity_id)}" title="${esc(it.spec)}">
            <span class="ct-part-swatch" style="background:${swatch}"></span>
            <span class="ct-part-txt">
              <strong>${esc(disp)}</strong>
              <small>${esc(it.spec.length > 68 ? it.spec.slice(0, 66) + '…' : it.spec)}</small>
            </span>
          </button>
          ${canDrill ? `<button type="button" class="ct-part-drill" data-action="open-3d-breakdown" data-id="${esc(it.entity_id)}" title="Open 3D Breakdown of ${esc(disp)}">3D ↗</button>` : ''}
        </div>
      `;
    };

    return `
      <div class="ct-parts-drawer" aria-label="3D Structural Parts Breakdown">
        <div class="ct-parts-head">
          <div>
            <strong>3D Structural Breakdown</strong>
            <span class="mono">${core.length} clickable assemblies · ${ctx.length} context</span>
          </div>
          <button type="button" class="ct-icon-btn" data-action="toggle-parts-drawer" title="Hide Parts Panel">×</button>
        </div>
        <div class="ct-parts-scroll">
          ${['material', 'mechanical', 'electrical', 'control', 'utility'].filter(n => byNet.has(n)).map(n => `
            <div class="ct-parts-grp">
              <div class="ct-parts-grp-title"><span class="ct-dot" style="background:${NET_DOT[n]}"></span>${netNames[n]} <span class="mono">${byNet.get(n).length}</span></div>
              ${byNet.get(n).map(renderRow).join('')}
            </div>
          `).join('')}
          ${ctx.length ? `
            <details class="ct-parts-grp">
              <summary class="ct-parts-grp-title">Structure &amp; Connected Context <span class="mono">${ctx.length}</span></summary>
              ${ctx.map(renderRow).join('')}
            </details>
          ` : ''}
        </div>
      </div>
    `;
  }

  function renderDetailHudBottom(world, ui, sceneData) {
    if (!sceneData) return '';
    const mode = sceneData.controlsMode;
    const kin = ui.kin || {};
    const clip = ui.clip || {};
    const sliders = [];

    if (mode === 'stacker') {
      sliders.push(['Slew', 'slewDeg', 0, 100, 1, kin.slewDeg ?? 48, '°']);
      sliders.push(['Luff', 'luffDeg', -8, 14, 0.5, kin.luffDeg ?? 8, '°']);
      sliders.push(['Travel', 'travelM', -18, 18, 0.5, kin.travelM ?? 0, 'm']);
    } else if (mode === 'ship') {
      sliders.push(['Trolley', 'trolleyX', -32, 12, 0.5, kin.trolleyX ?? -16, 'm']);
      sliders.push(['Hoist', 'grabHoistM', -7, 22, 0.5, kin.grabHoistM ?? 4, 'm']);
      sliders.push(['Boom', 'boomLuffDeg', 0, 75, 1, kin.boomLuffDeg ?? 0, '°']);
      sliders.push(['Travel', 'travelM', -18, 18, 0.5, kin.travelM ?? 0, 'm']);
    } else if (mode === 'reclaimer') {
      sliders.push(['Main Boom', 'mainBoomDeg', -28, 10, 0.5, kin.mainBoomDeg ?? -14, '°']);
      sliders.push(['Aux Boom', 'auxBoomDeg', -26, 12, 0.5, kin.auxBoomDeg ?? -16, '°']);
      sliders.push(['Travel', 'travelM', -18, 18, 0.5, kin.travelM ?? 0, 'm']);
    } else if (mode === 'universal') {
      sliders.push(['Stroke/Gap', 'actPct', 0, 100, 1, kin.actPct ?? 65, '%']);
      sliders.push(['Drive', 'drivePct', 0, 100, 1, kin.drivePct ?? 75, '%']);
      sliders.push(['Hood/Open', 'openPct', 0, 100, 1, kin.openPct ?? 20, '%']);
    }

    if (clip.enabled) {
      sliders.push(['Cut ' + (clip.axis || 'Y').toUpperCase(), '__clip', -35, 58, 0.5, clip.offset ?? 18, 'm']);
    }

    const telemHtml = (sceneData.telemetry || []).length ? `
      <div class="ct-telem-strip">
        ${sceneData.telemetry.slice(0, 4).map(t => `<div class="ct-telem-stat"><span>${esc(t.label)}</span><strong>${esc(t.value)}</strong></div>`).join('')}
      </div>
    ` : '';

    const slidersHtml = sliders.length ? `
      <div class="ct-kin-hud">
        ${sliders.map(([lbl, prop, min, max, step, val, unit]) => `
          <label class="ct-kin-slider">
            <span>${esc(lbl)} <b>${esc(val)}${esc(unit)}</b></span>
            <input type="range" min="${min}" max="${max}" step="${step}" value="${val}" data-kin-prop="${esc(prop)}">
          </label>
        `).join('')}
      </div>
    ` : '';

    return `${telemHtml}${slidersHtml}`;
  }

  // === SLOT 5: UPGRADED 5-TAB UNIFIED ENGINEERING INSPECTOR ===
  function renderInspectorInner(world, state, ui) {
    const { p, PE, PSM } = world;
    const id = ui.selectedId;
    const e = id ? p.entities.get(id) : null;
    if (!e) {
      return `
        <div class="ct-insp-head">
          <span class="ct-insp-eyebrow">CONTINUUM INSPECTOR</span>
          <h2 class="ct-insp-title">Maitree STPP · 2×660 MW CHP</h2>
          <p class="ct-insp-sub">Click any structure or machine on the 3D canvas to inspect details, or double-click to launch its 1:1 3D Structural Breakdown.</p>
        </div>
        <div class="ct-insp-body">
          <div class="ct-kpi-grid">
            <div class="ct-kpi-box"><span>Canonical Entities</span><strong>${p.entities.size.toLocaleString()}</strong></div>
            <div class="ct-kpi-box"><span>Active Facts</span><strong>${p.facts.length.toLocaleString()}</strong></div>
            <div class="ct-kpi-box"><span>Network Edges</span><strong>${p.networks.length.toLocaleString()}</strong></div>
            <div class="ct-kpi-box"><span>CAD Region Boxes</span><strong>${world.cadIndex.totalRegions.toLocaleString()}</strong></div>
          </div>
          <div class="ct-card"><div class="ct-card-body">
            <strong style="font-size:12.5px">Open 1:1 3D Structural Breakdowns</strong>
            <p style="font-size:11.5px;color:var(--muted);margin:4px 0 8px">Jump straight into clickable, explodable 3D engineering models:</p>
            <div style="display:flex;flex-wrap:wrap;gap:6px">
              <button type="button" class="ct-pill-btn" data-action="dive-label" data-label="Coal Ship Unloader-1">SUL-1 Unloader</button>
              <button type="button" class="ct-pill-btn" data-action="dive-label" data-label="UEE-1">UEE-1 Screenhouse</button>
              <button type="button" class="ct-pill-btn" data-action="dive-label" data-label="EAD-1">EAD-1 Stacker</button>
              <button type="button" class="ct-pill-btn" data-action="dive-label" data-label="EAF-1">EAF-1 Reclaimer</button>
              <button type="button" class="ct-pill-btn" data-action="dive-label" data-label="Coal Blending Silo House">UEE-2 Silos</button>
              <button type="button" class="ct-pill-btn" data-action="dive-label" data-label="UEE-3">UEE-3 Crusher House</button>
              <button type="button" class="ct-pill-btn" data-action="dive-label" data-label="EBC-1">EBC-1 Ring Granulator</button>
              <button type="button" class="ct-pill-btn" data-action="dive-label" data-label="EBA-18A">EBA-18A High-Lift Belt</button>
              <button type="button" class="ct-pill-btn" data-action="dive-label" data-label="Unit-1 Coal Bunker Bay">Unit-1 Bunker Bay</button>
              <button type="button" class="ct-pill-btn" data-action="dive-label" data-label="CHP MCC-2 HT Switch Board">MCC-2 3.3 kV</button>
            </div>
          </div></div>
        </div>
      `;
    }

    const flow = PE.buildEquipmentFlow(p, id);
    const bd = root.SpatialCompiler.compileEquipmentBreakdown(world, id);
    const kind = PSM.kind(p, id);
    const isWatched = getWatchSet().has(id);
    const pl = world.placements.get(id);
    const tab = ui.inspTab || 'specs';
    const conflicts = flow?.qualifications || [];
    const prot = flow?.protectionSummary || {};
    const protCount = (prot.trips?.length || 0) + (prot.permissives?.length || 0) + (prot.specificRules?.length || 0);
    const wireCount = (flow?.wiringGroups || []).reduce((n, g) => n + g.all.length, 0);
    const cadList = world.cadIndex.byEntityId.get(id) || [];
    const partsCount = bd?.rollups?.directCount || 0;
    const evPageMap = new Map((state.evidence_index || []).map(ev => [ev.id, ev.page]));
    const eqEvents = (state.events || []).filter(ev => ev.canonical_equipment === id);

    const pageChip = (fact) => {
      const sup = fact?.evidence?.[0];
      if (!sup) return '';
      const pg = evPageMap.get(sup.evidence_id);
      return `<button type="button" class="ct-src-chip" data-action="open-fact-cad" data-id="${esc(fact.id)}">${pg ? 'p.' + pg : 'CAD'}</button>`;
    };

    // Lineage chips (Parent assembly / Located building)
    const lineageBits = [];
    if (bd?.locatedParents?.length) {
      for (const lp of bd.locatedParents) {
        lineageBits.push(`<button type="button" class="ct-lineage-chip" data-action="pick-entity" data-id="${esc(lp.id)}" title="Inspect containing building">In: ${esc(lp.label)}</button>`);
      }
    }
    if (bd?.lineage?.length > 1) {
      const par = bd.lineage[bd.lineage.length - 2];
      lineageBits.push(`<button type="button" class="ct-lineage-chip" data-action="pick-entity" data-id="${esc(par.id)}" title="Inspect parent assembly">Part of: ${esc(par.label)}</button>`);
    }

    let bodyHtml = '';

    if (tab === 'parts') {
      const r = bd.rollups;
      const rollupsHtml = `
        <div class="ct-kpi-grid">
          <div class="ct-kpi-box"><span>Direct Sub-Units</span><strong>${r.directCount}</strong></div>
          <div class="ct-kpi-box"><span>Total Hierarchy</span><strong>${r.totalDescendants}</strong></div>
          <div class="ct-kpi-box"><span>Installed Drive</span><strong>${r.totalKw ? r.totalKw + ' kW' : '—'}</strong></div>
          <div class="ct-kpi-box"><span>Instruments / Trips</span><strong>${r.sensorCount} / ${protCount}</strong></div>
        </div>
      `;

      if (!bd.groups.length) {
        const parentLink = bd.lineage.length > 1 ? bd.lineage[bd.lineage.length - 2] : bd.locatedParents[0];
        bodyHtml = rollupsHtml + `
          <div class="ct-card"><div class="ct-card-body">
            <strong style="font-size:12.5px">Leaf Engineering Component</strong>
            <p style="font-size:12px;color:var(--muted);margin:6px 0 10px">This entity is a terminal component with no deeper child records in SQLite. Inspect its full datasheet in <b>Specs</b> or view its 3D structural placement.</p>
            <div style="display:flex;gap:6px;flex-wrap:wrap">
              <button type="button" class="ct-btn is-sm" data-action="open-3d-breakdown" data-id="${esc(id)}">${ico('breakdown', 13)} View 3D Model</button>
              ${parentLink ? `<button type="button" class="ct-btn is-sm is-secondary" data-action="pick-entity" data-id="${esc(parentLink.id)}">↑ Parent: ${esc(parentLink.label)}</button>` : ''}
            </div>
          </div></div>
        `;
      } else {
        bodyHtml = rollupsHtml + bd.groups.map(g => `
          <details class="ct-spec-card" open>
            <summary>
              <span style="display:inline-flex;align-items:center;gap:6px"><span class="ct-dot" style="background:${g.color}"></span>${esc(g.title)}</span>
              <span class="mono">${g.items.length}</span>
            </summary>
            ${g.items.map(it => {
              const disp = shortLabel(it.label, e.label);
              const kpiStr = formatKpiLine(it.kpi, it.commonName || it.kind);
              const subPreview = it.childCount > 0 ? root.SpatialCompiler.getDirectBreakdownChildren(world, it.id).all.slice(0, 6) : [];
              return `
                <div class="ct-bom-card">
                  <div class="ct-bom-top">
                    <button type="button" class="ct-bom-name" data-action="pick-entity" data-id="${esc(it.id)}" title="${esc(it.label)}">${esc(disp)}</button>
                    <div class="ct-bom-btns">
                      ${it.relation === 'located_at' ? '<span class="ct-mini-badge">Located</span>' : ''}
                      ${it.childCount ? `<span class="ct-mini-badge is-accent">+${it.childCount}</span>` : ''}
                      <button type="button" class="ct-src-chip" data-action="open-3d-breakdown" data-id="${esc(it.id)}" title="Open 1:1 3D Breakdown">3D ↗</button>
                    </div>
                  </div>
                  <div class="ct-bom-sub mono">${esc(kpiStr)}</div>
                  ${subPreview.length ? `
                    <div class="ct-bom-chips">
                      ${subPreview.map(sc => `<button type="button" class="ct-bom-chip" data-action="pick-entity" data-id="${esc(sc.id)}">${esc(shortLabel(sc.label, it.label))}</button>`).join('')}
                      ${it.childCount > subPreview.length ? `<button type="button" class="ct-bom-chip is-more" data-action="pick-entity" data-id="${esc(it.id)}">+${it.childCount - subPreview.length} more</button>` : ''}
                    </div>
                  ` : ''}
                </div>
              `;
            }).join('')}
          </details>
        `).join('');
      }
    } else if (tab === 'logic') {
      const renderGroup = (title, items) => items?.length ? `
        <details class="ct-spec-card" open>
          <summary>${esc(title)} <span class="mono">${items.length}</span></summary>
          ${items.map(r => `
            <div class="ct-spec-row">
              <div class="ct-spec-key">${esc(r.title)}</div>
              <div class="ct-spec-val"><span>${esc(r.detail)}</span>${r.fact?.evidence?.[0] ? pageChip(r.fact) : ''}</div>
            </div>
          `).join('')}
        </details>` : '';
      const parentFallback = bd?.lineage?.length > 1 ? bd.lineage[bd.lineage.length - 2] : null;
      bodyHtml = (renderGroup('Safety Trips & Faults', prot.trips) +
        renderGroup('Start Permissives (Ready)', prot.permissives) +
        renderGroup('Route & Sequence Rules', [...(prot.specificRules || []), ...(prot.sequence || [])])) ||
        `<div class="ct-card"><div class="ct-card-body"><p style="font-size:12px;color:var(--muted);margin:0 0 8px">No direct trip or permissive assertions on this identity.</p>${parentFallback ? `<button type="button" class="ct-btn is-sm is-secondary" data-action="pick-entity" data-id="${esc(parentFallback.id)}">Check Parent: ${esc(parentFallback.label)}</button>` : ''}</div></div>`;
    } else if (tab === 'nets') {
      const groups = flow?.wiringGroups || [];
      bodyHtml = groups.map(g => `
        <details class="ct-spec-card" open>
          <summary>${esc(g.title)} <span class="mono">${g.all.length}</span></summary>
          ${g.all.map(a => {
            const out = a.canonical_subject === id;
            const otherId = out ? a.canonical_object : a.canonical_subject;
            const otherLbl = p.entities.get(otherId)?.label || otherId;
            return `
              <div class="ct-spec-row">
                <div class="ct-spec-key">${out ? 'TO →' : '← FROM'} <button type="button" style="color:var(--accent);font-weight:700;text-align:left" data-action="pick-entity" data-id="${esc(otherId)}">${esc(otherLbl)}</button>${a.context?.condition ? `<small>${esc(a.context.condition)}</small>` : ''}</div>
                <div class="ct-spec-val"><span>${esc(PE.pretty(a.predicate))}</span>${a.evidence?.[0] ? pageChip(a) : ''}</div>
              </div>
            `;
          }).join('')}
        </details>
      `).join('') || '<p style="font-size:12px;color:var(--muted)">No direct documented network links on this identity.</p>';
    } else if (tab === 'cad') {
      const activeCad = ui.activeCad || cadList[0] || null;
      // Group unique cited sheets so user can flip across every drawing citing this equipment
      const sheets = [];
      const seenEv = new Set();
      for (const item of cadList) {
        if (seenEv.has(item.evidenceId)) continue;
        seenEv.add(item.evidenceId);
        sheets.push(item);
      }
      const sheetStrip = sheets.length > 1 ? `
        <div class="ct-sheet-strip">
          ${sheets.slice(0, 12).map((sh, i) => `
            <button type="button" class="ct-pill-btn ${activeCad?.evidenceId === sh.evidenceId ? 'is-active' : ''}" data-action="pick-insp-cad" data-idx="${i}" title="${esc(sh.docName)}">${esc(sh.docName.slice(0, 18))}${sh.docName.length > 18 ? '…' : ''} p.${sh.page}</button>
          `).join('')}
        </div>
      ` : '';
      bodyHtml = sheetStrip + root.ContinuumCadLoupe.renderLoupe(world, state, activeCad, { workspace: ui.workspace });
    } else {
      // SPECS TAB (Overview, Aliases, Role, KPIs, Filterable Complete Specs, Conflicts, Shift History)
      const roleHtml = flow?.roleStatements?.length ? `
        <div class="ct-role-box">${flow.roleStatements.map(rs => `<div>${esc(rs.text)}</div>`).join('')}</div>
      ` : '';
      const aliases = (flow?.searchAliases || []).filter(al => al.toLowerCase() !== e.label.toLowerCase()).slice(0, 8);
      const aliasHtml = aliases.length ? `
        <div class="ct-alias-row">${aliases.map(al => `<span class="ct-alias-chip">${esc(al)}</span>`).join('')}</div>
      ` : '';
      const metricsHtml = flow?.headlineMetrics?.length ? `
        <div class="ct-kpi-grid">
          ${flow.headlineMetrics.slice(0, 6).map(m => `
            <div class="ct-kpi-box">
              <div style="display:flex;justify-content:space-between;gap:4px"><span>${esc(m.label)}</span>${pageChip(m.fact)}</div>
              <strong>${esc(m.value)}</strong>
            </div>
          `).join('')}
        </div>
      ` : '';
      const qualHtml = conflicts.length ? `
        <div class="ct-conflict-box">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px">
            <strong>${conflicts.length} Source Qualification / Conflict${conflicts.length === 1 ? '' : 's'}</strong>
            <button type="button" class="ct-src-chip" data-action="open-conflicts-for" data-label="${esc(e.label)}">Compare ↗</button>
          </div>
          <div style="margin-top:4px;font-size:11px;color:var(--ink-2)">${esc(String(conflicts[0].fact?.value || '').slice(0, 160))}</div>
        </div>
      ` : '';

      const specQ = (ui.specQuery || '').trim().toLowerCase();
      const totalSpecRows = (flow?.sections || []).reduce((n, s) => n + s.rows.length, 0);
      const filterHtml = totalSpecRows > 6 ? `
        <input type="search" id="ct-spec-search" class="ct-search-input" style="margin-bottom:10px" placeholder="Filter ${totalSpecRows} specifications…" value="${esc(ui.specQuery || '')}">
      ` : '';

      const secsHtml = (flow?.sections || []).map((sec, idx) => {
        const rows = specQ
          ? sec.rows.filter(r => (r.key + ' ' + r.value + ' ' + (r.unit || '') + ' ' + (r.condition || '')).toLowerCase().includes(specQ))
          : sec.rows;
        if (!rows.length) return '';
        return `
          <details class="ct-spec-card" ${(idx < 3 && !sec.collapsedByDefault) || specQ ? 'open' : ''}>
            <summary>${esc(sec.title)} <span class="mono">${rows.length}</span></summary>
            ${rows.map(r => `
              <div class="ct-spec-row">
                <div class="ct-spec-key">${esc(r.key)}${r.condition ? `<small>${esc(r.condition)}</small>` : ''}</div>
                <div class="ct-spec-val"><span>${esc(r.value)}${r.unit ? ' ' + esc(r.unit) : ''}</span>${r.fact?.evidence?.[0] ? pageChip(r.fact) : ''}</div>
              </div>
            `).join('')}
          </details>
        `;
      }).join('');

      const quickPartsCard = partsCount > 0 ? `
        <div class="ct-card" style="margin-bottom:10px"><div class="ct-card-body" style="padding:10px 12px;display:flex;justify-content:space-between;align-items:center;gap:8px">
          <div>
            <strong style="font-size:12px">${partsCount} Sub-Assemblies &amp; Internal Equipment</strong>
            <div style="font-size:11px;color:var(--muted)">${bd.rollups.totalDescendants} total hierarchy records${bd.rollups.totalKw ? ` · ${bd.rollups.totalKw} kW drive load` : ''}</div>
          </div>
          <button type="button" class="ct-btn is-sm" data-action="insp-tab" data-tab="parts">View Parts →</button>
        </div></div>
      ` : '';

      const eventsHtml = eqEvents.length ? `
        <details class="ct-spec-card" open>
          <summary>Shift &amp; Operating History <span class="mono">${eqEvents.length}</span></summary>
          ${eqEvents.slice(0, 6).map(ev => `
            <div class="ct-spec-row">
              <div class="ct-spec-key"><strong>${esc(ev.summary)}</strong><small>${fmt(ev.occurred_at)}</small></div>
              <div class="ct-spec-val"><span style="color:var(--coal)">${esc(ev.current_status)}</span></div>
            </div>
          `).join('')}
        </details>
      ` : '';

      bodyHtml = roleHtml + aliasHtml + metricsHtml + qualHtml + quickPartsCard + filterHtml + secsHtml + eventsHtml;
    }

    const isInDetail = ui.projection === 'detail3d' && ui.detailId === id;
    const isEnclosure = Boolean(pl?.isEnclosure);

    return `
      <div class="ct-insp-head">
        <div class="ct-insp-top">
          <div style="min-width:0">
            <span class="ct-insp-eyebrow">${esc(kind.toUpperCase())}</span>
            <h2 class="ct-insp-title">${esc(e.label)}</h2>
            ${flow?.commonName ? `<div class="ct-insp-sub">${esc(flow.commonName)}</div>` : ''}
            ${lineageBits.length ? `<div class="ct-lineage-row">${lineageBits.join('')}</div>` : ''}
          </div>
          <button type="button" class="ct-icon-btn" data-action="clear-selection" title="Clear selection">×</button>
        </div>
        <div class="ct-insp-actions">
          <button type="button" class="ct-btn is-sm" data-action="open-3d-breakdown" data-id="${esc(id)}" title="Open interactive 1:1 3D Structural & Sub-Assembly Breakdown">${ico('breakdown', 13)} ${isInDetail ? 'Reset 3D View' : '3D Breakdown'}</button>
          ${isEnclosure && ui.projection === 'campus3d' ? `<button type="button" class="ct-pill-btn ${ui.focusId === id ? 'is-active' : ''}" data-action="peek-enclosure" data-id="${esc(id)}">${ico('xray', 13)} ${ui.focusId === id ? 'Close Shell' : 'Peek Inside'}</button>` : ''}
          <button type="button" class="ct-pill-btn is-elec ${ui.blast?.originId === id ? 'is-active' : ''}" data-action="blast-from" data-id="${esc(id)}">${ico('blast', 13)} Blast</button>
          <button type="button" class="ct-pill-btn ${isWatched ? 'is-amber is-active' : ''}" data-action="toggle-watch" data-id="${esc(id)}">${ico('watch', 13)} ${isWatched ? 'Pinned' : 'Watch'}</button>
          <button type="button" class="ct-pill-btn" data-action="open-log-modal" data-id="${esc(id)}">${ico('log', 13)} Log</button>
          <a class="ct-pill-btn" href="/#overview?equipment=${encodeURIComponent(id)}" title="Open 2.5D schematic in Classic Studio">2.5D ↗</a>
        </div>
        <div class="ct-insp-tabs is-5" role="tablist">
          <button type="button" class="ct-insp-tab ${tab === 'specs' ? 'is-active' : ''}" data-action="insp-tab" data-tab="specs">Specs</button>
          <button type="button" class="ct-insp-tab ${tab === 'parts' ? 'is-active' : ''}" data-action="insp-tab" data-tab="parts">Parts (${partsCount})</button>
          <button type="button" class="ct-insp-tab ${tab === 'logic' ? 'is-active' : ''}" data-action="insp-tab" data-tab="logic">Logic (${protCount})</button>
          <button type="button" class="ct-insp-tab ${tab === 'nets' ? 'is-active' : ''}" data-action="insp-tab" data-tab="nets">5-Net (${wireCount})</button>
          <button type="button" class="ct-insp-tab ${tab === 'cad' ? 'is-active' : ''}" data-action="insp-tab" data-tab="cad">CAD (${cadList.length})</button>
        </div>
      </div>
      <div class="ct-insp-body" id="ct-insp-body">${bodyHtml}</div>
    `;
  }

  // === SLOT 6: CORRIDOR SCRUBBER ===
  function renderStudioScrubber(world, state, ui) {
    return `
      <div class="ct-scrub-stages">
        ${world.zones.map(z => `
          <button type="button" class="ct-scrub-btn ${ui.activeStage === z.id ? 'is-active' : ''}" data-action="jump-stage" data-stage="${esc(z.id)}">
            <span class="mono">${esc(z.number)}</span>${esc(z.short)}
          </button>
        `).join('')}
      </div>
      <div class="ct-scrub-kpis">
        <span class="ct-kpi-pill"><span>Model</span><strong>v${world.version}</strong></span>
        <span class="ct-kpi-pill"><span>Conflicts</span><strong>${(state.model?.conflicts || []).length}</strong></span>
      </div>
    `;
  }

  // === VIEWPORT SHELL PER PROJECTION ===
  function renderViewportContent(world, state, ui, sceneData = null) {
    if (ui.projection === 'transit2d') {
      return root.ContinuumMaps.renderTransitMap(world, ui);
    }
    if (ui.projection === 'elevation') {
      return root.ContinuumMaps.renderElevationCascade(world, ui);
    }
    if (ui.projection === 'circuit') {
      return root.ContinuumCircuits.renderCircuitView(world, ui.selectedId || ui.detailId || ui.focusId || world.zones[0]?.items[0]?.id, ui);
    }
    if (ui.projection === 'detail3d') {
      return `
        <div class="ct-hud-top" id="ct-slot-hud-top">${renderDetailHudTop(world, ui, sceneData)}</div>
        <canvas id="ct-eq3d-canvas" class="ct-gl-canvas" tabindex="0" aria-label="Interactive 1:1 3D Equipment Breakdown"></canvas>
        <div id="ct-eq3d-overlay" class="ct-gl-overlay"></div>
        <div id="ct-eq3d-tooltip" class="ct-gl-tooltip" hidden></div>
        <div id="ct-slot-parts-drawer">${renderDetailPartsDrawer(world, ui, sceneData)}</div>
        <div class="ct-hud-bottom" id="ct-slot-hud-bottom">${renderDetailHudBottom(world, ui, sceneData)}</div>
      `;
    }
    // Default: campus3d
    return `
      <div class="ct-hud-top" id="ct-slot-hud-top">${renderCampusHudTop(ui)}</div>
      <canvas id="ct-gl-canvas" class="ct-gl-canvas" tabindex="0" aria-label="Interactive 3D Maitree Plant Campus"></canvas>
      <div id="ct-gl-overlay" class="ct-gl-overlay"></div>
      <div id="ct-gl-tooltip" class="ct-gl-tooltip" hidden></div>
      <div class="ct-hud-bottom" id="ct-slot-hud-bottom">${renderCampusHudBottom(world, ui)}</div>
    `;
  }

  function renderStudio(world, state, ui, sceneData = null) {
    const inspStyle = ui.inspWidth ? `style="--ct-insp-w:${ui.inspWidth}px"` : '';
    return `
      <div class="ct-studio" id="ct-studio-root">
        <header class="ct-topbar" id="ct-slot-topbar">${renderStudioTopbar(world, state, ui)}</header>
        <div class="ct-studio-body">
          <aside class="ct-outliner ${ui.outlinerOpen ? '' : 'is-collapsed'}" id="ct-slot-outliner" aria-label="Plant Hierarchy and Layer Mixer">${renderStudioOutliner(world, state, ui)}</aside>
          <div class="ct-center">
            <div id="ct-slot-subbar">${renderStudioSubbar(world, state, ui)}</div>
            <div class="ct-viewport" id="ct-viewport" data-proj="${esc(ui.projection)}">${renderViewportContent(world, state, ui, sceneData)}</div>
            <footer class="ct-scrubber" id="ct-slot-scrubber" aria-label="2.2 km Plant Corridor Scrubber">${renderStudioScrubber(world, state, ui)}</footer>
          </div>
          <div class="ct-resizer" id="ct-resizer" role="separator" aria-orientation="vertical"></div>
          <aside class="ct-inspector" id="ct-slot-inspector" ${inspStyle} aria-label="Unified Engineering Inspector">${renderInspectorInner(world, state, ui)}</aside>
        </div>
      </div>
    `;
  }

  // === WORKSPACES 2, 3, 4 (SHIFT OPS, DRAWING VAULT, GOVERNANCE) ===
  function renderShiftOps(world, state, ui) {
    const { p, PE } = world;
    const watchIds = [...getWatchSet()].filter(id => p.entities.has(id));
    const events = state.events || [];
    const openEvents = events.filter(ev => ev.current_status === 'open');
    const triageId = ui.triageId || ui.selectedId || watchIds[0] || world.zones[6]?.items[0]?.id;
    const flow = triageId ? PE.buildEquipmentFlow(p, triageId) : null;
    const prot = flow?.protectionSummary || {};
    const symptoms = ['Chute Choke', 'Belt Sway Trip', 'Scoop Coupling High Temp', 'DFDS Nozzle Clogged', 'Gearbox Vibration', 'VCB / MCC Trip'];

    return `
      <div class="ct-page">
        <div class="ct-page-head">
          <div>
            <h1>Shift Operations &amp; Fault Triage</h1>
            <p>Pinned watchlist tracking, 1-click shift logging, and visual trip-permissive cascade diagnosis.</p>
          </div>
          <button type="button" class="ct-btn" data-action="open-log-modal" data-id="${esc(triageId || '')}">${ico('log', 14)} Record Shift / Breakdown</button>
        </div>

        <div class="ct-grid-4">
          <div class="ct-stat-card"><span>Watchlist Units</span><strong>${watchIds.length}</strong></div>
          <div class="ct-stat-card"><span>Open Shift Issues</span><strong style="color:var(--coal)">${openEvents.length}</strong></div>
          <div class="ct-stat-card"><span>Logged History</span><strong>${events.length}</strong></div>
          <div class="ct-stat-card"><span>Active Conflicts</span><strong style="color:var(--elec)">${(state.model?.conflicts || []).length}</strong></div>
        </div>

        <div class="ct-card"><div class="ct-card-body" style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px">
          <strong style="font-size:12.5px">Quick Shift Symptom Capture:</strong>
          <div style="display:flex;flex-wrap:wrap;gap:6px">
            ${symptoms.map(s => `<button type="button" class="ct-pill-btn" data-action="open-log-modal" data-id="${esc(triageId || '')}" data-symptom="${esc(s)}">+ ${esc(s)}</button>`).join('')}
          </div>
        </div></div>

        <div class="ct-grid-2">
          <section class="ct-card">
            <div class="ct-card-head"><h2>Shift Watchlist (${watchIds.length})</h2></div>
            <div class="ct-card-body">
              ${watchIds.length ? `<div class="ct-doc-grid">${watchIds.map(id => {
                const e = p.entities.get(id);
                return `
                  <div class="ct-doc-card">
                    <strong>${esc(e.label)}</strong>
                    <small>${esc(PE.commonName(p, id) || 'Pinned equipment')}</small>
                    <div style="display:flex;gap:5px;margin-top:4px;flex-wrap:wrap">
                      <button type="button" class="ct-btn is-sm" data-action="open-3d-breakdown" data-id="${esc(id)}">3D Breakdown</button>
                      <button type="button" class="ct-btn is-sm is-secondary" data-action="locate-in-3d" data-id="${esc(id)}">Campus</button>
                      <button type="button" class="ct-btn is-sm is-secondary" data-action="blast-from" data-id="${esc(id)}">Blast</button>
                      <button type="button" class="ct-btn is-sm is-danger" data-action="toggle-watch" data-id="${esc(id)}">Unpin</button>
                    </div>
                  </div>
                `;
              }).join('')}</div>` : '<p class="muted" style="font-size:12.5px">No pinned units yet. Use Watch in Plant Studio to pin machines for shift handover.</p>'}
            </div>
          </section>

          <section class="ct-card">
            <div class="ct-card-head">
              <h2>Interactive Fault Triage: ${esc(p.entities.get(triageId)?.label || '—')}</h2>
              ${triageId ? `<button type="button" class="ct-btn is-sm" data-action="blast-from" data-id="${esc(triageId)}">Visualize Cascade in 3D</button>` : ''}
            </div>
            <div class="ct-card-body">
              <p style="font-size:12px;color:var(--muted);margin-top:0">Safety trips (${prot.trips?.length || 0}) &amp; Start permissives (${prot.permissives?.length || 0}) verified from control philosophy:</p>
              ${[...(prot.trips || []), ...(prot.permissives || [])].slice(0, 10).map(r => `
                <div style="padding:7px 9px;border-radius:7px;background:var(--surface-2);border:1px solid var(--line);margin-bottom:6px;font-size:12px">
                  <strong>${esc(r.title)}</strong>
                  <div style="color:var(--muted);font-size:11.5px;margin-top:2px">${esc(r.detail)}</div>
                </div>
              `).join('') || '<p style="font-size:12px;color:var(--muted)">No direct trip/permissive records on this selection.</p>'}
            </div>
          </section>
        </div>

        <section class="ct-card">
          <div class="ct-card-head"><h2>Operating History (${events.length})</h2></div>
          <div class="ct-card-body">
            ${events.length ? events.slice(0, 20).map(ev => `
              <div style="padding:10px 0;border-bottom:1px solid var(--line)">
                <div style="display:flex;justify-content:space-between;gap:8px">
                  <strong>${esc(p.entities.get(ev.canonical_equipment)?.label || ev.canonical_equipment)} · ${esc(ev.summary)}</strong>
                  <span class="mono" style="font-size:11px;color:var(--coal)">${esc(ev.current_status)} · ${fmt(ev.occurred_at)}</span>
                </div>
                <p style="margin:4px 0 0;font-size:12px;color:var(--muted)">${esc(ev.details)}</p>
              </div>
            `).join('') : '<p style="font-size:12.5px;color:var(--muted);margin:0">No shift observations or maintenance events recorded yet.</p>'}
          </div>
        </section>
      </div>
    `;
  }

  function docCategory(d) {
    const t = (String(d.authority || '') + ' ' + String(d.name || '')).toLowerCase();
    if (/layout|coal flow|plot/.test(t)) return 'layout';
    if (/sld|single line|switch|mcc|electrical/.test(t)) return 'sld';
    if (/dfds|spds|dust|water|piping|p&id|lube/.test(t)) return 'utility';
    if (/calc|dbr|design basis|sizing|tension|power/.test(t)) return 'calc';
    if (/stacker|reclaimer|unloader|ship|silo|crusher|screen/.test(t)) return 'machine';
    return 'conveyor';
  }

  function renderDrawingVault(world, state, ui) {
    const docs = state.documents || [];
    const facet = ui.docFacet || 'all';
    const q = (ui.docQuery || '').trim().toLowerCase();
    const filtered = docs.filter(d => (facet === 'all' || docCategory(d) === facet) && (!q || (d.name + ' ' + (d.authority || '')).toLowerCase().includes(q)));
    const preferredDoc = filtered.find(d => /coal flow diagram|layout of coal handling/i.test(d.name)) || filtered[0] || docs[0];
    const selDocId = ui.vaultDocId || preferredDoc?.id;
    const selDoc = docs.find(d => d.id === selDocId);
    const docRegions = selDoc ? (world.cadIndex.byDocumentId.get(selDoc.id) || []) : [];
    const pageGroups = new Map();
    for (const r of docRegions) {
      if (!pageGroups.has(r.evidenceId)) pageGroups.set(r.evidenceId, r);
    }
    const activeEvId = ui.vaultEvId || [...pageGroups.keys()][0] || null;
    const activeBox = ui.vaultActiveBox || (activeEvId ? (world.cadIndex.byEvidenceId.get(activeEvId) || [])[0] : null);

    return `
      <div class="ct-page">
        <div class="ct-page-head">
          <div>
            <h1>Drawing Vault &amp; Bi-Directional CAD Pin Browser</h1>
            <p>${docs.length} immutable originals · ${world.cadIndex.totalRegions.toLocaleString()} indexed drawing region citations across 262 PDFs.</p>
          </div>
          <div style="display:flex;gap:8px;align-items:center">
            <input type="search" id="ct-vault-search" class="ct-search-input" style="width:280px" placeholder="Filter 270 PDFs by title or drawing no…" value="${esc(ui.docQuery || '')}">
          </div>
        </div>

        <div class="ct-facets">
          ${[['all', 'All Originals'], ['layout', 'Layout & Flow'], ['sld', 'SLDs & Electrical'], ['utility', 'DFDS / SPDS / P&IDs'], ['machine', 'Machines & Houses'], ['conveyor', 'Conveyors & GAs'], ['calc', 'Calcs & DBRs']].map(([k, lbl]) => `
            <button type="button" class="ct-facet ${facet === k ? 'is-active' : ''}" data-action="vault-facet" data-facet="${k}">${esc(lbl)}</button>
          `).join('')}
        </div>

        <div class="ct-vault-split">
          <div>
            <div class="ct-doc-grid">
              ${filtered.slice(0, 48).map(d => {
                const cnt = (world.cadIndex.byDocumentId.get(d.id) || []).length;
                return `
                  <button type="button" class="ct-doc-card ${d.id === selDocId ? 'is-active' : ''}" data-action="vault-pick-doc" data-id="${esc(d.id)}">
                    <strong>${esc(d.name)}</strong>
                    <small>${esc(d.revision ? 'Rev ' + d.revision + ' · ' : '')}${esc(d.authority || 'Source')}</small>
                    <span class="mono" style="font-size:10.5px;color:var(--accent)">${d.evidence_count} blocks · ${cnt} CAD regions</span>
                  </button>
                `;
              }).join('')}
            </div>
          </div>

          <div class="ct-card">
            <div class="ct-card-head">
              <h3>${esc(selDoc?.name || 'Select a Drawing')}</h3>
              <span class="mono" style="font-size:11px;color:var(--muted)">${pageGroups.size} sheets with regions</span>
            </div>
            <div class="ct-card-body">
              ${pageGroups.size ? `
                <div style="display:flex;flex-wrap:wrap;gap:5px;margin-bottom:10px">
                  ${[...pageGroups.values()].slice(0, 24).map(pg => `
                    <button type="button" class="ct-pill-btn ${pg.evidenceId === activeEvId ? 'is-active' : ''}" data-action="vault-pick-ev" data-ev="${esc(pg.evidenceId)}">p.${pg.page}</button>
                  `).join('')}
                </div>
                ${root.ContinuumCadLoupe.renderLoupe(world, state, activeBox, { workspace: ui.workspace, stageHeight: 420 })}
              ` : '<p class="muted" style="font-size:12.5px">No bounding-box regions extracted on this text document; open original PDF or search evidence blocks.</p>'}
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function renderGovernance(world, state, ui) {
    const tab = ui.govTab || 'conflicts';
    const conflicts = state.model?.conflicts || [];
    const pending = (state.proposals || []).filter(p => p.status === 'pending');
    const q = (ui.govQuery || '').trim().toLowerCase();

    let content = '';
    if (tab === 'conflicts') {
      const filtered = conflicts.filter(c => {
        if (!q) return true;
        const lbl = world.p.entities.get(c.subject)?.label || '';
        return (lbl + ' ' + c.predicate).toLowerCase().includes(q);
      });
      content = `
        <div class="ct-card">
          <div class="ct-card-head">
            <h2>Cross-Source Design Conflicts (${filtered.length})</h2>
            <input type="search" id="ct-gov-search" class="ct-search-input" style="width:260px" placeholder="Filter by tag or predicate…" value="${esc(ui.govQuery || '')}">
          </div>
          ${filtered.slice(0, 40).map(c => {
            const subLbl = world.p.entities.get(c.subject)?.label || c.subject;
            const claims = (c.assertion_ids || []).map(aid => world.p.facts.find(f => f.id === aid)).filter(Boolean);
            return `
              <div class="ct-conflict-card">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
                  <div>
                    <strong style="font-size:14px">${esc(subLbl)}</strong>
                    <span class="mono" style="font-size:11.5px;color:var(--coal);margin-left:8px">${esc(String(c.predicate).replaceAll('_', ' '))}</span>
                  </div>
                  <div style="display:flex;gap:6px">
                    <button type="button" class="ct-btn is-sm" data-action="open-3d-breakdown" data-id="${esc(c.subject)}">3D Breakdown</button>
                    <button type="button" class="ct-btn is-sm is-secondary" data-action="locate-in-3d" data-id="${esc(c.subject)}">Campus ↗</button>
                  </div>
                </div>
                <div class="ct-conflict-cols">
                  ${claims.map(a => `
                    <div class="ct-claim-box">
                      <div class="mono" style="font-size:13px;font-weight:700;color:var(--ink)">${esc(a.canonical_object ? (world.p.entities.get(a.canonical_object)?.label || a.canonical_object) : JSON.stringify(a.value))} ${esc(a.unit || '')}</div>
                      <div style="font-size:11px;color:var(--muted);margin:4px 0">${esc(a.context?.condition || a.context?.basis || 'Source-backed claim')} · v${a.created_version}</div>
                      ${a.evidence?.[0] ? `<button type="button" class="ct-src-chip" data-action="open-fact-cad" data-id="${esc(a.id)}">Inspect CAD Crop ↗</button>` : ''}
                    </div>
                  `).join('')}
                </div>
              </div>
            `;
          }).join('') || '<div class="ct-card-body muted">No conflicts match your filter.</div>'}
        </div>
      `;
    } else if (tab === 'versions') {
      const vers = (state.versions || []).slice().reverse().slice(0, 35);
      content = `
        <div class="ct-card">
          <div class="ct-card-head">
            <h2>Cryptographic SHA-256 Commit Chain (v1 → v${world.version})</h2>
            <a class="ct-btn is-sm" href="/api/backup?workspace=${encodeURIComponent(ui.workspace)}" download>Download Full Backup</a>
          </div>
          ${vers.map(v => `
            <div style="padding:10px 16px;border-bottom:1px solid var(--line);display:flex;justify-content:space-between;gap:12px;align-items:center">
              <div style="min-width:0">
                <strong style="font-size:12.5px">v${v.version} · ${esc(v.summary)}</strong>
                <div class="mono" style="font-size:10.5px;color:var(--muted);overflow:hidden;text-overflow:ellipsis">${esc(v.hash)}</div>
              </div>
              <span class="mono" style="font-size:11px;color:var(--muted);white-space:nowrap">${fmt(v.created)}</span>
            </div>
          `).join('')}
        </div>
      `;
    } else {
      content = `
        <div class="ct-card">
          <div class="ct-card-head"><h2>Proposal Review Queue (${pending.length} pending)</h2></div>
          <div class="ct-card-body">
            ${pending.length ? pending.map(pr => `
              <div style="padding:10px;border:1px solid var(--line);border-radius:8px;margin-bottom:8px;display:flex;justify-content:space-between;align-items:center;gap:10px">
                <div><strong>${esc(pr.body?.summary || pr.id)}</strong><div class="mono" style="font-size:11px;color:var(--muted)">Base v${pr.base_version} · ${pr.operation_count ?? pr.body?.operations?.length ?? 0} ops</div></div>
                <a class="ct-btn is-sm" href="/#review">Review in Classic Queue ↗</a>
              </div>
            `).join('') : '<p style="font-size:13px;color:var(--muted);margin:0">Zero pending proposals. All model commits are accepted and verified.</p>'}
          </div>
        </div>
      `;
    }

    return `
      <div class="ct-page">
        <div class="ct-page-head">
          <div>
            <h1>Knowledge Governance &amp; Conflict Comparator</h1>
            <p>Source-reviewed curation over Schema v4 · ${conflicts.length} retained cross-source design conflicts · v${world.version} SHA-256 chain.</p>
          </div>
          <div class="ct-seg">
            <button type="button" class="ct-seg-btn ${tab === 'conflicts' ? 'is-active' : ''}" data-action="gov-tab" data-tab="conflicts">Conflicts (${conflicts.length})</button>
            <button type="button" class="ct-seg-btn ${tab === 'queue' ? 'is-active' : ''}" data-action="gov-tab" data-tab="queue">Review Queue (${pending.length})</button>
            <button type="button" class="ct-seg-btn ${tab === 'versions' ? 'is-active' : ''}" data-action="gov-tab" data-tab="versions">Versions (${world.version})</button>
          </div>
        </div>
        ${content}
      </div>
    `;
  }

  root.ContinuumWorkspaces = {
    renderStudio,
    renderStudioTopbar,
    renderStudioOutliner,
    renderStudioSubbar,
    renderStudioScrubber,
    renderViewportContent,
    renderCampusHudTop,
    renderCampusHudBottom,
    renderDetailHudTop,
    renderDetailPartsDrawer,
    renderDetailHudBottom,
    renderInspectorInner,
    renderShiftOps,
    renderDrawingVault,
    renderGovernance
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
