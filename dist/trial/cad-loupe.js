/* Maitree CHP Continuum — Bi-Directional CAD Loupe (Drawing <-> 3D Twin) */
(function (root) {
  'use strict';

  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function renderLoupe(world, state, activeItem, opts = {}) {
    if (!activeItem) {
      return `
        <div class="ct-card">
          <div class="ct-card-body">
            <strong style="font-size:13px">No CAD Region Selected</strong>
            <p style="font-size:12px;color:var(--muted);margin:6px 0 0">Click any cited page chip beside a specification (or browse the Drawing Vault) to inspect the rendered BHEL/Tenova drawing with interactive region overlays.</p>
          </div>
        </div>
      `;
    }
    const ws = opts.workspace || 'plant';
    const evId = activeItem.evidenceId;
    const allBoxes = (world.cadIndex.byEvidenceId.get(evId) || []).slice(0, 80);
    const doc = (state.documents || []).find(d => d.id === activeItem.documentId);
    const reg = Array.isArray(activeItem.region) && activeItem.region.length === 4 ? activeItem.region : null;
    const isFull = reg && (reg[2] - reg[0]) * (reg[3] - reg[1]) >= 0.75;
    const focusReg = reg && !isFull ? reg : null;
    const stageH = opts.stageHeight || 330;

    return `
      <div class="ct-loupe-shell" data-ev-id="${esc(evId)}">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap">
          <div style="min-width:0">
            <strong style="font-size:12px;display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(doc?.name || activeItem.docName)}</strong>
            <span class="mono" style="font-size:10.5px;color:var(--muted)">${esc(activeItem.locator || 'Page ' + activeItem.page)} · ${allBoxes.length} cited region${allBoxes.length === 1 ? '' : 's'} on sheet</span>
          </div>
          <div style="display:flex;gap:5px">
            <button type="button" class="ct-pill-btn" data-action="loupe-fit">Fit Sheet</button>
            ${activeItem.documentId ? `<a class="ct-pill-btn" href="/api/original/${encodeURIComponent(activeItem.documentId)}?workspace=${encodeURIComponent(ws)}#page=${activeItem.page || 1}" target="_blank" rel="noopener">Original PDF ↗</a>` : ''}
          </div>
        </div>

        <div class="ct-loupe-stage" id="ct-loupe-stage" style="height:${stageH}px">
          <div class="ct-loupe-canvas" id="ct-loupe-canvas" style="width:100%">
            <img src="/api/render/${encodeURIComponent(evId)}?workspace=${encodeURIComponent(ws)}" alt="Rendered engineering sheet p.${activeItem.page || 1}">
            ${allBoxes.map((box, idx) => {
              const [x0, y0, x1, y1] = box.region;
              const isAct = box.assertion.id === activeItem.assertion?.id && JSON.stringify(box.region) === JSON.stringify(reg);
              return `<button type="button" class="ct-cad-box ${isAct ? 'is-active' : ''}" data-action="loupe-pick-box" data-ev="${esc(evId)}" data-idx="${idx}" style="left:${(x0 * 100).toFixed(2)}%;top:${(y0 * 100).toFixed(2)}%;width:${((x1 - x0) * 100).toFixed(2)}%;height:${((y1 - y0) * 100).toFixed(2)}%" title="${esc(box.entityLabel + ' · ' + box.predicate.replaceAll('_', ' ') + ': ' + box.valueText)}"></button>`;
            }).join('')}
          </div>
        </div>

        <div class="ct-card" style="margin-bottom:0">
          <div class="ct-card-body" style="padding:10px 12px;display:flex;flex-direction:column;gap:8px">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
              <strong style="font-size:12px">${esc(activeItem.entityLabel)} · ${esc(String(activeItem.predicate || '').replaceAll('_', ' '))}</strong>
              ${activeItem.entityId ? `<button type="button" class="ct-src-chip" data-action="locate-in-3d" data-id="${esc(activeItem.entityId)}">Locate in 3D ↗</button>` : ''}
            </div>
            <div class="mono" style="font-size:12px;color:var(--coal)">${esc(activeItem.valueText || '')}</div>
            ${activeItem.support?.quote ? `<blockquote class="ct-quote">${esc(activeItem.support.quote)}</blockquote>` : ''}
            ${focusReg ? `
              <div class="ct-cad-crop">
                <img src="/api/evidence-detail/${encodeURIComponent(evId)}?workspace=${encodeURIComponent(ws)}&region=${focusReg.join(',')}" alt="High-contrast drawing crop">
              </div>
            ` : ''}
          </div>
        </div>
      </div>
    `;
  }

  function bindLoupeInteractions(stageEl, loupeState, activeReg = null) {
    const canvas = stageEl?.querySelector('#ct-loupe-canvas');
    if (!stageEl || !canvas) return;

    const apply = () => {
      canvas.style.transform = `translate(${loupeState.x}px, ${loupeState.y}px) scale(${loupeState.scale})`;
    };
    const fit = (focusReg = null) => {
      const r = stageEl.getBoundingClientRect();
      if (!r.width || !r.height) return;
      if (focusReg) {
        const cx = (focusReg[0] + focusReg[2]) / 2;
        const cy = (focusReg[1] + focusReg[3]) / 2;
        const rw = Math.max(0.12, focusReg[2] - focusReg[0]);
        loupeState.scale = Math.max(1.2, Math.min(4.0, 0.55 / rw));
        const imgW = canvas.offsetWidth || r.width;
        const imgH = canvas.offsetHeight || r.height * 0.7;
        loupeState.x = r.width / 2 - cx * imgW * loupeState.scale;
        loupeState.y = r.height / 2 - cy * imgH * loupeState.scale;
      } else {
        loupeState.scale = 1;
        loupeState.x = 0;
        loupeState.y = 0;
      }
      apply();
    };

    const img = canvas.querySelector('img');
    const doFit = () => fit(activeReg && (activeReg[2] - activeReg[0]) * (activeReg[3] - activeReg[1]) < 0.75 ? activeReg : null);
    if (img && !img.complete) img.addEventListener('load', doFit, { once: true });
    else requestAnimationFrame(doFit);

    let drag = null;
    stageEl.addEventListener('pointerdown', e => {
      if (e.target.closest('button')) return;
      drag = { x: e.clientX, y: e.clientY, lx: loupeState.x, ly: loupeState.y };
      stageEl.setPointerCapture(e.pointerId);
    });
    stageEl.addEventListener('pointermove', e => {
      if (!drag) return;
      loupeState.x = drag.lx + (e.clientX - drag.x);
      loupeState.y = drag.ly + (e.clientY - drag.y);
      apply();
    });
    stageEl.addEventListener('pointerup', () => { drag = null; });
    stageEl.addEventListener('wheel', e => {
      e.preventDefault();
      const r = stageEl.getBoundingClientRect();
      const px = e.clientX - r.left, py = e.clientY - r.top;
      const next = Math.max(0.6, Math.min(6.0, loupeState.scale * Math.exp(-e.deltaY * 0.0014)));
      loupeState.x = px - ((px - loupeState.x) / loupeState.scale) * next;
      loupeState.y = py - ((py - loupeState.y) / loupeState.scale) * next;
      loupeState.scale = next;
      apply();
    }, { passive: false });

    stageEl._fitLoupe = () => fit(null);
  }

  root.ContinuumCadLoupe = { renderLoupe, bindLoupeInteractions };
})(typeof globalThis !== 'undefined' ? globalThis : this);
