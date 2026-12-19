'use strict';

const $ = (s, r=document) => r.querySelector(s);

const esc = v => String(v ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

const fmt = d => new Date(d).toLocaleString(undefined,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});

const ChpWatchlist = (() => {
  const KEY = 'chp_shift_watchlist_v1';
  let items = [];
  try { items = JSON.parse(localStorage.getItem(KEY) || '[]'); if (!Array.isArray(items)) items = []; } catch { items = []; }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(items)); } catch {} updateWatchBadge(); };
  const updateWatchBadge = () => {
    const el = document.getElementById('watch-count');
    if (el) el.textContent = items.length ? String(items.length) : '';
  };
  return {
    list: () => items.slice(),
    has: id => items.includes(id),
    toggle: id => {
      if (!id) return false;
      const idx = items.indexOf(id);
      if (idx >= 0) { items.splice(idx, 1); save(); return false; }
      items.unshift(id);
      if (items.length > 24) items.length = 24;
      save();
      return true;
    },
    syncBadge: updateWatchBadge
  };
})();
window.ChpWatchlist = ChpWatchlist;

function applyTheme(theme) {
  const t = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', t);
  try { localStorage.setItem('chp_theme_v1', t); } catch {}
  const moon = $('#theme-icon-moon'), sun = $('#theme-icon-sun');
  if (moon && sun) {
    moon.classList.toggle('hidden', t === 'dark');
    sun.classList.toggle('hidden', t !== 'dark');
  }
}
try { applyTheme(localStorage.getItem('chp_theme_v1') || 'light'); } catch {}

function docCategory(d) {
  const a = String(d?.authority || '').toLowerCase();
  const n = String(d?.name || '').toLowerCase();
  if (/sld|single line|switchgear|switchboard|electrical|mcc/.test(a + ' ' + n)) return 'sld';
  if (/calc|design basis|dbr|sizing|stability|wind load|tension|power calc/.test(a + ' ' + n)) return 'calc';
  if (/control|manual|guide|philosophy|spec|datasheet|schedule|instruction/.test(a + ' ' + n)) return 'control';
  if (/drawing|ga|layout|p&id|diagram/.test(a + ' ' + n)) return 'drawing';
  return 'other';
}

function docSubnav(active) {
  return `<nav class="subnav-strip" aria-label="Document Vault views">
    <a href="#documents" class="${active === 'documents' ? 'active' : ''}">▤ Originals Vault <b>${state.documents.length}</b></a>
    <a href="#sources" class="${active === 'sources' ? 'active' : ''}">⌕ Full-Text Evidence Search</a>
  </nav>`;
}

function curationSubnav(active) {
  const pend = pending().length;
  const conflicts = state?.model?.conflicts?.length || 0;
  return `<nav class="subnav-strip" aria-label="Knowledge Curation tools">
    <a href="#review" class="${active === 'review' ? 'active' : ''}">✓ Review Queue ${pend ? `<b>${pend}</b>` : ''}</a>
    <a href="#corrections" class="${active === 'corrections' ? 'active' : ''}">✎ Stage Corrections</a>
    <a href="#knowledge" class="${active === 'knowledge' ? 'active' : ''}">◇ Model &amp; Conflicts ${conflicts ? `<b>${conflicts}</b>` : ''}</a>
    <a href="#ontology" class="${active === 'ontology' ? 'active' : ''}">⊞ Ontology <b>${state?.model?.ontology?.length || 0}</b></a>
    <a href="#migration" class="${active === 'migration' ? 'active' : ''}">◎ Data Health Audit</a>
    <a href="#history" class="${active === 'history' ? 'active' : ''}">↶ Version History <b>${state?.version_count ?? state?.versions?.length ?? 0}</b></a>
    <a href="#understanding" class="${active === 'understanding' ? 'active' : ''}">✦ AI Brief &amp; Notes</a>
  </nav>`;
}


let token='', workspace='plant', state=null, settings=null, selectedProposal='', selectedEntity='', search='', conceptSearch='', historical=null, busy=false, lastSignature='';

let showDocumentRecords=false, docSearch='', docFacet='all', docLimit=50, reviewSearch='', reviewTab='all', reviewLimit=30, historyLimit=40, entityLimit=60;

let providerDraft='',modelDraft='',effortDraft='',modelCatalog={},modelsLoading={};

let route=()=>location.hash.slice(1).split('?')[0]||'overview';

let toastTimer, serverMarker='', clientId='chp-'+(crypto.randomUUID?crypto.randomUUID():Date.now().toString(36)+Math.random().toString(36).slice(2));

const _modelIdxCache = new WeakMap();
const _stateIdxCache = new WeakMap();
let curationState = { key: '', tabs: {}, inflight: {} };
let entityAuditKey = '', entityAuditCache = new Map(), entityAuditInflight = new Map();

function unpackState(raw) {
  if (typeof window !== 'undefined' && typeof window.__chpUnpackState === 'function') {
    return window.__chpUnpackState(raw);
  }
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

function resetLazyCaches(next) {
  const key = workspace + ':' + (next?.model?.version ?? -1) + ':' + (next?.documents?.length ?? 0) + ':' + (next?.proposals?.length ?? 0);
  if (curationState.key !== key) curationState = { key, tabs: {}, inflight: {} };
  const aKey = workspace + ':' + (next?.model?.version ?? -1);
  if (entityAuditKey !== aKey) { entityAuditKey = aKey; entityAuditCache.clear(); entityAuditInflight.clear(); }
}

function isCurationLoaded(tab) {
  return !state?.lite || Boolean(curationState.tabs[tab]);
}

async function ensureCurationTab(tab) {
  if (!state || !state.lite || curationState.tabs[tab]) return;
  if (curationState.inflight[tab]) return curationState.inflight[tab];
  const ws = workspace, snapKey = curationState.key;
  const p = api('/api/curation?tab=' + encodeURIComponent(tab)).then(data => {
    if (ws !== workspace || curationState.key !== snapKey || !state) return;
    if (tab === 'history') {
      state.versions = data.versions || [];
      state.proposal_docs = data.proposal_docs || {};
    } else if (tab === 'review') {
      state.proposals = data.proposals || [];
      state.runs = data.runs || [];
      state.intakes = data.intakes || {};
      _stateIdxCache.delete(state);
    } else if (tab === 'corrections') {
      state.model.aliases = data.aliases || [];
      state.model._inactive_or_merged = data.inactive_or_merged || [];
    }
    curationState.tabs[tab] = true;
    delete curationState.inflight[tab];
    if (tab === 'corrections' && route() === 'corrections' && typeof correctionTargets === 'function' && $('#correction-targets')) {
      correctionTargets();
    } else if (route() === tab || (tab === 'corrections' && route() === 'review')) {
      render();
    }
  }).catch(err => {
    delete curationState.inflight[tab];
    toast(err.message, true);
  });
  curationState.inflight[tab] = p;
  return p;
}

async function ensureEntityAudit(id) {
  if (!id || !state || !state.lite) return null;
  if (entityAuditCache.has(id)) return entityAuditCache.get(id);
  if (entityAuditInflight.has(id)) return entityAuditInflight.get(id);
  const ws = workspace, snapKey = entityAuditKey;
  const p = api('/api/entity-audit?id=' + encodeURIComponent(id)).then(data => {
    entityAuditInflight.delete(id);
    if (ws !== workspace || entityAuditKey !== snapKey) return data;
    entityAuditCache.set(id, data);
    if (route() === 'knowledge' && selectedEntity === id) render();
    return data;
  }).catch(err => {
    entityAuditInflight.delete(id);
    throw err;
  });
  entityAuditInflight.set(id, p);
  return p;
}

function modelIdx(model=historical||state.model){
  let idx=_modelIdxCache.get(model);
  if(idx)return idx;
  const entityById=new Map();
  const activeEquipEntities=[],activeAllEntities=[];
  for(const e of (model.entities||[])){
    entityById.set(e.id,e);
    if(e.canonical_id===e.id&&!e.inactive){
      activeAllEntities.push(e);
      if(e.category!=='document')activeEquipEntities.push(e);
    }
  }
  const assertionById=new Map();
  const liveFacts=[],liveBySubject=new Map(),retiredBySubject=new Map();
  for(const a of (model.assertions||[])){
    assertionById.set(a.id,a);
    if(!a.retirement){
      liveFacts.push(a);
      let list=liveBySubject.get(a.canonical_subject);
      if(!list){list=[];liveBySubject.set(a.canonical_subject,list);}
      list.push(a);
    }else{
      let list=retiredBySubject.get(a.canonical_subject);
      if(!list){list=[];retiredBySubject.set(a.canonical_subject,list);}
      list.push(a);
    }
  }
  const conflictAssertionIds=new Set();
  for(const c of (model.conflicts||[])){
    for(const aid of (c.assertion_ids||[]))conflictAssertionIds.add(aid);
  }
  idx={entityById,activeEquipEntities,activeAllEntities,assertionById,liveFacts,liveBySubject,retiredBySubject,conflictAssertionIds};
  _modelIdxCache.set(model,idx);
  return idx;
}

function stateIdx(){
  let idx=_stateIdxCache.get(state);
  if(idx)return idx;
  const docById=new Map((state.documents||[]).map(d=>[d.id,d]));
  const proposalById=new Map(),pendingProposals=[],pendingByDoc=new Map(),acceptedDocs=new Set();
  for(const p of (state.proposals||[])){
    proposalById.set(p.id,p);
    if(p.status==='pending'){
      pendingProposals.push(p);
      if(!pendingByDoc.has(p.document_id))pendingByDoc.set(p.document_id,p);
    }else if(p.status==='accepted'){
      acceptedDocs.add(p.document_id);
    }
  }
  const runById=new Map(),latestRunByDoc=new Map();
  for(const did of (state.accepted_doc_ids||[]))acceptedDocs.add(did);
  for(const r of (state.runs||[])){
    runById.set(r.id,r);
    if(!latestRunByDoc.has(r.document_id))latestRunByDoc.set(r.document_id,r);
  }
  for(const [did,r] of Object.entries(state.latest_run_by_doc||{})){
    if(!latestRunByDoc.has(did))latestRunByDoc.set(did,r);
  }
  idx={docById,proposalById,pendingProposals,pendingByDoc,acceptedDocs,runById,latestRunByDoc};
  _stateIdxCache.set(state,idx);
  return idx;
}

async function poll(){const ws=workspace;const marker=JSON.stringify(await api('/api/revision'));if(ws!==workspace)return;if(marker!==serverMarker){serverMarker=marker;await refresh();}}

function toast(message,error=false){const el=$('#toast');el.textContent=message;el.className='show'+(error?' error':'');clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.className='',error?11000:5000);}

