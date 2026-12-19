/* Maitree CHP Continuum — 2D Twin-Stream Transit Map & Longitudinal Elevation Cascade */
(function (root) {
  'use strict';

  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const NET_COLOR = {
    material: '#94a3b8',
    mechanical: '#a855f7',
    electrical: '#3b82f6',
    utility: '#06b6d4',
    control: '#10b981'
  };

  function renderTransitMap(world, ui) {
    const { placements, campusEdges, p } = world;
    const W = 3900, H = 1010;
    const dual = ui.dual;
    const blast = ui.blast;
    const hasFilter = Boolean((ui.simActive && dual) || blast);
    const nets = ui.activeNets || new Set(['material']);

    // Build SVG metro curves
    const edgePaths = [];
    for (const ce of campusEdges) {
      const ek = `${ce.from}>${ce.to}|${ce.network}`;
      const inA = ui.simActive && dual?.streamA.edges.has(ek);
      const inB = ui.simActive && dual?.streamB.edges.has(ek);
      const inBlast = blast?.hostEdges.has(ek);
      if (!nets.has(ce.network) && !inA && !inB && !inBlast) continue;
      const u = placements.get(ce.from), v = placements.get(ce.to);
      if (!u || !v) continue;
      const x1 = u.transit2d.x + u.transit2d.w, y1 = u.transit2d.y + u.transit2d.h / 2;
      const x2 = v.transit2d.x, y2 = v.transit2d.y + v.transit2d.h / 2;
      const dx = Math.max(24, Math.abs(x2 - x1) * 0.45);
      const d = x2 >= x1 - 20
        ? `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`
        : `M${x1},${y1} C${x1 + 36},${y1 - 45} ${x2 - 36},${y2 - 45} ${x2},${y2}`;
      const cls = inA ? 'is-stream-a' : inB ? 'is-stream-b' : inBlast ? 'is-blast' : hasFilter ? 'is-dim' : '';
      const stroke = NET_COLOR[ce.network] || '#94a3b8';
      edgePaths.push(`<path class="ct-map-edge ${cls}" d="${d}" stroke="${stroke}" marker-end="url(#ct-arrow)"/>`);
    }

    // Stage corridor headers
    const stageCols = [
      ['01', 'Jetty & Unloading', 40, 480],
      ['02', 'Primary Screening', 550, 510],
      ['03', 'Stacking Spine', 1090, 175],
      ['04', '4-Yard Matrix', 1290, 535],
      ['05', 'Reclaim Collector', 1850, 565],
      ['06', 'Blending Silos', 2440, 225],
      ['07', 'Crusher House', 2685, 385],
      ['08', 'High-Lift & TP-13', 3085, 465],
      ['09', 'Boiler Bunkers', 3570, 280]
    ];
    const headersHtml = stageCols.map(([num, title, x, w]) =>
      `<div style="position:absolute;left:${x}px;top:14px;width:${w}px;padding:5px 10px;border-radius:7px;background:var(--surface-2);border:1px solid var(--line);font-size:11px;font-weight:700;display:flex;justify-content:space-between;align-items:center"><span><b class="mono" style="color:var(--accent);margin-right:6px">${num}</b>${esc(title)}</span></div>`
    ).join('');

    // Separate enclosures vs regular node cards
    const enclosures = [];
    const cards = [];
    for (const item of placements.values()) {
      if (item.label === 'Coal Stockpile Yard') continue;
      if (item.netAnchor && !nets.has(item.netAnchor) && !(blast && (blast.originId === item.id || blast.visitedHosts.has(item.id)))) continue;
      const isSel = ui.selectedId === item.id;
      const inA = ui.simActive && dual?.streamA.nodes.has(item.id);
      const inB = ui.simActive && dual?.streamB.nodes.has(item.id);
      const isCont = ui.simActive && dual?.contentions.has(item.id);
      const inBlast = blast && (blast.originId === item.id || blast.visitedHosts.has(item.id));
      const dim = hasFilter && !inA && !inB && !inBlast && !isSel && !item.isEnclosure;

      const cls = [
        isSel ? 'is-selected' : '',
        isCont ? 'is-contention' : inA ? 'is-stream-a' : inB ? 'is-stream-b' : '',
        inBlast ? 'is-blast' : '',
        dim ? 'is-dim' : ''
      ].filter(Boolean).join(' ');

      if (item.isEnclosure) {
        const kpiStr = item.kpi.tph ? `${item.kpi.tph} t/h` : `${(p.children.get(item.id) || []).length} sub`;
        enclosures.push(
          `<div class="ct-glass-enclosure ${cls}" data-action="pick-entity" data-id="${esc(item.id)}" style="left:${item.transit2d.x}px;top:${item.transit2d.y}px;width:${item.transit2d.w}px;height:${item.transit2d.h}px">
            <div class="ct-glass-title" data-action="dive-entity" data-id="${esc(item.id)}"><span>${esc(item.label)}</span><small>${esc(kpiStr)}</small></div>
          </div>`
        );
      } else {
        const kpiParts = [];
        if (item.kpi.tph) kpiParts.push(`${item.kpi.tph} t/h`);
        if (item.kpi.kw) kpiParts.push(`${item.kpi.kw} kW`);
        if (item.kpi.len) kpiParts.push(`${item.kpi.len} m`);
        const kpiLine = kpiParts.slice(0, 2).join(' · ') || item.kind;
        cards.push(
          `<button type="button" class="ct-node-card ${cls}" data-action="pick-entity" data-dive-id="${esc(item.id)}" data-id="${esc(item.id)}" style="left:${item.transit2d.x}px;top:${item.transit2d.y}px;width:${item.transit2d.w}px;height:${item.transit2d.h}px" title="${esc(item.label)}${item.commonName ? ' — ' + item.commonName : ''}">
            <div class="ct-node-top"><span class="ct-node-tag">${esc(item.label)}</span>${item.conflictCount ? `<span class="ct-dot is-warn" title="${item.conflictCount} conflicts"></span>` : ''}</div>
            <span class="ct-node-kpi">${esc(kpiLine)}</span>
          </button>`
        );
      }
    }

    return `
      <div class="ct-map-stage" id="ct-map-stage" data-map-w="${W}" data-map-h="${H}" data-fit-mode="corridor">
        <div class="ct-hud-top">
          <div class="ct-hud-card">
            <span class="mono" style="font-size:11px;font-weight:700">DRAWING 175001 · TWIN-STREAM METRO TOPOLOGY</span>
            <span style="font-size:11px;color:var(--muted)">Glass enclosures contain internal gates &amp; machines · Drag to pan · Wheel to zoom</span>
          </div>
          <div class="ct-hud-card">
            <button type="button" class="ct-pill-btn" data-action="map-fit">Fit Corridor</button>
          </div>
        </div>
        <div class="ct-map-world" id="ct-map-world" style="width:${W}px;height:${H}px">
          <svg class="ct-map-svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
            <defs>
              <marker id="ct-arrow" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto">
                <path d="M0,0 L7,3.5 L0,7 Z" fill="#94a3b8"/>
              </marker>
            </defs>
            ${edgePaths.join('')}
          </svg>
          ${headersHtml}
          ${enclosures.join('')}
          ${cards.join('')}
        </div>
      </div>
    `;
  }

  function renderElevationCascade(world, ui) {
    const { placements } = world;
    const W = 1780, H = 540;
    const padL = 64, padT = 68, plotH = 396;
    const maxEl = 72;
    const yAt = el => padT + plotH - (Math.max(0, Math.min(maxEl, el)) / maxEl) * plotH;
    const xAt = ch => padL + (ch / 2250) * (W - 140);

    const gridLines = [0, 15, 30, 45, 60].map(el => {
      const y = yAt(el);
      return `<line x1="${padL}" y1="${y}" x2="${W - 40}" y2="${y}" stroke="var(--line)" stroke-dasharray="4 4"/>
              <text x="${padL - 8}" y="${y + 4}" text-anchor="end" fill="var(--muted)" font-size="11" font-family="var(--mono)">+${el}m</text>`;
    }).join('');

    const dual = ui.dual;
    const blast = ui.blast;
    const profileEls = [];
    const cards = [];
    const placedRects = [];
    const cardW = 106, cardH = 38;

    const pickNonOverlappingTop = (left, idealTop) => {
      const offsets = [0, -44, 44, -88, 88, -132, 132];
      for (const off of offsets) {
        const cand = Math.max(18, Math.min(H - 46, Math.round(idealTop + off)));
        const hits = placedRects.some(r => Math.abs(r.left - left) < (cardW + 6) && Math.abs(r.top - cand) < (cardH + 4));
        if (!hits) {
          placedRects.push({ left, top: cand });
          return cand;
        }
      }
      const fallback = Math.max(18, Math.min(H - 46, Math.round(idealTop)));
      placedRects.push({ left, top: fallback });
      return fallback;
    };

    const items = [...placements.values()]
      .filter(item => !item.containerLabel && !item.netAnchor && item.label !== 'Coal Stockpile Yard')
      .sort((a, b) => (a.elevation2d?.chainageM || 0) - (b.elevation2d?.chainageM || 0));

    for (const item of items) {
      const el = item.elevation2d;
      if (!el) continue;
      const x1 = xAt(el.chainageM);
      const y1 = yAt(el.elevStart);
      const x2 = xAt(el.chainageM + (item.kpi.len ? Math.min(240, item.kpi.len * 0.4) : 65));
      const y2 = yAt(el.elevEnd);

      const isSel = ui.selectedId === item.id;
      const inA = ui.simActive && dual?.streamA.nodes.has(item.id);
      const inB = ui.simActive && dual?.streamB.nodes.has(item.id);
      const inBlast = blast && (blast.originId === item.id || blast.visitedHosts.has(item.id));
      const col = isSel ? '#f59e0b' : inBlast ? '#3b82f6' : inA ? '#f59e0b' : inB ? '#14b8a6' : '#64748b';

      if (item.world3d.mode === 'conveyor') {
        profileEls.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${col}" stroke-width="${isSel || inA || inB ? 4.5 : 2.5}" stroke-linecap="round"/>`);
        profileEls.push(`<circle cx="${x1}" cy="${y1}" r="3.5" fill="${col}"/><circle cx="${x2}" cy="${y2}" r="3.5" fill="${col}"/>`);
      } else if (item.isEnclosure) {
        const bh = Math.max(24, yAt(0) - y2);
        profileEls.push(`<rect x="${x1 - 24}" y="${y2}" width="48" height="${bh}" rx="5" fill="${col}" fill-opacity="0.18" stroke="${col}" stroke-width="1.8"/>`);
      }

      const isAux = /^(QB-|CV-|EAT-|UAX-|UEB-|SNC-|EAU-|UEF-\d+ Coal|UEE-1 Oversize|LS-EAC)/i.test(item.label);
      const isTwin = /(B|-[234])$/i.test(item.label) && item.label !== 'Unit-2 Coal Bunker Bay';
      if (!isSel && !inB && !inBlast && (isAux || isTwin)) continue;

      const cx = (x1 + (item.world3d.mode === 'conveyor' ? x2 : x1)) / 2;
      const left = Math.max(8, Math.min(W - cardW - 8, Math.round(cx - cardW / 2)));
      const idealTop = Math.min(y1, y2) - 42;
      const top = pickNonOverlappingTop(left, idealTop);
      cards.push(
        `<button type="button" class="ct-node-card ${isSel ? 'is-selected' : ''} ${inA ? 'is-stream-a' : ''} ${inB ? 'is-stream-b' : ''}" data-action="pick-entity" data-id="${esc(item.id)}" style="left:${left}px;top:${top}px;width:${cardW}px;height:${cardH}px">
          <div class="ct-node-top"><span class="ct-node-tag">${esc(item.label)}</span></div>
          <span class="ct-node-kpi">EL +${el.elevEnd}m${item.kpi.len ? ' · ' + item.kpi.len + 'm' : ''}</span>
        </button>`
      );
    }

    return `
      <div class="ct-map-stage" id="ct-map-stage" data-map-w="${W}" data-map-h="${H}" data-fit-mode="contain">
        <div class="ct-hud-top">
          <div class="ct-hud-card">
            <span class="mono" style="font-size:11px;font-weight:700">LONGITUDINAL ELEVATION CASCADE (EL +0.0 m → +68.3 m)</span>
            <span style="font-size:11px;color:var(--muted)">Chainage vs Vertical Lift across Jetty, Screening, Stockyards, Silos, Crusher &amp; Bunkers</span>
          </div>
          <div class="ct-hud-card">
            <button type="button" class="ct-pill-btn" data-action="map-fit">Fit Profile</button>
          </div>
        </div>
        <div class="ct-map-world" id="ct-map-world" style="width:${W}px;height:${H}px">
          <svg class="ct-map-svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
            ${gridLines}
            ${profileEls.join('')}
          </svg>
          ${cards.join('')}
        </div>
      </div>
    `;
  }

  function bindMapInteractions(stageEl, mapState, onDive) {
    const worldEl = stageEl?.querySelector('#ct-map-world');
    if (!stageEl || !worldEl) return;
    const W = Number(stageEl.dataset.mapW) || 2400;
    const H = Number(stageEl.dataset.mapH) || 820;

    const apply = () => {
      worldEl.style.transform = `translate(${mapState.x}px, ${mapState.y}px) scale(${mapState.scale})`;
    };
    const fit = () => {
      const r = stageEl.getBoundingClientRect();
      if (stageEl.dataset.fitMode === 'contain') {
        const sc = Math.max(0.34, Math.min(1.0, Math.min((r.width - 36) / W, (r.height - 92) / H)));
        mapState.scale = sc;
        mapState.x = Math.max(14, Math.round((r.width - W * sc) / 2));
        mapState.y = Math.max(66, Math.round(66 + (r.height - 80 - H * sc) / 2));
      } else {
        const sc = Math.max(0.42, Math.min(0.92, (r.height - 86) / H));
        mapState.scale = sc;
        mapState.x = 20;
        mapState.y = 66;
      }
      apply();
    };
    if (!mapState.initialized) {
      mapState.initialized = true;
      requestAnimationFrame(fit);
    } else {
      apply();
    }

    let drag = null;
    stageEl.addEventListener('pointerdown', e => {
      if (e.target.closest('button')) return;
      drag = { x: e.clientX, y: e.clientY, mx: mapState.x, my: mapState.y };
      stageEl.setPointerCapture(e.pointerId);
    });
    stageEl.addEventListener('pointermove', e => {
      if (!drag) return;
      mapState.x = drag.mx + (e.clientX - drag.x);
      mapState.y = drag.my + (e.clientY - drag.y);
      apply();
    });
    stageEl.addEventListener('pointerup', () => { drag = null; });
    stageEl.addEventListener('wheel', e => {
      e.preventDefault();
      const r = stageEl.getBoundingClientRect();
      const px = e.clientX - r.left, py = e.clientY - r.top;
      const factor = Math.exp(-e.deltaY * 0.0012);
      const next = Math.max(0.22, Math.min(2.4, mapState.scale * factor));
      mapState.x = px - ((px - mapState.x) / mapState.scale) * next;
      mapState.y = py - ((py - mapState.y) / mapState.scale) * next;
      mapState.scale = next;
      apply();
    }, { passive: false });

    stageEl.addEventListener('dblclick', e => {
      const btn = e.target.closest('[data-dive-id]');
      if (btn && onDive) onDive(btn.dataset.diveId);
    });

    stageEl._fitMap = fit;
  }

  root.ContinuumMaps = { renderTransitMap, renderElevationCascade, bindMapInteractions };
})(typeof globalThis !== 'undefined' ? globalThis : this);
