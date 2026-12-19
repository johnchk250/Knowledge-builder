/* Maitree CHP Continuum — Z3 Native Engineering Circuits (SLDs, Torque & Fluid Loops, Leaf Spotlight) */
(function (root) {
  'use strict';

  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const CIRCUIT_KINDS = new Set([
    'switchboard', 'panel', 'coupling', 'drive', 'motor', 'gearbox', 'brake',
    'pump', 'spray-system', 'water', 'de-house', 'de-stream', 'lubrication',
    'hydraulic', 'tank', 'compressor', 'dryer', 'receiver'
  ]);

  function isCircuitKind(kind) {
    return CIRCUIT_KINDS.has(kind);
  }

  function pinnedSensors(p, targetId) {
    const inc = p.incoming.get(targetId) || [];
    const sensors = [];
    for (const a of inc) {
      if (a.predicate === 'monitors_equipment' || a.predicate === 'protects_equipment') {
        const e = p.entities.get(a.canonical_subject);
        if (e) sensors.push({ id: e.id, label: e.label, pred: a.predicate });
      }
    }
    return sensors;
  }

  function shortName(lbl, parentLbl) {
    if (parentLbl && lbl.toLowerCase().startsWith(parentLbl.toLowerCase() + ' ')) {
      return lbl.slice(parentLbl.length + 1).trim();
    }
    return lbl;
  }

  function renderCircuitView(world, entityId, ui) {
    const { p, PSM } = world;
    const e = p.entities.get(entityId);
    if (!e) return '<div class="ct-circuit-wrap"><p>Select an assembly to open its Z3 Engineering Circuit.</p></div>';
    const k = PSM.kind(p, entityId);

    // If leaf part has no children and isn't a standalone circuit, spotlight it inside its parent
    const directChildren = (p.children.get(entityId) || []).map(a => a.canonical_subject).filter(cid => !p.refs.has(cid));
    let hostId = entityId;
    let spotlightId = null;
    if (!directChildren.length && !isCircuitKind(k)) {
      const parentId = PSM.closestParents(p, entityId).find(pid => (p.children.get(pid) || []).length > 0);
      if (parentId) {
        hostId = parentId;
        spotlightId = entityId;
      }
    }

    const host = p.entities.get(hostId) || e;
    const hostKind = PSM.kind(p, hostId);
    const children = [...new Set((p.children.get(hostId) || []).map(a => a.canonical_subject).filter(cid => !p.refs.has(cid)))];

    // 1. Switchboard / MCC Single-Line Busbar & Cubicle Matrix
    if (hostKind === 'switchboard' || hostKind === 'panel') {
      const isHT = /00BB|3\.3|HT/i.test(host.label);
      const feeders = children.length ? children : (p.outgoing.get(hostId) || [])
        .filter(a => a.canonical_object && a.context?.network === 'electrical')
        .map(a => a.canonical_object);
      const uniqueFeeders = [...new Set(feeders)];

      return `
        <div class="ct-circuit-wrap">
          <div class="ct-circuit-head">
            <div>
              <span class="ct-insp-eyebrow">Z3 SINGLE-LINE SWITCHBOARD &amp; FEEDER MATRIX</span>
              <h2>${esc(host.label)}</h2>
              <p>${isHT ? '3.3 kV HT VCB Lineup · Bus-A / Tie / Bus-B Topology' : '415 V LT Form-4b MCC Lineup · Incomers &amp; Feeder Compartments'}</p>
            </div>
            <div class="ct-subbar-grp">
              <button type="button" class="ct-btn is-sm" data-action="open-3d-breakdown" data-id="${esc(hostId)}">3D Breakdown</button>
              <button type="button" class="ct-btn is-sm is-secondary" data-action="blast-from" data-id="${esc(hostId)}">Blast Radius on 3D Campus</button>
            </div>
          </div>
          <div class="ct-bus-bar"></div>
          <div class="ct-cubicle-grid">
            ${uniqueFeeders.map(fid => {
              const fe = p.entities.get(fid);
              if (!fe) return '';
              const own = p.outgoing.get(fid) || [];
              const comp = own.find(a => a.predicate === 'compartment_number')?.value;
              const pwr = own.find(a => /power/i.test(a.predicate));
              const isSel = ui.selectedId === fid;
              return `
                <button type="button" class="ct-cubicle ${isSel ? 'is-selected' : ''}" data-action="pick-entity" data-id="${esc(fid)}">
                  <div class="ct-node-top">
                    <strong style="font-size:12px">${esc(shortName(fe.label, host.label))}</strong>
                    ${comp ? `<span class="ct-src-chip">${esc(comp)}</span>` : ''}
                  </div>
                  <span class="mono" style="font-size:10.5px;color:var(--muted)">${pwr ? esc(`${pwr.value} ${pwr.unit || ''}`) : esc(PSM.kind(p, fid))}</span>
                </button>
              `;
            }).join('') || '<p class="muted">No feeder compartments recorded directly on this node.</p>'}
          </div>
        </div>
      `;
    }

    // 2. Flow-Ordered Powertrain / Fluid / Dust Circuit (Stage 1 -> Stage 4)
    const stages = [
      { title: '1 · Supply / Source / Sump', items: [] },
      { title: '2 · Drive / Pump / Strainer', items: [] },
      { title: '3 · Coupling / Gearbox / Manifold', items: [] },
      { title: '4 · Load / Actuator / Spray Headers', items: [] }
    ];
    const instruments = [];
    for (const cid of children) {
      const ce = p.entities.get(cid);
      if (!ce) continue;
      const ck = PSM.kind(p, cid);
      const lbl = ce.label.toLowerCase();
      if (['sensor', 'level-sensor'].includes(ck) || /switch|gauge|transmitter|plug|dipstick|sight glass/i.test(lbl)) {
        instruments.push(ce);
        continue;
      }
      if (/sump|tank|receiver|compressor|incomer|suction|strainer|filter/i.test(lbl) || ['tank', 'receiver', 'compressor', 'filter'].includes(ck)) stages[0].items.push(ce);
      else if (/motor|pump|fan|drive|valve/i.test(lbl) || ['motor', 'pump', 'fan', 'valve'].includes(ck)) stages[1].items.push(ce);
      else if (/coupling|gearbox|cooler|radiator|dryer|regulator|manifold|distributor/i.test(lbl) || ['coupling', 'gearbox', 'cooler', 'dryer', 'distributor-block'].includes(ck)) stages[2].items.push(ce);
      else stages[3].items.push(ce);
    }

    const nonEmptyStages = stages.filter(st => st.items.length > 0);
    if (!nonEmptyStages.length && children.length) {
      stages[1].items = children.map(cid => p.entities.get(cid)).filter(Boolean);
    }

    return `
      <div class="ct-circuit-wrap">
        <div class="ct-circuit-head">
          <div>
            <span class="ct-insp-eyebrow">Z3 FLOW-ORDERED ENGINEERING CIRCUIT${spotlightId ? ' · IN-PLACE LEAF SPOTLIGHT' : ''}</span>
            <h2>${esc(host.label)}</h2>
            <p>${esc(PSM.kind(p, hostId))} · ${children.length} internal components · ${instruments.length} pinned monitoring devices</p>
          </div>
          <div class="ct-subbar-grp">
            <button type="button" class="ct-btn is-sm" data-action="open-3d-breakdown" data-id="${esc(hostId)}">3D Breakdown</button>
            <button type="button" class="ct-btn is-sm is-secondary" data-action="blast-from" data-id="${esc(hostId)}">Trace Dependencies</button>
          </div>
        </div>
        <div class="ct-circuit-lane">
          ${stages.filter(st => st.items.length).map(st => `
            <div class="ct-circuit-stage">
              <h4>${esc(st.title)} (${st.items.length})</h4>
              ${st.items.map(ce => {
                const sensors = pinnedSensors(p, ce.id);
                const isSel = ui.selectedId === ce.id || spotlightId === ce.id;
                return `
                  <button type="button" class="ct-circuit-node ${isSel ? 'is-selected' : ''}" data-action="pick-entity" data-id="${esc(ce.id)}">
                    <strong>${esc(shortName(ce.label, host.label))}</strong>
                    <div class="mono" style="font-size:10px;color:var(--muted);margin-top:2px">${esc(PSM.kind(p, ce.id))}</div>
                    ${sensors.length ? `<div class="ct-sensor-pills">${sensors.slice(0, 6).map(sn => `<span class="ct-sensor-pill">${esc(shortName(sn.label, host.label))}</span>`).join('')}</div>` : ''}
                  </button>
                `;
              }).join('')}
            </div>
          `).join('')}
        </div>
        ${instruments.length ? `
          <div class="ct-card">
            <div class="ct-card-head"><h3>Instrumentation &amp; Protection Devices (${instruments.length})</h3></div>
            <div class="ct-card-body" style="display:flex;flex-wrap:wrap;gap:6px">
              ${instruments.map(inst => `
                <button type="button" class="ct-pill-btn ${ui.selectedId === inst.id ? 'is-active' : ''}" data-action="pick-entity" data-id="${esc(inst.id)}">${esc(shortName(inst.label, host.label))}</button>
              `).join('')}
            </div>
          </div>
        ` : ''}
      </div>
    `;
  }

  root.ContinuumCircuits = { isCircuitKind, renderCircuitView };
})(typeof globalThis !== 'undefined' ? globalThis : this);