async function api(path,body,options={}){

 const headers={'X-Workspace':workspace,...options.headers};

 if(body!==undefined){headers['X-CHP-Token']=token;if(!(body instanceof File)){headers['Content-Type']='application/json';body=JSON.stringify(body);}}

 const res=await fetch(path,{method:body===undefined?'GET':'POST',body,headers});

 if(!res.ok){let message='The local application could not complete this request.';try{message=(await res.json()).error||message;}catch{}throw new Error(message);}

 return options.blob?res.blob():res.json();

}

async function download(path,filename){const blob=await api(path,undefined,{blob:true});if(!blob.size)throw new Error('The download was empty. Check the source file in your local data folder.');const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=filename;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}

function directDownload(path,filename){const url=new URL(path,location.origin);if(!url.searchParams.has('workspace'))url.searchParams.set('workspace',workspace);const a=document.createElement('a');a.href=url.href;a.download=filename;document.body.appendChild(a);a.click();a.remove();}

async function downloadOriginal(id){const path='/api/original/'+encodeURIComponent(id)+'?download=1&workspace='+encodeURIComponent(workspace);const res=await fetch(path,{method:'HEAD',headers:{'X-Workspace':workspace}});if(res.status!==200||!(Number(res.headers.get('Content-Length'))>0))throw new Error('The original file is not available in this local data folder.');directDownload(path,doc(id).name);}

function badge(text,color=''){return `<span class="badge ${color}">${esc(text)}</span>`;}

function btn(text,action,extra='',classes='secondary'){return `<button class="button ${classes}" data-action="${action}" ${extra}>${text}</button>`;}

function heading(title,sub,action=''){return `<div class="page-heading"><div><h1>${title}</h1><p>${sub}</p></div>${action}</div>`;}

function empty(title,sub,action=''){return `<div class="empty"><div class="upload-symbol">◇</div><h2>${title}</h2><p>${sub}</p>${action}</div>`;}

function doc(id){return stateIdx().docById.get(id)||{name:'Source document',revision:'',authority:''};}

function label(id,model=historical||state.model){const e=modelIdx(model).entityById.get(id);if(e?.label)return e.label;const raw=(model?.entities||[]).find(x=>x.id===id);return raw?.label||id;}

function liveFacts(model=historical||state.model){return modelIdx(model).liveFacts;}

function currentEntities(model=historical||state.model){const m=modelIdx(model);return showDocumentRecords?m.activeAllEntities:m.activeEquipEntities;}

function pending(){return stateIdx().pendingProposals;}

function isRunning(){return state.runs.some(r=>['queued','running'].includes(r.status));}

function demoRibbon(){return workspace==='demo'?`<div class="demo-ribbon"><div><strong>Offline walkthrough · sample plant data</strong><p>Deterministic examples, no AI calls. Your plant workspace is separate.</p></div>${btn(state.model.version>=3?'Walkthrough complete':`Process sample ${state.model.version+1} of 3`,'demo-next',(state.model.version>=3||pending().length||isRunning())?'disabled':'','secondary small')}</div>`:'';}

function dropzone(){return `<div class="dropzone" id="dropzone"><div class="upload-symbol">↥</div><h3>Add the next piece of your plant</h3><p>Drop a document here, or browse your computer</p>${btn('＋ &nbsp; Add document','upload','','')}<input id="file-input" type="file" class="hidden" accept=".pdf,.txt,.md,.csv,.tsv,.xlsx,.png,.jpg,.jpeg"><div class="micro">PDF · text · spreadsheets · scanned images &nbsp; / &nbsp; up to 40 MB</div></div>`;}

function documentStatus(d){const sIdx=stateIdx(),p=sIdx.pendingByDoc.get(d.id),r=sIdx.latestRunByDoc.get(d.id);if(r&&['running','queued'].includes(r.status))return badge('Analyzing','blue');if(p)return badge(p.findings.errors.length?'Needs correction':'Ready for review',p.findings.errors.length?'red':'amber');if(sIdx.acceptedDocs.has(d.id))return badge('In plant model','green');if(r&&['failed','interrupted'].includes(r.status))return badge('Analysis stopped','red');return badge('Ready to analyze');}

function documentRows(docs,compact=false){return docs.length?`<div class="table-wrap"><table><thead><tr><th>Source document</th><th>Status</th>${compact?'':'<th>Evidence</th>'}<th></th></tr></thead><tbody>${docs.map(d=>`<tr><td><div class="file-cell"><span class="document-icon">${esc(d.name.split('.').pop().toUpperCase().slice(0,4))}</span><div><strong class="wrap">${esc(d.name)}</strong><span class="sub">${esc(d.revision?'Rev '+d.revision+' · ':'')}${esc(d.authority)} · ${fmt(d.created)}</span></div></div></td><td>${documentStatus(d)}</td>${compact?'':`<td>${d.evidence_count} blocks<span class="sub">${(d.bytes/1024).toFixed(1)} KB</span></td>`}<td class="text-right">${btn('Open','document',`data-id="${d.id}"`,'ghost small')}</td></tr>`).join('')}</tbody></table></div>`:empty('No documents yet','Start with one equipment register, drawing, or technical note.');}

function documents(){
  const counts = { all: state.documents.length, drawing: 0, calc: 0, sld: 0, control: 0, other: 0 };
  for (const d of state.documents) counts[docCategory(d)]++;
  const qLow = docSearch.toLowerCase();
  const filtered = state.documents.filter(d => {
    if (docFacet !== 'all' && docCategory(d) !== docFacet) return false;
    return !qLow || [d.name, d.revision || '', d.authority || ''].join(' ').toLowerCase().includes(qLow);
  });
  const shown = filtered.slice(0, docLimit);
  const facets = [
    ['all', 'All Originals', counts.all],
    ['drawing', 'Engineering Drawings', counts.drawing],
    ['calc', 'Calculations & DBRs', counts.calc],
    ['sld', 'SLDs & Electrical', counts.sld],
    ['control', 'Control & Manuals', counts.control],
    ['other', 'Unclassified / Other', counts.other]
  ];
  return docSubnav('documents') +
    heading('Document & Drawing Vault', '270 immutable engineering originals indexed by SHA-256 with extracted evidence blocks.', btn('＋ &nbsp; Import document', 'upload', '', '')) +
    demoRibbon() +
    `<div class="facet-bar" role="group" aria-label="Filter originals by engineering category">${facets.map(([k, lbl, cnt]) => `<button type="button" class="facet-chip ${docFacet === k ? 'is-active' : ''}" data-action="doc-facet" data-facet="${k}">${esc(lbl)} <small>${cnt}</small></button>`).join('')}</div>` +
    `<div class="toolbar"><input id="doc-search" class="search" placeholder="Filter ${filtered.length} source documents by filename, drawing number, revision, or authority…" value="${esc(docSearch)}"><span class="muted" style="font-size:12.5px">Showing ${shown.length} of ${filtered.length}</span></div>` +
    `<section class="card">${documentRows(shown)}${filtered.length > docLimit ? `<div class="card-body"><button class="button secondary small" data-action="more-documents">Show more documents (${filtered.length - docLimit} remaining)</button></div>` : ''}</section>`;
}
function opTitle(o,map){const name=id=>map[id]||label(id);switch(o.op){case'define':return `Define ${String(o.key??'unknown').replaceAll('_',' ')}`;case'entity':return `Add ${o.label}`;case'alias':return `${o.alias} → ${name(o.entity)}`;case'assert':return `${name(o.subject)} · ${String(o.predicate??'unknown').replaceAll('_',' ')} · ${o.object_entity?name(o.object_entity):JSON.stringify(o.value)}${o.unit?' '+o.unit:''}`;case'retire':return `Retire earlier assertion`;case'merge':return `Merge ${name(o.source)} into ${name(o.target)}`;case'source_note':return `Index source region: ${o.text}`;case'event':return `${name(o.equipment)} · ${o.event_type} · ${o.summary}`;case'qualify':return `Qualify ${o.assertion_id}`;case'invalidate_entity':case'restore_entity':case'unmerge':return `${o.op.replaceAll('_',' ')} · ${name(o.entity)}`;case'retract_alias':case'restore_alias':return `${o.op.replaceAll('_',' ')} · ${o.alias_id}`;default:return 'Invalid operation';}}

function operation(o,i,map){

 if(!o||typeof o!=='object')return `<div class="operation">Invalid operation ${i+1}</div>`;

 const kinds={define:'Concept',entity:'New entity',alias:'Alias',assert:'Fact',retire:'Retirement',merge:'Identity merge',event:'Operating record',source_note:'Source index',qualify:'Fact context',invalidate_entity:'Invalidate identity',restore_entity:'Restore identity',unmerge:'Reverse merge',retract_alias:'Retract alias',restore_alias:'Restore alias'};

 const descriptions={assert:'Source-supported plant claim',alias:'Link a source name to an existing identity',event:'Dated operator/source record; separate from equipment specifications',source_note:'Searchable source description; does not create a plant specification',qualify:'Replace complete operational context; preserve the original value and evidence'};

 let details='';
 const mIdx=modelIdx(state.model);

 if(o.context){const earlier=o.op==='qualify'&&stateIdx().proposalById.get(selectedProposal)?.status==='pending'?mIdx.assertionById.get(o.assertion_id):null;details=`${earlier?`<h4>Before</h4><pre class="source-text">${esc(JSON.stringify(earlier.context||{},null,2))}</pre>`:''}<h4>${earlier?'After':'Operational context'}</h4><pre class="source-text">${esc(JSON.stringify(o.context,null,2))}</pre>`;}

 if(o.op==='event')details=`<p>Occurred: ${esc(o.occurred_at)} / ${esc(o.status||'recorded')}</p><p style="white-space:pre-wrap">${esc(o.details||'')}</p>${o.related_event?`<p>Related event: ${esc(o.related_event)}</p>`:''}${o.measurements?.length?`<pre class="source-text">${esc(JSON.stringify(o.measurements,null,2))}</pre>`:''}`;

 if(['invalidate_entity','restore_entity','unmerge'].includes(o.op)){const related=state.model.assertions.filter(a=>[a.subject,a.object_entity,a.canonical_subject,a.canonical_object].includes(o.entity));details=`<details><summary>Affected facts (${related.length})</summary>${related.map(a=>`<p>${esc(label(a.subject,state.model))} / ${esc(a.predicate)} / ${esc(a.object_entity?label(a.object_entity,state.model):JSON.stringify(a.value))}</p>`).join('')}</details>`;}

 if(['retract_alias','restore_alias'].includes(o.op)){const a=state.model.aliases.find(a=>a.id===o.alias_id);details=`<p>Alias: <strong>${esc(a?.alias||o.alias_id)}</strong> / current owner ${esc(label(a?.entity_id,state.model))}</p>`;}

 return `<div class="operation"><span class="op-icon">${['invalidate_entity','retire','unmerge'].includes(o.op)?'!':'+'}</span><div><h3>${esc(opTitle(o,map))}</h3><p>${esc(o.definition||o.reason||descriptions[o.op]||'Reviewed knowledge change')}</p>${details}<div class="op-meta">${o.origin?badge(o.origin,o.origin==='inferred'?'amber':''):''}${Number.isFinite(o.confidence)?badge(Math.round(o.confidence*100)+'% confidence'):''}${Array.isArray(o.evidence)?o.evidence.map((s,j)=>`<button class="source-link" data-action="op-source" data-index="${i}" data-support="${j}">Evidence ${j+1}</button>`).join(''):''}${['retire','qualify'].includes(o.op)?`<button class="source-link" data-action="old-fact" data-id="${esc(o.assertion_id)}">View original claim</button>`:''}</div></div>${badge(kinds[o.op]||'Invalid',['retire','merge','invalidate_entity'].includes(o.op)?'amber':'blue')}</div>`;

}



