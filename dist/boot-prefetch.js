'use strict';
(function(){
  if (typeof window === 'undefined' || window.__chpPrefetch) return;
  const headers = { 'X-Workspace': 'plant' };
  const readJson = res => {
    if (!res.ok) return res.json().catch(() => ({})).then(e => Promise.reject(new Error(e.error || 'The local application could not complete this request.')));
    return res.json();
  };
  window.__chpPrefetch = {
    workspace: 'plant',
    bootstrap: fetch('/api/bootstrap', { headers }).then(readJson),
    state: fetch('/api/state?view=lite', { headers }).then(readJson),
  };
  window.__chpUnpackState = function unpackLiteState(raw) {
    if (!raw || typeof raw !== 'object') return raw;
    if (Array.isArray(raw.packed_evidence_index) && (!raw.evidence_index || !raw.evidence_index.length)) {
      const docs = raw.documents || [];
      const src = raw.packed_evidence_index;
      const out = new Array(src.length);
      for (let i = 0; i < src.length; i++) {
        const r = src[i];
        out[i] = {
          id: r[0],
          document_id: typeof r[1] === 'number' ? (docs[r[1]]?.id || '') : r[1],
          page: r[2],
          locator: r[3]
        };
      }
      raw.evidence_index = out;
      raw.packed_evidence_index = null;
    }
    const m = raw.model;
    if (m && m.packed && Array.isArray(m.packed_assertions)) {
      const ents = m.entities || [];
      const preds = m.pred_table || [];
      const units = m.unit_table || [];
      const ctxs = m.ctx_table || [];
      const evs = m.ev_table || [];
      const src = m.packed_assertions;
      const out = new Array(src.length);
      for (let i = 0; i < src.length; i++) {
        const r = src[i];
        const si = r[1], oi = r[4], ui = r[5], orig = r[7];
        const c_subj = typeof si === 'number' ? ents[si].id : si;
        const c_obj = oi === null ? null : (typeof oi === 'number' ? ents[oi].id : oi);
        const subj = r.length > 11 ? r[11] : c_subj;
        const obj_raw = r.length > 12 ? r[12] : c_obj;
        out[i] = {
          id: r[0],
          subject: subj,
          canonical_subject: c_subj,
          predicate: preds[r[2]],
          value: r[3],
          object_entity: obj_raw,
          canonical_object: c_obj,
          unit: ui === null ? null : units[ui],
          confidence: r[6],
          origin: orig === 0 ? 'explicit' : orig,
          evidence: evs[r[8]],
          created_version: r[9],
          context: ctxs[r[10]],
          retirement: null,
          suppressed: false
        };
      }
      m.assertions = out;
      m.packed_assertions = null;
      m.pred_table = null;
      m.unit_table = null;
      m.ctx_table = null;
      m.ev_table = null;
      m.packed = false;
    }
    return raw;
  };
})();