async function ensureProposalLoaded(id){
 if(!id||!state?.proposals)return;
 const idx=state.proposals.findIndex(p=>p.id===id);
 if(idx===-1||!state.proposals[idx].trimmed)return;
 try{
  const full=await api('/api/proposal?id='+encodeURIComponent(id));
  state.proposals[idx]=full;
  _stateIdxCache.delete(state);
  render();
 }catch(e){toast(e.message,true);}
}

function review(){if(!isCurationLoaded('review')){setTimeout(()=>ensureCurationTab('review'),0);if(!state.proposals.length)return curationSubnav('review')+heading('Review changes','Compare proposed updates with their evidence before committing.')+demoRibbon()+`<section class="card"><div class="card-body"><span class="spin"></span> Loading proposal history…</div></section>`;}const list=state.proposals,sIdx=stateIdx();const p=sIdx.proposalById.get(selectedProposal)||pending()[0]||list[0];selectedProposal=p?.id||'';if(p?.trimmed)setTimeout(()=>ensureProposalLoaded(p.id),0);if(!p)return curationSubnav('review')+heading('Review changes','Compare proposed updates with their evidence before committing.')+demoRibbon()+`<section class="card">${empty('No proposals to review','Import a document and run analysis to discover new plant knowledge.',btn('Open documents','go-documents','',''))}</section>`;const run=sIdx.runById.get(p.run_id);const manifest=JSON.parse(run?.manifest||'{}');const guidance=manifest.understanding_revision;const stale=(p.base_version!==state.model.version||guidance!==state.understanding.revision||(manifest.provider!=='offline_fixture'&&manifest.intake_policy!==state.intake_policy))&&p.status==='pending';const map=Object.fromEntries((p.body.operations||[]).filter(o=>o?.op==='entity').map(o=>[o.id,o.label]));const error=p.findings.errors.length>0||stale;const rLow=reviewSearch.toLowerCase();return curationSubnav('review')+heading('Review changes','Accept a complete, validated update as one new model version.')+demoRibbon()+`<div class="review-layout"><aside class="proposal-list"><div class="proposal-filter-box"><div class="proposal-filter-tabs"><button type="button" class="${reviewTab==='pending'?'is-active':''}" data-action="review-tab" data-tab="pending">Pending (${pending().length})</button><button type="button" class="${reviewTab!=='pending'?'is-active':''}" data-action="review-tab" data-tab="all">All (${list.length})</button></div><input id="proposal-search" type="search" placeholder="Filter proposals…" value="${esc(reviewSearch)}" aria-label="Filter proposals"></div>${(()=>{const pend=list.filter(x=>x.status==='pending'&&(!rLow||doc(x.document_id).name.toLowerCase().includes(rLow)));const hist=list.filter(x=>x.status!=='pending'&&(!rLow||doc(x.document_id).name.toLowerCase().includes(rLow)));const shown=reviewTab==='pending'?pend:[...pend,...hist.slice(0,reviewLimit)];if(p&&!shown.some(x=>x.id===p.id))shown.unshift(p);return shown.map(x=>`<button class="proposal-item ${x.id===p.id?'active':''}" data-action="select-proposal" data-id="${x.id}"><strong>${esc(doc(x.document_id).name)}</strong><small>${x.operation_count??x.body?.operations?.length??0} changes · ${fmt(x.created)}</small><small>${badge(x.status,x.status==='pending'?'amber':x.status==='accepted'?'green':'')}</small></button>`).join('')+(hist.length>reviewLimit?`<div style="padding:10px"><button class="button secondary small" style="width:100%" data-action="more-proposals">Show more (${hist.length-reviewLimit} older)</button></div>`:'');})()}</aside><section class="card"><div class="proposal-summary"><div class="inline-list">${badge('Based on version '+p.base_version)}${badge('Guidance revision '+(guidance??'legacy'))}${badge(doc(p.document_id).revision?'Source rev '+doc(p.document_id).revision:'No source revision')}${badge(p.status,p.status==='accepted'?'green':'blue')}</div><p>${esc(p.body.summary)}</p>${(state.intakes?.[p.run_id]||[]).map(a=>`<div class="notice"><strong>${esc(a.route)} intake</strong><p>${esc(a.purpose)}</p><p>Supports: ${esc(a.questions.join('; ')||'Source reference only')}</p><p>Gaps: ${esc(a.gaps.join('; ')||'None recorded; completeness is not certified')}</p><span class="micro">${a.reviewed_evidence_ids.length} evidence blocks reviewed</span></div>`).join('')}</div><div style="padding:20px 22px 0">${stale?'<div class="notice red"><strong>This proposal is stale.</strong> Reject it and re-analyze the source against the current plant model and project understanding.</div>':''}${p.findings.errors.length?`<div class="notice red"><strong>Validation blocked acceptance</strong><ul>${p.findings.errors.map(e=>`<li>${esc(e)}</li>`).join('')}</ul></div>`:''}${p.findings.warnings.length?`<details class="notice amber" open><summary>${p.findings.warnings.length} items need engineering review</summary><ul>${p.findings.warnings.map(w=>`<li>${esc(w)}</li>`).join('')}</ul></details>`:''}</div>${p.trimmed?'<div class="card-body"><span class="spin"></span> Loading historical proposal operations…</div>':(p.body.operations.map((o,i)=>operation(o,i,map)).join('')||'<div class="card-body">No new claims were proposed.</div>')}<div class="review-actions"><div>${btn('View original','original',`data-id="${p.document_id}"`,'secondary small')}${btn('Analysis record','run-audit',`data-id="${p.run_id}"`,'ghost small')}</div>${p.status==='pending'?`<div>${btn('Edit JSON','edit-proposal','','secondary small')}${btn('Reject','reject',`data-id="${p.id}"`,'danger small')}${btn('Accept update →','accept',`data-id="${p.id}" ${error?'disabled':''}`,'small')}</div>`:badge(p.status==='accepted'?'Committed to model':'Proposal retained in history',p.status==='accepted'?'green':'')}</div></section></div>`;}

function graph(model,matchedEntities=null){const entities=(matchedEntities||currentEntities(model)).slice(0,18);if(!entities.length)return empty('No matching entities','Add and accept knowledge to see connected equipment here.');const pos={};const rows=Math.ceil(entities.length/3),height=Math.max(300,rows*110+60);entities.forEach((e,i)=>pos[e.id]={x:120+(i%3)*225,y:65+Math.floor(i/3)*110});const mIdx=modelIdx(model),edges=[];for(const e of entities){for(const a of (mIdx.liveBySubject.get(e.id)||[])){if(a.canonical_object&&pos[a.canonical_object])edges.push(a);}}return `<svg viewBox="0 0 690 ${height}" style="height:${height}px" role="img" aria-label="Plant relationship graph. All relationships are also available in the entity details."><defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#8198ba"/></marker></defs>${edges.map((a,i)=>{const p=pos[a.canonical_subject],q=pos[a.canonical_object];const same=p.y===q.y;const dy=same?28+(i%2)*13:0;return `<path d="M ${p.x} ${p.y+20} Q ${(p.x+q.x)/2} ${(p.y+q.y)/2+dy+55} ${q.x} ${q.y+24}" fill="none" stroke="#94a8c5" stroke-width="1.4" marker-end="url(#arrow)"/><text class="edge-label" x="${(p.x+q.x)/2}" y="${(p.y+q.y)/2+dy+40}" text-anchor="middle">${esc(a.predicate.replaceAll('_',' '))}</text>`;}).join('')}${entities.map(e=>{const p=pos[e.id];return `<g class="graph-node ${e.id===selectedEntity?'selected':''}" tabindex="0" role="button" aria-label="Inspect ${esc(e.label)}" data-action="select-entity" data-id="${e.id}"><rect x="${p.x-70}" y="${p.y-22}" width="140" height="44" rx="7"/><text x="${p.x}" y="${p.y+5}" text-anchor="middle">${esc(e.label.length>19?e.label.slice(0,18)+'…':e.label)}</text></g>`;}).join('')}</svg>`;}

function factRow(a,model,audit=null){const mIdx=modelIdx(model),other=a.canonical_object?label(a.canonical_object,model):JSON.stringify(a.value),conflict=mIdx.conflictAssertionIds.has(a.id);const ctxRec=a.context_record||audit?.context_sources?.[a.id]||null;return `<div class="fact-row"><div class="fact-value"><span>${esc(a.predicate.replaceAll('_',' '))}</span><strong>${esc(other)} ${esc(a.unit||'')}</strong></div><div class="sub">${esc(a.context?.kind||'Legacy context pending')} · ${esc(a.context?.condition||'Condition unspecified')} · ${Math.round(a.confidence*100)}% confidence · ${esc(a.origin)} · version ${a.created_version}${a.retirement?' · retired in v'+a.retirement.version:''}</div>${conflict?badge('Conflicting values','amber'):''}<div>${Object.keys(a.context||{}).length?`<details><summary>Operational context</summary><pre class="source-text">${esc(JSON.stringify(a.context,null,2))}</pre></details>`:''}${(ctxRec?.provenance?.evidence||[]).map((s,j)=>btn('Context review source','context-source',`data-id="${a.id}" data-support="${j}"`,'ghost small')).join('')}${a.evidence.map((s,j)=>`<button class="source-link" data-action="fact-source" data-id="${a.id}" data-support="${j}">▤ View source ${a.evidence.length>1?j+1:''}</button>`).join(' ')}</div></div>`;}

function entityDetail(model){const mIdx=modelIdx(model),e=mIdx.entityById.get(selectedEntity);if(!e)return `<div class="empty"><h2>Inspect an entity</h2><p>Select an equipment tag to see its current claims and source evidence.</p></div>`;const audit=(!historical&&state.lite)?entityAuditCache.get(e.id):null;if(!historical&&state.lite&&!audit)setTimeout(()=>ensureEntityAudit(e.id).catch(()=>{}),0);const facts=mIdx.liveBySubject.get(e.id)||[];const old=audit?audit.retired_assertions:(mIdx.retiredBySubject.get(e.id)||[]);return `<div class="entity-detail"><h2>${esc(e.label)}</h2><p class="muted" style="font-size:13px">${esc(e.id)}</p><div class="inline-list">${[...new Set(e.aliases)].filter(a=>a!==e.label).map(a=>badge(a)).join('')}</div><div class="divider"></div>${historical||e.category==='document'?'':btn('Add operating record','new-event','','secondary small')}<br><button class="source-link" data-action="entity-source" data-id="${e.id}">▤ Identity evidence</button>${facts.map(a=>factRow(a,model,audit)).join('')||'<p class="muted">No active assertions.</p>'}${historical?'':`<h3>Operating history</h3>${eventCards((state.events||[]).filter(x=>x.canonical_equipment===e.id).slice(0,30))}`}${old.length?`<details style="margin-top:20px"><summary>Earlier interpretations (${old.length})</summary>${old.map(a=>factRow(a,model,audit)).join('')}</details>`:''}</div>`;}

function knowledge(){const model=historical||state.model,mIdx=modelIdx(model);const p=(!historical&&typeof PlantExplorer!=='undefined'&&PlantExplorer.projection)?PlantExplorer.projection():PlantExplorerModel.build(model);const ents=search?PlantExplorerModel.searchEntities(p,search).filter(e=>showDocumentRecords||e.category!=='document'):currentEntities(model);return curationSubnav('knowledge')+heading('Equipment & evidence','Equipment facts, documented relationships, operating history and corrections.',badge('Model version '+model.version,'blue'))+`${historical?`<div class="notice">Historical view · version ${historical.version}. ${btn('Return to current model','current-model','','ghost small')}</div>`:''}${model.conflicts.length?`<div class="notice amber"><strong>${model.conflicts.length} unresolved ${model.conflicts.length===1?'conflict':'conflicts'}.</strong> Both source claims remain active. <div class="inline-list" style="margin-top:8px">${model.conflicts.map(c=>btn(`${esc(label(c.subject,model))} · ${esc(c.predicate.replaceAll('_',' '))}`,'select-entity',`data-id="${c.subject}"`,'secondary small')).join('')}</div></div>`:''}<div class="toolbar"><input class="search" id="entity-search" placeholder="Search equipment tags or aliases…" aria-label="Search entities" value="${esc(search)}"><label><input id="include-records" type="checkbox" ${showDocumentRecords?'checked':''}> Include document records</label><span class="muted" style="font-size:13px">${ents.length} entities · ${mIdx.liveFacts.length} active assertions</span></div>${!model.entities.length?`<section class="card">${empty('Your plant model starts here','Accept your first proposal to create the first equipment identities and claims.',btn('Review changes','go-review','',''))}</section>`:`<div class="entity-layout"><div><section class="card"><div class="card-head"><h2>Relationship map</h2><span class="muted" style="font-size:12px">Up to 18 matching entities</span></div><div class="graph-surface">${graph(model,ents)}</div></section><section class="card"><div class="table-wrap"><table><thead><tr><th>Entity</th><th>Classification</th><th>Active claims</th></tr></thead><tbody>${ents.slice(0,entityLimit).map(e=>{const fs=mIdx.liveBySubject.get(e.id)||[];return `<tr><td><button class="entity-button" data-action="select-entity" data-id="${e.id}">${esc(e.label)}</button><span class="sub">${esc([...new Set(e.aliases)].filter(a=>a!==e.label).join(' · '))}</span></td><td>${fs.filter(a=>a.predicate==='instance_of').map(a=>esc(String(a.value).replaceAll('_',' '))).join(', ')||'Not classified'}</td><td>${fs.length}</td></tr>`;}).join('')}</tbody></table></div>${ents.length>entityLimit?`<div class="card-body"><button class="button secondary small" data-action="more-entities">Show more entities (${ents.length-entityLimit} remaining)</button></div>`:''}</section></div><section class="card">${entityDetail(model)}</section></div>`}`;}

function ontology(){const cLow=conceptSearch.toLowerCase(),rows=state.model.ontology.filter(o=>!cLow||(o.key+' '+o.definition).toLowerCase().includes(cLow));return curationSubnav('ontology')+heading('Concepts','An extensible vocabulary grown through reviewed source evidence.',badge(state.model.ontology.length+' definitions'))+`<div class="toolbar"><input id="concept-search" class="search" aria-label="Search concepts" placeholder="Find a concept or property…" value="${esc(conceptSearch)}"></div><div class="notice">The structure for evidence and changes is fixed. Engineering types, properties, and relationships can grow with the documents. Existing definitions stay immutable; a changed meaning needs a new concept and an explicit migration proposal.</div><section class="card"><div class="table-wrap"><table><thead><tr><th>Concept</th><th>Kind</th><th>Values</th><th>Definition</th><th>Source</th></tr></thead><tbody>${rows.map(o=>`<tr><td><strong>${esc(o.key)}</strong><span class="sub">Added in v${o.created_version}</span></td><td>${badge(o.kind.replaceAll('_',' '))}</td><td>${esc(o.value_type)}<span class="sub">${o.cardinality==='one'?'One current value':'Multiple values'}</span></td><td>${esc(o.definition)}</td><td>${o.created_version?btn('Evidence','concept-source',`data-id="${o.key}"`,'ghost small'):badge('Bootstrap')}</td></tr>`).join('')}</tbody></table></div></section>`;}

function history(){
  if(!isCurationLoaded('history'))setTimeout(()=>ensureCurationTab('history'),0);
  const ordered=state.versions.slice().reverse(),sIdx=stateIdx();
  const shown=ordered.slice(0,historyLimit);
  const totalCount=state.version_count??ordered.length;
  return curationSubnav('history')+heading('Version history',`Each accepted proposal is one atomic, traceable model version (${totalCount} committed versions).`,btn('Download full backup','backup','','secondary'))+
    `<section class="card">${!isCurationLoaded('history')?'<div class="card-body"><span class="spin"></span> Loading complete version history…</div>':''}${shown.length?shown.map(v=>`<div class="timeline-item"><span class="version-box">v${v.version}</span><div class="timeline-content"><h3>${esc(v.summary)}</h3><p>${fmt(v.created)} · ${esc(doc(sIdx.proposalById.get(v.proposal_id)?.document_id||state.proposal_docs?.[v.proposal_id]).name)}</p><div class="hash" style="margin-top:10px">${esc(v.hash)}</div></div>${btn('Inspect','history-model',`data-version="${v.version}"`,'secondary small')}</div>`).join('')+(ordered.length>historyLimit?`<div class="card-body"><button class="button secondary small" data-action="more-history">Show older versions (${ordered.length-historyLimit} remaining)</button></div>`:''):empty('No committed versions','Accept a proposal to create the first version. Source imports and rejected proposals do not alter the model.')}</section><div class="notice">Backups include the database, original files, and page renders. Restore into a separate workspace folder while the application is stopped; see README.md for the steps. JSON exports are for machine-readable analysis, not full restoration.</div>`;
}

const sessionBackend=p=>['codex_session','antigravity_session'].includes(p);

function sessionModelFields(provider,selected,effort){

 const catalog=modelCatalog[provider];

 if(!catalog)return `<div class="form-row"><label>Model</label><select id="model" name="model" required><option value="${esc(selected)}">Loading live model picker…</option></select><p>The list is read from the authenticated desktop CLI.</p></div>`;

 const chosen=catalog.find(m=>m.id===selected)||catalog.find(m=>m.default)||catalog[0];

 const efforts=chosen?.efforts?.length?chosen.efforts:['medium'];

 const activeEffort=efforts.includes(effort)?effort:(chosen?.default_effort||efforts[0]);

 return `<div class="form-row"><label for="model">Available model</label><div class="inline-list"><select id="model" name="model" required>${catalog.map(m=>`<option value="${esc(m.id)}" ${m.id===chosen?.id?'selected':''}>${esc(m.display_name)}</option>`).join('')}</select><button class="button ghost small" type="button" id="refresh-models">Refresh</button></div><p>${esc(chosen?.description||'Read from the signed-in account.')}</p></div><div class="form-row"><label for="effort">Reasoning effort</label><select id="effort" name="effort">${efforts.map(x=>`<option value="${x}" ${x===activeEffort?'selected':''}>${x}</option>`).join('')}</select></div>`;

}

async function loadSessionModels(provider,refresh=false){

 if(!sessionBackend(provider)||modelsLoading[provider]||(!refresh&&modelCatalog[provider]))return;

 modelsLoading[provider]=true;

 try{const result=await api('/api/models?provider='+encodeURIComponent(provider)+(refresh?'&refresh=1':''));modelCatalog[provider]=result.models;if(route()==='settings'&&(providerDraft||settings.provider)===provider)render();}

 catch(e){toast(e.message,true);}

 finally{modelsLoading[provider]=false;}

}

function settingsViewV2(){

 const s=settings,p=providerDraft||s.provider,isSession=sessionBackend(p),selected=modelDraft||(p===s.provider?s.model:''),effort=effortDraft||s.effort||'medium';

 const choices=[['openai','OpenAI-compatible API'],['anthropic','Anthropic Messages API'],['gemini','Google Gemini API'],['codex_session','Codex signed-in session'],['antigravity_session','Antigravity signed-in session']];

 const modelFields=isSession?sessionModelFields(p,selected,effort):`<div class="form-row"><label for="model">Model ID</label><input id="model" name="model" value="${esc(p===s.provider?s.model:'')}" placeholder="Exact model ID from your provider" required><p>Use a model with image support when enabling drawing analysis.</p></div><input type="hidden" name="effort" value="medium">`;

 const connectionFields=isSession?`<div class="notice green"><strong>Uses the authenticated local ${p==='codex_session'?'Codex':'Antigravity'} CLI.</strong> Credentials are managed by that application and are never read or copied by CHP Knowledge Builder.${p==='antigravity_session'?' Each analysis call runs in a disposable isolated project; only read-only access inside that request workspace is accepted.':''}</div>`:`<div class="form-row"><label for="base_url">API base URL <span class="muted">(optional)</span></label><input id="base_url" name="base_url" value="${esc(p===s.provider?s.base_url:'')}" placeholder="${esc(s.defaults[p]||'')}"><p>Leave blank for the provider default. HTTP is allowed only for local servers.</p></div><div class="form-row"><label for="api_key">Session API key</label><input id="api_key" name="api_key" type="password" autocomplete="off" placeholder="${s.has_key?'Leave blank to keep the available key':'Paste an API key'}"><p>Stored in application memory until shutdown.</p></div><div class="form-row"><label class="checkbox-label"><input type="checkbox" name="clear_key"><span>Clear the session key when saving</span></label></div>`;

 return heading('AI backends','Choose an API or reuse an authenticated desktop AI session. Plant storage remains on your computer.')+`<div class="settings-grid"><section class="card"><div class="card-head"><h2>AI backend</h2>${badge(isSession?'Authenticated session':s.has_key?'Key available':'Key needed',isSession||s.has_key?'green':'amber')}</div><form id="settings-form" class="card-body"><div class="form-row"><label for="provider">Backend</label><select id="provider" name="provider">${choices.map(([v,l,disabled])=>`<option value="${v}" ${p===v?'selected':''} ${disabled?'disabled':''}>${l}</option>`).join('')}</select></div><div id="model-controls">${modelFields}</div>${connectionFields}<div class="form-row"><label class="checkbox-label"><input type="checkbox" name="vision" ${s.vision?'checked':''}><span>Include rendered pages for vision analysis<br><small class="muted">Images are attached temporarily to the selected API request or authenticated CLI run.</small></span></label></div><button class="button" type="submit">Save connection</button><p class="micro">Saving validates the selected session model but does not analyze a document.</p></form></section><div><section class="card"><div class="card-head"><h2>Data boundary</h2></div><div class="card-body"><div class="status-line"><span>Original documents</span>${badge('Local','green')}</div><div class="status-line"><span>Plant model & history</span>${badge('Local','green')}</div><div class="status-line"><span>Selected source evidence</span>${badge('Sent for analysis','blue')}</div><div class="status-line"><span>Relevant plant context</span>${badge('Sent for analysis','blue')}</div><p class="micro">For session backends, content is sent through the vendor CLI under its signed-in account, usage limits and retention terms.</p></div></section><section class="card"><div class="card-head"><h3>Review policy</h3></div><div class="card-body"><p style="font-size:14px;margin-bottom:0">All proposals still require human acceptance. Changing the backend does not grant the model database or commit authority.</p></div></section></div></div>`;

}

function bindSessionSettings(){

 const form=$('#settings-form');if(!form)return;

 form.onsubmit=async e=>{e.preventDefault();const values=new FormData(form);try{settings=await api('/api/settings',{provider:values.get('provider'),model:values.get('model'),effort:values.get('effort')||'medium',base_url:values.get('base_url')||'',api_key:values.get('api_key')||'',vision:values.has('vision'),clear_key:values.has('clear_key')});providerDraft=modelDraft=effortDraft='';render();toast('Connection saved and backend selection validated.');}catch(err){toast(err.message,true);}};

 const provider=$('#provider');if(provider)provider.onchange=()=>{providerDraft=provider.value;modelDraft=effortDraft='';render();};

 const model=$('#model');if(model&&sessionBackend(provider?.value))model.onchange=()=>{modelDraft=model.value;effortDraft='';render();};

 const refresh=$('#refresh-models');if(refresh)refresh.onclick=()=>{modelCatalog[provider.value]=null;loadSessionModels(provider.value,true);render();};

}



let memoryRevision=0;

function memoryEditor(note={},suggestion=''){

 memoryRevision=state.understanding.revision;

 modal(suggestion?'Review an interpretation note':note.id?'Edit interpretation note':'Add interpretation note',`<p class="micro">Guidance helps interpretation; it cannot replace source evidence for plant facts. Hypotheses and questions remain uncertain.</p><div class="form-row"><label for="memory-kind">Kind</label><select id="memory-kind">${['convention','lesson','question','hypothesis'].map(k=>`<option ${k===(note.kind||'convention')?'selected':''}>${k}</option>`).join('')}</select></div><div class="form-row"><label for="memory-text">What should the AI keep in mind?</label><textarea id="memory-text" maxlength="1200" rows="5" style="width:100%">${esc(note.text||'')}</textarea></div><div class="form-row"><label for="memory-scope">Applies to (comma-separated tags or concepts)</label><input id="memory-scope" style="width:100%" value="${esc((note.scope||[]).join(', '))}" placeholder="Blank means every document"><p class="micro">Specific scopes are retrieved using source text, discovered mentions, and related entity labels. Matching notes are included whole; excessive guidance stops analysis instead of being silently cut off.</p></div><div class="notice amber">Saving creates a guidance revision. Pending plant proposals will need re-analysis; accept any reviewed plant update first.</div><div class="dialog-actions">${btn(suggestion?'Approve reviewed note':'Save note','memory-save',`data-note="${esc(note.id||'')}" data-suggestion="${esc(suggestion)}"`,'')}</div>`);

}

function understandingView(){

 const u=state.understanding,queued=u.suggestions.filter(s=>s.status==='pending');

 return curationSubnav('understanding')+heading('Project understanding','The purpose, interpretation guidance, and open questions supplied to the AI.',btn('＋ Add interpretation note','memory-add','',''))+

 `<div class="notice">Ready to use: the CHP project brief is preloaded from your requirements. Every analysis receives it, relevant reviewed notes, and a recap derived from the current model. Imported documents cannot directly rewrite this guidance.</div><div class="stats"><div class="stat"><div class="stat-top">Guidance revision</div><span class="stat-number">${u.revision}</span><small>Separate from plant model versions</small></div><div class="stat"><div class="stat-top">Reviewed notes</div><span class="stat-number">${u.notes.length}</span><small>Conventions, lessons & unknowns</small></div><div class="stat"><div class="stat-top">Suggested memories</div><span class="stat-number blue">${queued.length}</span><small>Inactive until separately approved</small></div><div class="stat"><div class="stat-top">Unresolved plant conflicts</div><span class="stat-number amber">${state.model.conflicts.length}</span><small>Derived from the current graph</small></div></div>

 <section class="card"><div class="card-head"><h2>Project purpose & interpretation approach</h2>${btn('Edit brief','memory-brief','','secondary small')}</div><div class="card-body"><details><summary>Read the instructions sent with every document</summary><div style="white-space:pre-wrap;font-size:15px;line-height:1.7;margin-top:18px">${esc(u.brief)}</div></details></div></section>

 <section class="card"><div class="card-head"><h2>Reviewed interpretation notes</h2>${badge(u.notes.length+' active')}</div>${u.notes.map(n=>`<div class="activity-row"><div class="inline-list">${badge(n.kind,['hypothesis','question'].includes(n.kind)?'amber':'blue')}${badge(n.scope.length?n.scope.join(', '):'All documents')}</div><p style="margin:12px 0">${esc(n.text)}</p><small>${esc(n.origin)}</small><div class="toolbar" style="margin:12px 0 0"><div>${btn('Edit','memory-edit',`data-id="${n.id}"`,'ghost small')} &nbsp; ${btn('Retire','memory-retire',`data-id="${n.id}"`,'ghost small')}</div><div>${(n.source?.evidence||[]).map((s,i)=>btn('Source '+(i+1),'memory-note-source',`data-id="${n.id}" data-support="${i}"`,'ghost small')).join(' ')}</div></div></div>`).join('')||empty('No additional conventions yet','The project brief already establishes the goal. Add plant-specific conventions as needed, or capture lessons while correcting proposals.')}</section>

 <section class="card"><div class="card-head"><h2>Memory suggestions for review</h2>${badge(queued.length+' pending','amber')}</div><div class="card-body"><p class="micro" style="margin:0">Accept the associated plant update before approving its memory suggestions. Guidance changes invalidate pending plant proposals. Rejecting a plant proposal does not approve or reject its separate memory suggestions.</p></div>${queued.map(s=>`<div class="activity-row"><div class="inline-list">${badge(s.body.kind||'Invalid suggestion')}${badge(s.author)}${badge('Not active','amber')}</div><p style="margin:12px 0">${esc(s.body.text||'Invalid suggestion')}</p><small>${esc(s.body.reason)}</small>${s.errors.length?`<div class="notice red">${s.errors.map(esc).join('; ')}</div>`:''}<div class="inline-list" style="margin-top:12px">${Array.isArray(s.body.evidence)?s.body.evidence.map((e,i)=>btn('Source '+(i+1),'memory-source',`data-id="${s.id}" data-support="${i}"`,'ghost small')).join(''):''}${s.proposal_id?btn('Plant proposal','open-proposal',`data-id="${s.proposal_id}"`,'secondary small'):''}${btn('Reject','memory-reject',`data-id="${s.id}"`,'secondary small')}${btn('Review & approve','memory-approve',`data-id="${s.id}" ${s.errors.length?'disabled':''}`,'small')}</div></div>`).join('')||'<div class="card-body muted">No pending memory suggestions.</div>'}</section>

 <section class="card"><div class="card-head"><h2>Understanding history</h2></div>${u.history.map(r=>`<div class="status-line" style="padding:16px 22px"><span>Revision ${r.revision} · ${esc(r.reason)}<small class="muted"> · ${fmt(r.created)}</small></span>${btn('Inspect','memory-history',`data-revision="${r.revision}"`,'ghost small')}</div>`).join('')}</section>`;

}



function render(){if(!state)return;const r=route();
const navMap={overview:'overview',networks:'networks',documents:'documents',sources:'documents',desk:'desk',log:'desk',review:'review',corrections:'review',knowledge:'review',ontology:'review',migration:'review',history:'review',understanding:'review',settings:'settings'};
const activeRail=navMap[r]||'overview';
document.querySelectorAll('[data-nav]').forEach(a=>a.classList.toggle('active',a.dataset.nav===activeRail));
const dc=$('#doc-count');if(dc)dc.textContent=state.documents.length||'';
const rc=$('#review-count');if(rc)rc.textContent=pending().length||'';
ChpWatchlist.syncBadge();
const wb=$('#workspace-badge');if(wb){wb.textContent=workspace==='demo'?'Offline demo':'Your plant';wb.className='badge '+(workspace==='demo'?'amber':'');}
const wrl=$('#workspace-rail-lbl');if(wrl)wrl.textContent=workspace==='demo'?'Demo':'Plant';
const mv=$('#model-version');if(mv)mv.textContent='Version '+state.model.version;
const mvs=$('#model-version-short');if(mvs)mvs.textContent='v'+state.model.version;const views={overview:PlantExplorer.view,desk:operationsHome,sources:sourceSearchView,networks:networkView,log:logView,corrections:correctionsView,migration:migrationView,documents,review,knowledge,understanding:understandingView,ontology,history,settings:settingsViewV2};$('#main').innerHTML=(views[r]||PlantExplorer.view)();bindInputs();bindSessionSettings();bindOperations();PlantExplorer.bind();if(r==='settings'){const p=providerDraft||settings.provider;if(sessionBackend(p)&&!modelCatalog[p])setTimeout(()=>loadSessionModels(p),0);}}

function applyState(raw,force=false){
  const next=unpackState(raw);
  const sig=JSON.stringify([workspace,next.model.version,next.understanding?.revision,next.events?.length,next.documents.length,next.version_count??next.versions?.length??0,next.proposals.map(p=>[p.id,p.status,p.decision,p.operation_count??p.body?.operations?.length??0,p.findings?.errors?.length??0]),next.runs.map(r=>[r.id,r.status,r.progress])]);
  state=next;
  resetLazyCaches(next);
  if(force||sig!==lastSignature){
    lastSignature=sig;
    render();
    const r=route();
    if(next.lite&&(r==='review'||r==='history'||r==='corrections'))ensureCurationTab(r);
  }
}

async function refresh(force=false){const ws=workspace;const next=await api('/api/state?view=lite');if(ws!==workspace)return;applyState(next,force);}

function modal(title,html){$('#dialog-title').textContent=title;$('#dialog-body').innerHTML=html;if(!$('#dialog').open)$('#dialog').showModal();}

function closeModal(){$('#dialog').close();}

async function source(support,assertion=null){
  const rows=await api('/api/evidence?id='+encodeURIComponent(support.evidence_id));
  if(!rows.length)throw new Error('Evidence not found');
  const e=rows[0],d=doc(e.document_id),rawRegion=Array.isArray(support.region)&&support.region.length===4?support.region:null;
  const isFullSheet=Boolean(rawRegion&&(rawRegion[2]-rawRegion[0])*(rawRegion[3]-rawRegion[1])>=0.75);
  const region=rawRegion&&!isFullSheet?rawRegion:null;
  let text=esc(e.text);if(support.quote)text=text.replace(esc(support.quote),'<mark>'+esc(support.quote)+'</mark>');
  const detail=region&&d.media_type==='application/pdf'?`<section class="source-detail"><h3>Cited drawing detail</h3><a href="/api/evidence-detail/${e.id}?workspace=${workspace}&region=${region.join(',')}" target="_blank" rel="noopener"><img src="/api/evidence-detail/${e.id}?workspace=${workspace}&region=${region.join(',')}" alt="Enlarged cited region from original PDF page ${e.page}"></a><p class="micro">Display strengthens faint ink. Open the image to zoom further, or the original PDF for unchanged source appearance. The highlighted full page below shows its location.</p></section>`:'';
  modal('Source evidence',`<div class="inline-list">${badge(d.name)}${badge(e.locator)}${badge(d.revision?'Rev '+d.revision:'Revision unspecified')}${badge("Catalog label: "+(d.authority||"Unclassified"))}</div>${assertion?.context?.basis?`<p class="source-basis"><strong>Basis of this claim:</strong> ${esc(assertion.context.basis)}</p>`:""}<div class="dialog-actions"><a class="button secondary" href="/api/original/${e.document_id}?workspace=${workspace}#page=${e.page||1}" target="_blank" rel="noopener">Open original - page ${e.page||1}</a>${btn('Download original','original',`data-id="${e.document_id}"`,'secondary')}</div>${support.quote?`<blockquote class="source-quote">${esc(support.quote)}</blockquote>`:''}${detail}${e.image?`<details ${detail?'':'open'}><summary>Full source page${region?' - cited region highlighted':(isFullSheet?' - full cited sheet':'')}</summary><div class="source-image"><img src="/api/render/${e.id}?workspace=${workspace}" alt="Original rendered source page">${region?`<div class="region" style="left:${region[0]*100}%;top:${region[1]*100}%;width:${(region[2]-region[0])*100}%;height:${(region[3]-region[1])*100}%"></div>`:''}</div></details>`:''}${text?`<details ${!e.image?'open':''}><summary>Extracted text</summary><pre class="source-text">${text}</pre></details>`:''}<p class="micro">Evidence ${esc(e.id)} - SHA-256 ${esc(e.sha256)}</p>`);
}
async function documentModal(id){const d=doc(id),ev=await api('/api/evidence?document='+id),sIdx=stateIdx();const run=sIdx.latestRunByDoc.get(id);const p=sIdx.pendingByDoc.get(id);let warnings=[];try{warnings=JSON.parse(d.warnings);}catch{}modal(d.name,`<div class="inline-list">${documentStatus(d)}${badge(d.revision?'Rev '+d.revision:'Revision unspecified')}${badge(d.authority)}</div><p class="micro">SHA-256 ${esc(d.sha256)}</p>${run?.error?`<div class="notice red">${esc(run.error)}</div>`:''}${run&&['queued','running'].includes(run.status)?`<div class="notice"><span class="spin"></span>${esc(run.progress)}</div>`:''}${warnings.length?`<details class="notice amber"><summary>Parsing notes (${warnings.length})</summary><ul>${warnings.map(w=>`<li>${esc(w)}</li>`).join('')}</ul></details>`:''}<h3>Extracted evidence</h3><div style="max-height:310px;overflow:auto">${ev.map(e=>`<div class="status-line"><span>${esc(e.locator)} <small class="muted">· ${e.text.length.toLocaleString()} characters${e.image?' · page image':''}</small></span>${btn('Inspect','evidence',`data-id="${e.id}"`,'ghost small')}</div>`).join('')}</div><div class="dialog-actions">${btn('Download original','original',`data-id="${d.id}"`,'secondary')}${p?btn('Review proposal','open-proposal',`data-id="${p.id}"`,''):btn('Analyze document →','prepare-analysis',`data-id="${d.id}" ${run&&['running','queued'].includes(run.status)?'disabled':''}`,'')}</div>`);}

async function uploadFile(file){if(!file)return;if(workspace==='demo'){toast('Add your own documents in the plant workspace. The demo accepts bundled samples only.',true);return;}if(file.size>40*1024*1024){toast('Maximum file size is 40 MB.',true);return;}modal('Import document',`<p><strong>${esc(file.name)}</strong> <span class="muted">· ${(file.size/1024).toFixed(1)} KB</span></p><div class="form-columns"><div class="form-row"><label for="import-revision">Source revision</label><input id="import-revision" maxlength="120" placeholder="e.g. B / 2024-06"></div><div class="form-row"><label for="import-authority">Source authority</label><select id="import-authority"><option>Unclassified</option><option>Approved as-built drawing</option><option>OEM manual / datasheet</option><option>Approved engineering record</option><option>Maintenance / inspection record</option><option>Personal technical note</option></select></div></div><p class="micro">These labels help assess evidence. A higher authority does not automatically overwrite a conflicting claim. Importing and parsing happen locally.</p><div class="dialog-actions"><button class="button" id="confirm-import">Import locally</button></div>`);$('#confirm-import').onclick=async()=>{const button=$('#confirm-import');button.disabled=true;button.textContent='Parsing locally…';try{const query=new URLSearchParams({name:file.name,revision:$('#import-revision').value,authority:$('#import-authority').value});const result=await api('/api/documents?'+query,file);closeModal();await refresh(true);toast(result.duplicate?'This exact source file is already registered.':'Document preserved and evidence extracted.');await documentModal(result.document.id);}catch(e){toast(e.message,true);button.disabled=false;button.textContent='Import locally';}};}

function bindInputs(){const records=$('#include-records');if(records)records.onchange=()=>{showDocumentRecords=records.checked;render();};const input=$('#file-input');if(input)input.onchange=()=>uploadFile(input.files[0]);const dz=$('#dropzone');if(dz){dz.ondragover=e=>{e.preventDefault();dz.classList.add('drag');};dz.ondragleave=()=>dz.classList.remove('drag');dz.ondrop=e=>{e.preventDefault();dz.classList.remove('drag');if(e.dataTransfer.files.length>1){toast('Add one document at a time.',true);return;}uploadFile(e.dataTransfer.files[0]);};}for(const [id,set] of [['entity-search',v=>{search=v;entityLimit=60;}],['concept-search',v=>conceptSearch=v],['doc-search',v=>{docSearch=v;docLimit=50;}],['proposal-search',v=>{reviewSearch=v;reviewLimit=30;}]]){const el=$('#'+id);if(el)el.oninput=()=>{const pos=el.selectionStart;set(el.value);render();const next=$('#'+id);next.focus();next.setSelectionRange(pos,pos);};}}

async function action(name,el){if(await PlantExplorer.action(name,el))return;if(await operationsAction(name,el))return;const id=el.dataset.id;switch(name){

 
 case'doc-facet':docFacet=el.dataset.facet||'all';docLimit=50;render();break;
 case'review-tab':reviewTab=el.dataset.tab||'all';render();break;
 case'watchlist-toggle':{const added=ChpWatchlist.toggle(id);render();toast(added?'Pinned to Shift Watchlist.':'Removed from Shift Watchlist.');break;}
 case'quick-symptom':{eventEditor(null,el.dataset.symptom||'');break;}

 case'context-source':{const a=modelIdx(historical||state.model).assertionById.get(id);let ctxRec=a?.context_record;if(!ctxRec&&!historical&&state.lite&&a){const audit=await ensureEntityAudit(a.canonical_subject);ctxRec=audit?.context_sources?.[id];}if(!ctxRec?.provenance?.evidence)throw new Error('Context provenance not found');await source(ctxRec.provenance.evidence[+el.dataset.support]);break;}

 case'spatial-knowledge':selectedEntity=id;historical=null;location.hash='overview?equipment='+encodeURIComponent(id)+'&view=records';render();break;

 case'memory-brief':memoryRevision=state.understanding.revision;modal('Project purpose and interpretation instructions',`<p class="micro">This brief accompanies every analysis. Editing it creates a new revision; pending proposals then require re-analysis.</p><textarea id="memory-brief" maxlength="6000" class="json-editor" style="font-family:inherit">${esc(state.understanding.brief)}</textarea><div class="dialog-actions">${btn('Save project brief','memory-save-brief','','')}</div>`);break;

 case'memory-save-brief':await api('/api/understanding/update',{action:'brief',brief:$('#memory-brief').value,expected_revision:memoryRevision});closeModal();await refresh(true);toast('Project brief saved for future analyses.');break;

 case'memory-add':memoryEditor();break;

 case'memory-edit':memoryEditor(state.understanding.notes.find(n=>n.id===id));break;

 case'memory-approve':memoryEditor(state.understanding.suggestions.find(n=>n.id===id).body,id);break;

 case'memory-save':{const note={kind:$('#memory-kind').value,text:$('#memory-text').value,scope:$('#memory-scope').value.split(',').map(s=>s.trim()).filter(Boolean)};if(el.dataset.suggestion)await api('/api/understanding/decide',{id:el.dataset.suggestion,decision:'approve',note,expected_revision:memoryRevision});else await api('/api/understanding/update',{action:'note',...note,id:el.dataset.note||null,expected_revision:memoryRevision});closeModal();await refresh(true);toast('Reviewed guidance saved. It will be supplied to relevant future analyses.');break;}

 case'memory-retire':await api('/api/understanding/update',{action:'retire',id,expected_revision:state.understanding.revision});await refresh(true);toast('Note retired; earlier guidance remains in history.');break;

 case'memory-reject':await api('/api/understanding/decide',{id,decision:'reject'});await refresh(true);break;

 case'memory-source':{const n=state.understanding.suggestions.find(s=>s.id===id);await source(n.body.evidence[+el.dataset.support]);break;}

 case'memory-note-source':{const n=state.understanding.notes.find(s=>s.id===id);await source(n.source.evidence[+el.dataset.support]);break;}

 case'memory-history':{const revision=await api('/api/understanding/history?revision='+el.dataset.revision);modal('Understanding revision '+revision.revision,`<p>${esc(revision.reason)}</p><pre class="source-text">${esc(revision.brief)}</pre><h3>Reviewed notes</h3><pre class="source-text">${esc(JSON.stringify(revision.notes,null,2))}</pre>`);break;}

 case'upload':if(workspace==='demo'){toast('Return to your plant to import real documents.',true);break;}if(!$('#file-input')){modal('Add a source document',dropzone());bindInputs();}$('#file-input').click();break;

 case'go-documents':location.hash='documents';break;

 case'go-review':location.hash='review';break;

 case'document':await documentModal(id);break;

 case'evidence':await source({evidence_id:id});break;

 case'original':await downloadOriginal(id);break;

 case'prepare-analysis':{if(workspace==='demo'){await api('/api/analyze',{document_id:id});closeModal();await refresh(true);break;}const p=await api('/api/transmission?document='+id);modal('Review the analysis boundary',`<h3>${esc(p.document.name)}</h3><div class="status-line"><span>Destination</span><strong>${esc(p.provider)} / ${esc(p.model||'Model not configured')}</strong></div><p class="hash">${esc(p.base_url)}</p><div class="status-line"><span>Evidence</span><span>${p.blocks} blocks · ${p.characters.toLocaleString()} characters</span></div><div class="status-line"><span>Page images</span><span>${p.vision?p.rendered_pages+' pages included':'Not included (vision disabled)'}</span></div><div class="notice" style="margin-top:20px">${esc(p.description)}</div><p class="micro">The model makes discovery and proposal calls for each block. Large documents can consume substantial API tokens. Nothing is committed until you review and accept.</p><div class="dialog-actions">${btn('AI connection','go-settings','','secondary')}${btn('Send for AI analysis','analyze',`data-id="${id}"`,'')}</div>`);break;}

 case'go-settings':closeModal();location.hash='settings';break;

 case'analyze':await api('/api/analyze',{document_id:id});closeModal();await refresh(true);toast('Analysis queued. You can continue using the application.');break;

 case'demo-next':await api('/api/demo/next',{});location.hash='review';await refresh(true);break;

 case'select-proposal':selectedProposal=id;render();break;
 case'more-documents':docLimit+=60;render();break;
 case'more-proposals':reviewLimit+=50;render();break;
 case'more-history':historyLimit+=60;render();break;
 case'more-entities':entityLimit+=80;render();break;

 case'open-proposal':selectedProposal=id;closeModal();location.hash='review';render();break;

 case'op-source':{const p=stateIdx().proposalById.get(selectedProposal);await source(p.body.operations[+el.dataset.index].evidence[+el.dataset.support]);break;}

 case'fact-source':{const a=modelIdx(historical||state.model).assertionById.get(id)||modelIdx(state.model).assertionById.get(id);if(typeof PlantScene!=='undefined'&&PlantScene.openInlineSource&&document.querySelector('.ps-root')&&!document.getElementById('dialog')?.open&&el.dataset.modal!=='1'){await PlantScene.openInlineSource(a.evidence[+el.dataset.support],a);break;}await source(a.evidence[+el.dataset.support],a);break;}

 case'entity-source':{const e=modelIdx(historical||state.model).entityById.get(id);let prov=e?.provenance;if(!prov&&!historical&&state.lite){const audit=await ensureEntityAudit(id);prov=audit?.provenance;if(e&&prov)e.provenance=prov;}if(!prov?.evidence?.length)throw new Error('Identity evidence not found');await source(prov.evidence[0]);break;}

 case'concept-source':{const o=state.model.ontology.find(x=>x.key===id);let prov=o?.provenance;if(!prov&&state.lite){const res=await api('/api/concept-provenance?key='+encodeURIComponent(id));prov=res.provenance;if(o)o.provenance=prov;}if(!prov?.evidence?.length)throw new Error('Concept evidence not found');await source(prov.evidence[0]);break;}

 case'old-fact':{let a=modelIdx(state.model).assertionById.get(id);if(!a&&state.lite){a=await api('/api/assertion?id='+encodeURIComponent(id));}if(!a)throw new Error('Earlier assertion not found');modal('Earlier interpretation',`<h3>${esc(label(a.canonical_subject))}</h3>${factRow(a,state.model)}`);break;}

 case'accept':{el.disabled=true;const result=await api('/api/proposals/accept',{id});await refresh(true);toast('Knowledge committed as version '+result.version+'. Earlier evidence is retained.');break;}

 case'reject':await api('/api/proposals/reject',{id});await refresh(true);toast('Proposal rejected. Source evidence and proposal history are retained.');break;

 case'edit-proposal':{const p=stateIdx().proposalById.get(selectedProposal);modal('Edit structured proposal',`<div class="notice">Edits are audited. The validator runs again before acceptance. Remove or correct dependent operations together.</div><textarea class="json-editor" id="patch-json" spellcheck="false" aria-label="Proposal JSON">${esc(JSON.stringify(p.body,null,2))}</textarea><div class="form-row" style="margin-top:20px"><label for="correction-lesson">What should the AI remember from this correction? (optional)</label><textarea id="correction-lesson" maxlength="1200" style="width:100%" placeholder="State a reusable lesson, rather than only the corrected fact."></textarea><p class="micro">Saved for separate review under Project understanding. Accept this plant update before approving the lesson.</p></div><div class="form-row"><label for="correction-scope">Lesson scope (comma-separated; blank applies to all documents)</label><input id="correction-scope" placeholder="e.g. BC-04, protection logic"></div><div id="edit-errors"></div><div class="dialog-actions">${btn('Validate and save','save-proposal',`data-id="${p.id}"`,'')}</div>`);break;}

 case'save-proposal':{let body;try{body=JSON.parse($('#patch-json').value);}catch{throw new Error('The edited proposal is not valid JSON.');}const text=$('#correction-lesson').value.trim();const lesson=text?{kind:'lesson',text,scope:$('#correction-scope').value.split(',').map(s=>s.trim()).filter(Boolean)}:null;const result=await api('/api/proposals/edit',{id,body,lesson});closeModal();await refresh(true);toast(result.errors.length?'Edits saved; validation still needs attention.':'Edits saved and validated.',!!result.errors.length);break;}

 case'run-audit':{const steps=await api('/api/run/'+id);modal('Analysis record',`<p class="micro">Discovery and proposal inputs and model outputs. Images are identified by their immutable render hashes. No API keys are included.</p>${steps.map(s=>`<details class="notice"><summary>${esc(s.stage)} · ${fmt(s.created)}</summary><h3 style="margin-top:18px">Request</h3><pre class="source-text">${esc(JSON.stringify(JSON.parse(s.request),null,2))}</pre><h3>Response</h3><pre class="source-text">${esc(JSON.stringify(JSON.parse(s.response),null,2))}</pre></details>`).join('')||'<p>No completed analysis steps.</p>'}`);break;}

 case'select-entity':selectedEntity=id;render();break;

 case'history-model':historical=await api('/api/model?version='+el.dataset.version);selectedEntity='';location.hash='knowledge';render();break;

 case'current-model':historical=null;selectedEntity='';render();break;

 case'backup':toast('Preparing a consistent workspace backup…');await download('/api/backup','chp-'+workspace+'-backup.zip');toast('Backup downloaded.');break;

 }}

 document.addEventListener('click',async e=>{const el=e.target.closest('[data-action]');if(!el||el.disabled)return;try{await action(el.dataset.action,el);}catch(err){toast(err.message,true);if(el.isConnected)el.disabled=false;}});

 document.addEventListener('keydown',e=>{const el=e.target.closest('g[data-action],path[data-action]');if(el&&['Enter',' '].includes(e.key)){e.preventDefault();el.dispatchEvent(new MouseEvent('click',{bubbles:true}));}});

 $('#close-dialog').onclick=closeModal;

 $('#export').onclick=async()=>{try{await download('/api/export','chp-'+workspace+'-knowledge.json');}catch(e){toast(e.message,true);}};

 $('#switch-workspace').onclick=async()=>{if(busy)return;busy=true;try{workspace=workspace==='plant'?'demo':'plant';historical=null;sourceResults=null;networkResult=null;migrationResult=null;eventFilter='';selectedEntity='';selectedProposal='';search='';conceptSearch='';closeModal();location.hash='overview';await refresh(true);}catch(e){toast(e.message,true);}finally{busy=false;}};

 let lastMajorHashKey='';
window.addEventListener('hashchange',()=>{const more=$('#topbar-more');if(more)more.open=false;
  const savedY=window.scrollY;
  const qp=new URLSearchParams(location.hash.split('?')[1]||'');
  const majorKey=[route(),qp.get('area')||'',qp.get('equipment')||'',qp.get('view')||'',qp.get('scene')||''].join('|');
  const sameScene=majorKey===lastMajorHashKey;
  lastMajorHashKey=majorKey;
  render();
  if(sameScene)window.scrollTo({top:savedY,behavior:'instant'});
  else window.scrollTo(0,0);
});

 function closeClient(){if(!token)return;try{fetch('/api/client/close',{method:'POST',headers:{'X-CHP-Token':token,'Content-Type':'application/json'},body:JSON.stringify({client_id:clientId}),keepalive:true});}catch{}}

 window.addEventListener('pagehide',closeClient);

 async function startClientLease(){

  const res=await fetch('/api/client/lease',{method:'POST',headers:{'X-CHP-Token':token,'Content-Type':'application/json'},body:JSON.stringify({client_id:clientId})});

  if(!res.ok)throw new Error('Could not attach this window to the local server.');

  const reader=res.body?.getReader();if(!reader)return;

  (async()=>{try{while(!(await reader.read()).done){}}catch{}})();

 }

 
// === GLOBAL COMMAND PALETTE (⌘K / Ctrl+K) & THEME TOGGLE ===
let cmdSelectedIdx = 0, cmdItems = [];
function openCmdPalette() {
  const dlg = $('#cmd-palette'); if (!dlg) return;
  if (!dlg.open) dlg.showModal();
  const inp = $('#cmd-input');
  if (inp) { inp.value = ''; inp.focus(); renderCmdResults(''); }
}
function closeCmdPalette() { const dlg = $('#cmd-palette'); if (dlg?.open) dlg.close(); }
function renderCmdResults(raw) {
  const box = $('#cmd-results'); if (!box || !state) return;
  const q = String(raw || '').trim();
  const p = (typeof PlantExplorer !== 'undefined' && PlantExplorer.projection) ? PlantExplorer.projection() : PlantExplorerModel.build(state.model);
  cmdItems = [];
  const groups = [];

  if (q.toLowerCase().startsWith('c:')) {
    const conflicts = state.model.conflicts || [];
    groups.push({
      title: `Unresolved Conflicts (${conflicts.length})`,
      rows: conflicts.slice(0, 20).map(c => ({
        title: label(c.subject, state.model),
        sub: String(c.predicate || '').replaceAll('_', ' '),
        tag: 'Conflict',
        run: () => { selectedEntity = c.subject; location.hash = 'overview?equipment=' + encodeURIComponent(c.subject) + '&wb=1'; }
      }))
    });
  } else if (q.toLowerCase().startsWith('t:')) {
    const sub = q.slice(2).trim();
    const hits = (sub ? PlantExplorerModel.searchEntities(p, sub) : currentEntities(state.model)).slice(0, 14);
    groups.push({
      title: 'Trace Downstream Network',
      rows: hits.map(e => ({
        title: e.label,
        sub: PlantExplorerModel.commonName(p, e.id) || 'Run downstream material trace',
        tag: 'Trace ⇄',
        run: () => { selectedEntity = e.id; location.hash = 'networks'; runNetworkTrace({ equipment: e.id, network: 'material', direction: 'downstream', condition: '', follow_all: '1' }); }
      }))
    });
  } else if (q.toLowerCase().startsWith('d:')) {
    const sub = q.slice(2).trim().toLowerCase();
    const docs = state.documents.filter(d => !sub || (d.name + ' ' + (d.authority || '')).toLowerCase().includes(sub)).slice(0, 16);
    groups.push({
      title: 'Source Documents (270 Originals)',
      rows: docs.map(d => ({
        title: d.name,
        sub: (d.authority || 'Unclassified') + ' · ' + d.evidence_count + ' blocks',
        tag: 'PDF',
        run: () => { documentModal(d.id); }
      }))
    });
  } else if (q.toLowerCase().startsWith('l:')) {
    const sub = q.slice(2).trim();
    const hits = (sub ? PlantExplorerModel.searchEntities(p, sub) : currentEntities(state.model)).slice(0, 12);
    groups.push({
      title: 'Log Shift Observation / Breakdown',
      rows: hits.map(e => ({
        title: e.label,
        sub: 'Open shift log entry pre-filled for this equipment',
        tag: 'Log ＋',
        run: () => { selectedEntity = e.id; eventEditor(); }
      }))
    });
  } else {
    if (q) {
      const hits = PlantExplorerModel.searchEntities(p, q).slice(0, 12);
      if (hits.length) {
        groups.push({
          title: 'Equipment & Assemblies',
          rows: hits.map(e => ({
            title: e.label,
            sub: PlantExplorerModel.commonName(p, e.id) || (p.classes.get(e.id) || []).join(', ') || 'Plant entity',
            tag: 'Schematic ↗',
            run: () => { selectedEntity = e.id; location.hash = 'overview?equipment=' + encodeURIComponent(e.id); }
          }))
        });
      }
      const docs = state.documents.filter(d => (d.name + ' ' + (d.authority || '')).toLowerCase().includes(q.toLowerCase())).slice(0, 6);
      if (docs.length) {
        groups.push({
          title: 'Documents',
          rows: docs.map(d => ({
            title: d.name,
            sub: d.authority || 'Source document',
            tag: 'Doc',
            run: () => { documentModal(d.id); }
          }))
        });
      }
    }
    const navShortcuts = [
      ['Plant Atlas (2.5D · 3D)', 'Whole plant interactive schematic', 'overview'],
      ['Flow & Network Tracer', 'Multi-hop coal, drive, power & control tracer', 'networks'],
      ['Document & Drawing Vault', 'Browse 270 originals by category', 'documents'],
      ['Evidence Full-Text Search', 'Search extracted text across all PDFs', 'sources'],
      ['Shift Desk & Watchlist', 'Pinned units, quick shift log & open issues', 'desk'],
      ['Review Queue', 'Pending & historical knowledge proposals', 'review'],
      ['Model & Unresolved Conflicts', 'Entity relationship graph & conflict list', 'knowledge'],
      ['Ontology Definitions', 'Browse 1,147 engineering concepts', 'ontology'],
      ['Data Health Audit', 'Missing context, network & unit checks', 'migration'],
      ['Version History & Backup', 'Inspect committed versions & export backup', 'history'],
      ['AI Brief & Backends', 'Interpretation guidance & model settings', 'settings']
    ].filter(([t, s]) => !q || (t + ' ' + s).toLowerCase().includes(q.toLowerCase()));
    if (navShortcuts.length) {
      groups.push({
        title: q ? 'Workspaces' : 'Quick Jump',
        rows: navShortcuts.map(([t, s, r]) => ({
          title: t, sub: s, tag: '#' + r,
          run: () => { if (r === 'migration') { api('/api/migration').then(m => { migrationResult = m; location.hash = 'migration'; render(); }); } else { location.hash = r; } }
        }))
      });
    }
  }

  let html = '';
  for (const g of groups) {
    if (!g.rows.length) continue;
    html += `<div class="cmd-group">${esc(g.title)}</div>`;
    for (const row of g.rows) {
      const idx = cmdItems.length;
      cmdItems.push(row);
      html += `<button type="button" class="cmd-row ${idx === 0 ? 'is-selected' : ''}" data-cmd-idx="${idx}"><div><strong>${esc(row.title)}</strong><small>${esc(row.sub)}</small></div><span class="cmd-tag">${esc(row.tag)}</span></button>`;
    }
  }
  cmdSelectedIdx = 0;
  box.innerHTML = html || '<div class="card-body muted">No matching equipment, document, or workspace.</div>';
}

$('#open-cmd')?.addEventListener('click', openCmdPalette);
$('#close-cmd')?.addEventListener('click', closeCmdPalette);
$('#cmd-palette')?.addEventListener('click', e => { if (e.target === $('#cmd-palette')) closeCmdPalette(); });
$('#cmd-input')?.addEventListener('input', e => renderCmdResults(e.target.value));
$('#cmd-input')?.addEventListener('keydown', e => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    if (!cmdItems.length) return;
    cmdSelectedIdx = (cmdSelectedIdx + (e.key === 'ArrowDown' ? 1 : -1) + cmdItems.length) % cmdItems.length;
    document.querySelectorAll('#cmd-results .cmd-row').forEach((el, i) => {
      el.classList.toggle('is-selected', i === cmdSelectedIdx);
      if (i === cmdSelectedIdx) el.scrollIntoView({ block: 'nearest' });
    });
  } else if (e.key === 'Enter') {
    e.preventDefault();
    const item = cmdItems[cmdSelectedIdx];
    if (item) { closeCmdPalette(); item.run(); }
  } else if (e.key === 'Escape') {
    closeCmdPalette();
  }
});
$('#cmd-results')?.addEventListener('click', e => {
  const row = e.target.closest('[data-cmd-idx]');
  if (!row) return;
  const item = cmdItems[Number(row.dataset.cmdIdx)];
  if (item) { closeCmdPalette(); item.run(); }
});
document.addEventListener('keydown', e => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    if ($('#cmd-palette')?.open) closeCmdPalette();
    else openCmdPalette();
  }
});
$('#theme-toggle')?.addEventListener('click', () => {
  const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
  applyTheme(next);
  if (typeof window.__redraw3D === 'function') window.__redraw3D();
  toast(next === 'dark' ? 'Control-Room Dark Mode enabled.' : 'Daylight Engineering Mode enabled.');
});

function scheduleIdleWarmup(){
  const warm=()=>{try{if(state&&typeof PlantExplorer!=='undefined'&&PlantExplorer.projection){const p=PlantExplorer.projection();void p.searchAliases;}}catch{}};
  if(typeof requestIdleCallback==='function')requestIdleCallback(warm,{timeout:1500});
  else setTimeout(warm,120);
}

async function init(){
  try{
    const pf=(typeof window!=='undefined'&&window.__chpPrefetch&&window.__chpPrefetch.workspace===workspace)?window.__chpPrefetch:null;
    if(pf)window.__chpPrefetch=null;
    const bootPromise=pf?pf.bootstrap:api('/api/bootstrap');
    const statePromise=pf?pf.state:api('/api/state?view=lite');
    const leasePromise=bootPromise.then(boot=>{
      token=boot.token;settings=boot.settings;
      return startClientLease().catch(()=>{});
    });
    const rawState=await statePromise;
    await bootPromise;
    applyState(rawState,true);
    scheduleIdleWarmup();
    void leasePromise;
    setInterval(()=>poll().catch(()=>{}),2000);
  }catch(err){
    $('#main').innerHTML=empty('The local server is not available','Start the application using start.bat or start.sh, then open http://127.0.0.1:8765.');
    toast(err.message,true);
  }
}

 init();
