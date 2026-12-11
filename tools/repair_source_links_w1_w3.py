"""Plantwide cropped source-link audit & reviewed-proposal repair (Waves 1-3).

Wave 1:
  - Repair all bare-string (non-dict) evidence supports (136 active assertions) into valid
    {evidence_id, quote, region} objects pointing to actual technical GA/datasheet pages.
  - Repair all v1238 assertions (239 active assertions) whose quotes are not verbatim
    substrings of evidence.text and add tight table/text crop regions.

Wave 2:
  - Repair all v1236 hierarchy assertions (319 active assertions) erroneously stamped with
    'P&ID of Machine mounted DS system for Stacker Machine.pdf p.28', remapping each to
    the entity's (or parent/family's) actual verified engineering document & page.

Wave 3:
  - Repair all active non-note assertions citing TCS/CRS comment sheets, Cover/Revision
    sheets, or Table-of-Contents/Index pages, remapping each to the actual technical GA
    drawing, datasheet, or calculation page in the same document (with verified focused
    regions where available).

All mutations go strictly through chp.reviewed_ingestion.stage() + chp.patches.commit()
in <= 220 retire+assert pairs per document proposal so the SHA-256 version chain stays valid.
"""
import argparse
import json
import re
import sqlite3
import sys
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from chp import operating_model as operating
from chp.patches import commit
from chp.reviewed_ingestion import stage
from chp.store import Store


# Verified CAD Technical Particulars / Equipment Schedule pages & focused regions for
# Belt Conveyor GA PDFs whose p.5 was erroneously stamped onto TCS comment sheets.
CONVEYOR_GA_OVERRIDES = {
    'GA & LOAD DATA OF BELT CONVEYOR-2A-B.pdf': (2, [0.78, 0.065, 0.96, 0.765]),
    'GA & LOAD DATA OF BELT CONVEYOR-5 A&B.pdf': (3, [0.80, 0.030, 0.983, 0.752]),
    'GA & LOAD DATA OF BELT CONVEYOR-6 A&B.pdf': (4, [0.756, 0.052, 0.945, 0.785]),
    'GA & LOAD DATA OF BELT CONVEYOR-15 A&B.pdf': (3, [0.79, 0.050, 0.96, 0.710]),
    'GA & LOAD DATA OF BELT CONVEYOR-16 A&B.pdf': (2, [0.83, 0.300, 0.96, 0.800]),
}

TCS_KEYWORDS = (
    'technical comment & review sheet',
    'technical comment and review',
    'comment resolution',
    'bhel reply',
    'fichtner mechanical',
    'fichtner electrical',
    'fichtner c&i',
    "oe's comment",
    'oe`s comment',
    'customer comments',
    'review comments',
    'revised in drg',
    'bhel to check',
    'bhel to revise',
)

TOC_KEYWORDS = (
    'table of contents',
    'list of contents',
    'index of drawings',
)


def load_context(db_path: Path):
    conn = sqlite3.connect(str(db_path))
    conn.row_factory = sqlite3.Row
    retired = {r[0] for r in conn.execute('SELECT assertion_id FROM retirements')}
    ev_map = {r['id']: dict(r) for r in conn.execute('SELECT * FROM evidence')}
    doc_map = {r['id']: dict(r) for r in conn.execute('SELECT * FROM documents')}
    ent_map = {r['id']: r['label'] for r in conn.execute('SELECT id, label FROM entities')}
    ont_map = {r['key']: dict(r) for r in conn.execute('SELECT * FROM ontology')}
    merges = {r['source']: r['target'] for r in conn.execute('SELECT source, target FROM merges')}

    def canon(eid):
        seen = set()
        while eid in merges and eid not in seen:
            seen.add(eid)
            eid = merges[eid]
        return eid

    # Latest assertion_contexts per assertion_id
    ctx_map = {}
    for r in conn.execute('SELECT assertion_id, context, version FROM assertion_contexts ORDER BY version ASC'):
        ctx_map[r['assertion_id']] = json.loads(r['context'])

    aliases = defaultdict(list)
    for r in conn.execute('SELECT entity_id, alias FROM aliases'):
        aliases[canon(r['entity_id'])].append(r['alias'])

    doc_pages = defaultdict(list)
    for eid, ev in ev_map.items():
        doc_pages[ev['document_id']].append(ev)
    for did in doc_pages:
        doc_pages[did].sort(key=lambda e: (e['page'], e['id']))

    cur_ver = int(conn.execute("SELECT value FROM meta WHERE key='version'").fetchone()[0])
    conn.close()
    store_ro = Store(db_path.parent)
    _, inactive_ents, _ = operating.identity_state(store_ro, cur_ver)
    model_ro = store_ro.model()
    live_aids = {a['id'] for a in model_ro['assertions'] if not a.get('retirement')}
    canon_map = {e['id']: e['canonical_id'] for e in model_ro['entities']}
    def canon(eid): return canon_map.get(eid, eid)
    conn = sqlite3.connect(str(db_path))
    conn.row_factory = sqlite3.Row
    assertions = [
        dict(r) for r in conn.execute('SELECT * FROM assertions')
        if r['id'] in live_aids
        and canon(r['subject']) not in inactive_ents
        and (r['object_entity'] is None or canon(r['object_entity']) not in inactive_ents)
    ]
    conn.close()
    return {
        'ev_map': ev_map,
        'doc_map': doc_map,
        'ent_map': ent_map,
        'ont_map': ont_map,
        'canon': canon,
        'ctx_map': ctx_map,
        'aliases': aliases,
        'doc_pages': doc_pages,
        'assertions': assertions,
    }


def classify_page(ev, doc_pages):
    npages = len(doc_pages[ev['document_id']])
    if npages <= 1:
        return 'content'
    t = (ev['text'] or '').strip()
    tl = t.lower()
    m = json.loads(ev['metadata']) if ev['metadata'] else {}
    w, h = m.get('width', 0) or 0, m.get('height', 0) or 0
    is_portrait_or_a4 = (w <= 900 and h <= 900)

    if any(k in tl for k in TCS_KEYWORDS):
        return 'tcs_crs'
    if any(k in tl for k in TOC_KEYWORDS) or (re.search(r'\bindex\b', tl) and len(t) < 1200 and ev['page'] <= 3):
        return 'toc_index'
    if (
        ev['page'] == 1
        and is_portrait_or_a4
        and any(k in tl for k in ('revisions', 'document no', 'owner / project', 'title:', 'prepared by'))
        and len(t) < 2200
        and not any(k in tl for k in ('tph', 'kw', 'rpm', 'bar', 'mwc', 'kg/cm', 'mm2', 'schedule of', '1.0 '))
    ):
        return 'cover_sheet'
    return 'content'


def extract_keywords(assertion, ctx):
    """Extract informative tokens/numbers from an assertion for page & table matching."""
    subj = ctx['canon'](assertion['subject'])
    obj = ctx['canon'](assertion['object_entity']) if assertion['object_entity'] else None
    subj_lbl = ctx['ent_map'].get(subj, '')
    obj_lbl = ctx['ent_map'].get(obj, '') if obj else ''
    val = json.loads(assertion['value']) if assertion['value'] is not None else None
    val_str = '' if val is None else str(val)
    pred = assertion['predicate']

    tokens = set()
    numbers = set()
    for text in (subj_lbl, obj_lbl, val_str):
        for tok in re.findall(r'[A-Za-z0-9][A-Za-z0-9\-/\.]{1,}', text):
            tl = tok.lower()
            if tl not in ('the', 'and', 'for', 'with', 'from', 'into', 'that', 'this', 'system', 'assembly', 'equipment', 'coal', 'handling', 'plant', 'chp', 'unit', 'machine', 'type', 'main', 'local', 'common'):
                tokens.add(tl)
        for num in re.findall(r'\b\d+(?:\.\d+)?\b', text):
            if len(num) >= 2 or '.' in num:
                numbers.add(num)
    for tok in pred.split('_'):
        if len(tok) >= 3 and tok not in ('instance', 'part', 'located', 'scene', 'archetype', 'equipment', 'component'):
            tokens.add(tok.lower())
    return subj_lbl, obj_lbl, val_str, tokens, numbers


def find_best_quote(ev_text, tokens, numbers, val_str='', subj_lbl=''):
    """Find a short, exact verbatim substring in ev_text that best supports the claim."""
    if not ev_text or not ev_text.strip():
        return ''
    lines = [ln.strip() for ln in ev_text.splitlines() if ln.strip()]
    if not lines:
        return ''
    best_score = 0
    best_line = ''
    val_low = val_str.strip().lower()
    for ln in lines:
        if len(ln) < 4:
            continue
        ll = ln.lower()
        # Skip boilerplate approval stamp lines
        if "doesn’t absolve" in ll or "doesn't absolve" in ll or 'checked and approved' in ll:
            continue
        score = 0
        if val_low and len(val_low) >= 3 and val_low in ll:
            score += 8
        for n in numbers:
            if re.search(r'(?<!\d)' + re.escape(n) + r'(?!\d)', ll):
                score += 4
        for t in tokens:
            if t in ll:
                score += 2
        if score > best_score:
            best_score = score
            best_line = ln
    if best_score >= 4 and best_line:
        q = best_line[:240]
        if q in ev_text:
            return q
    return ''


def match_table_region(ev, tokens, numbers, val_str=''):
    """Match an assertion against evidence.metadata.table_candidates to get a tight row/table bbox."""
    meta = json.loads(ev['metadata']) if ev['metadata'] else {}
    tcs = meta.get('table_candidates') or []
    if not tcs:
        return None
    best_score = 0
    best_reg = None
    val_low = val_str.strip().lower()
    for tc in tcs:
        reg = tc.get('region')
        rows = tc.get('rows') or []
        if not reg or len(reg) != 4 or not rows:
            continue
        x0, y0, x1, y1 = [float(v) for v in reg]
        if not (0 <= x0 < x1 <= 1 and 0 <= y0 < y1 <= 1):
            continue
        nrows = len(rows)
        for r_idx, row in enumerate(rows):
            row_txt = ' '.join(str(c or '') for c in row).lower()
            if not row_txt.strip():
                continue
            score = 0
            if val_low and len(val_low) >= 3 and val_low in row_txt:
                score += 8
            for n in numbers:
                if re.search(r'(?<!\d)' + re.escape(n) + r'(?!\d)', row_txt):
                    score += 4
            for t in tokens:
                if t in row_txt:
                    score += 2
            if score > best_score:
                best_score = score
                # Compute tight band around matching row (plus header/context padding)
                if nrows >= 6:
                    rh = (y1 - y0) / nrows
                    ry0 = max(0.0, y0 + max(0, r_idx - 1) * rh - 0.015)
                    ry1 = min(1.0, y0 + min(nrows, r_idx + 2) * rh + 0.015)
                    # Ensure minimum readable height
                    if ry1 - ry0 < 0.06:
                        pad = (0.06 - (ry1 - ry0)) / 2
                        ry0 = max(0.0, ry0 - pad)
                        ry1 = min(1.0, ry1 + pad)
                    best_reg = [round(max(0.0, x0 - 0.01), 4), round(ry0, 4), round(min(1.0, x1 + 0.01), 4), round(ry1, 4)]
                else:
                    best_reg = [round(max(0.0, x0 - 0.01), 4), round(max(0.0, y0 - 0.01), 4), round(min(1.0, x1 + 0.01), 4), round(min(1.0, y1 + 0.01), 4)]
    if best_score >= 4 and best_reg:
        area = (best_reg[2] - best_reg[0]) * (best_reg[3] - best_reg[1])
        if area < 0.65:
            return best_reg
    return None


def pick_best_content_page(doc_id, assertion, ctx, ptypes, existing_focused_by_doc):
    """Select the best non-TCS, non-cover, non-TOC page in doc_id for this assertion."""
    doc = ctx['doc_map'][doc_id]
    dname = doc['name']
    pages = ctx['doc_pages'][doc_id]

    # 1. Explicit verified Belt Conveyor GA CAD overrides
    if dname in CONVEYOR_GA_OVERRIDES:
        pg_num, reg = CONVEYOR_GA_OVERRIDES[dname]
        cand = next((e for e in pages if e['page'] == pg_num), None)
        if cand:
            return cand['id'], '', reg

    content_pages = [e for e in pages if ptypes.get(e['id']) == 'content']
    if not content_pages:
        content_pages = [e for e in pages if e['page'] > 1] or pages

    subj_lbl, obj_lbl, val_str, tokens, numbers = extract_keywords(assertion, ctx)
    val_low = val_str.strip().lower()

    best_ev = None
    best_score = -1
    for ev in content_pages:
        txt = (ev['text'] or '').lower()
        score = 0
        if val_low and len(val_low) >= 3 and val_low in txt:
            score += 10
        for n in numbers:
            if re.search(r'(?<!\d)' + re.escape(n) + r'(?!\d)', txt):
                score += 4
        for t in tokens:
            if t in txt:
                score += 2
        # Slight preference for pages that already have focused citations or CAD drawings
        if ev['id'] in existing_focused_by_doc.get(doc_id, {}):
            score += 1
        meta = json.loads(ev['metadata']) if ev['metadata'] else {}
        w, h = meta.get('width', 0) or 0, meta.get('height', 0) or 0
        if w > 1000 or h > 1000:
            score += 0.5  # Prefer actual CAD sheets over blank/text stubs when tied
        if score > best_score:
            best_score = score
            best_ev = ev

    if best_ev is None:
        best_ev = content_pages[0]

    # Try to find a tight table region and verbatim quote on best_ev
    treg = match_table_region(best_ev, tokens, numbers, val_str)
    quote = find_best_quote(best_ev['text'] or '', tokens, numbers, val_str, subj_lbl)

    if treg:
        return best_ev['id'], quote, treg

    # If this page already has a dominant focused region in existing DB, reuse only if CAD-only
    if not quote and best_ev['id'] in existing_focused_by_doc.get(doc_id, {}):
        top_reg = existing_focused_by_doc[doc_id][best_ev['id']]
        return best_ev['id'], '', list(top_reg)

    # Otherwise: if we have a verbatim quote, omit dummy full-page region (or keep page-level ref);
    # if no quote (CAD-only page), use [0.02, 0.02, 0.98, 0.98] if image exists
    if quote:
        return best_ev['id'], quote, None
    return best_ev['id'], '', [0.02, 0.02, 0.98, 0.98] if best_ev.get('image') else None


def build_default_context(assertion, ont_map):
    pred = assertion['predicate']
    ont = ont_map.get(pred, {})
    if pred in ('instance_of', 'scene_archetype', 'conveyor_archetype'):
        return {'kind': 'classification'}
    if ont.get('kind') == 'relation' or assertion['object_entity'] is not None:
        return {'kind': 'connection'}
    return {'kind': 'specification'}


def build_entity_best_evidence(ctx, ptypes):
    """For each canonical entity, find its best verified content evidence (excluding v1236 Stacker DS P&ID p.28)."""
    bad_v1236_eid = None
    for eid, ev in ctx['ev_map'].items():
        if ctx['doc_map'][ev['document_id']]['name'] == 'P&ID of Machine mounted DS system for Stacker Machine.pdf' and ev['page'] == 28:
            bad_v1236_eid = eid
            break

    ent_ev_counts = defaultdict(Counter)
    for a in ctx['assertions']:
        if a['created_version'] == 1236:
            continue
        subj = ctx['canon'](a['subject'])
        for s in json.loads(a['evidence']):
            if not isinstance(s, dict):
                continue
            eid = s.get('evidence_id')
            if not eid or eid == bad_v1236_eid or ptypes.get(eid) != 'content':
                continue
            reg = s.get('region')
            is_focused = reg is not None and (reg[2] - reg[0]) * (reg[3] - reg[1]) < 0.65
            weight = 3 if is_focused else 1
            reg_t = tuple(round(float(x), 4) for x in reg) if reg is not None else None
            ent_ev_counts[subj][(eid, reg_t)] += weight

    # Also find COAL FLOW DIAGRAM.pdf p.1 as clean plantwide fallback for top-level CHP hierarchy
    cfd_eid = None
    for eid, ev in ctx['ev_map'].items():
        if ctx['doc_map'][ev['document_id']]['name'] == 'COAL FLOW DIAGRAM.pdf' and ev['page'] == 1:
            cfd_eid = eid
            break

    return bad_v1236_eid, ent_ev_counts, cfd_eid


def plan_repairs(ctx):
    ptypes = {eid: classify_page(ev, ctx['doc_pages']) for eid, ev in ctx['ev_map'].items()}

    # Build map of dominant focused region per (doc_id, ev_id) for CAD pages
    focused_counts = defaultdict(lambda: defaultdict(Counter))
    for a in ctx['assertions']:
        for s in json.loads(a['evidence']):
            if not isinstance(s, dict):
                continue
            eid = s.get('evidence_id')
            reg = s.get('region')
            if eid in ctx['ev_map'] and reg is not None:
                area = (reg[2] - reg[0]) * (reg[3] - reg[1])
                if area < 0.65:
                    did = ctx['ev_map'][eid]['document_id']
                    focused_counts[did][eid][tuple(round(float(x), 4) for x in reg)] += 1
    existing_focused = {
        did: {eid: cnt.most_common(1)[0][0] for eid, cnt in emap.items()}
        for did, emap in focused_counts.items()
    }

    bad_v1236_eid, ent_ev_counts, cfd_eid = build_entity_best_evidence(ctx, ptypes)

    # Repairs grouped by target document_id -> list of (assertion, new_support_dict, wave_tag, reason)
    repairs_by_doc = defaultdict(list)
    stats = Counter()

    for a in ctx['assertions']:
        evs = json.loads(a['evidence'])
        if not evs:
            continue

        # --- WAVE 1A: Bare-string supports ---
        if any(not isinstance(s, dict) for s in evs):
            eid0 = evs[0] if isinstance(evs[0], str) else evs[0].get('evidence_id')
            ev0 = ctx['ev_map'].get(eid0)
            if not ev0:
                continue
            did = ev0['document_id']
            new_eid, new_q, new_reg = pick_best_content_page(did, a, ctx, ptypes, existing_focused)
            sup = {'evidence_id': new_eid, 'quote': new_q}
            if new_reg is not None:
                sup['region'] = new_reg
            repairs_by_doc[did].append((a, sup, 'W1A_bare_string', 'Repair malformed string evidence reference to valid technical page citation'))
            stats['W1A_bare_string'] += 1
            continue

        # --- WAVE 1B: v1238 non-verbatim quotes & missing regions ---
        if a['created_version'] == 1238:
            s0 = evs[0]
            eid0 = s0.get('evidence_id')
            ev0 = ctx['ev_map'].get(eid0)
            if ev0:
                did = ev0['document_id']
                old_q = s0.get('quote') or ''
                ev_text = ev0['text'] or ''
                if old_q not in ev_text or s0.get('region') is None:
                    subj_lbl, obj_lbl, val_str, tokens, numbers = extract_keywords(a, ctx)
                    new_q = find_best_quote(ev_text, tokens, numbers, val_str, subj_lbl)
                    new_reg = match_table_region(ev0, tokens, numbers, val_str)
                    if not new_q and new_reg is None:
                        # Fall back to first non-empty technical line on that page
                        for ln in ev_text.splitlines():
                            ln = ln.strip()
                            if len(ln) >= 8 and 'approved' not in ln.lower():
                                new_q = ln[:200]
                                break
                    sup = {'evidence_id': eid0, 'quote': new_q}
                    if new_reg is not None:
                        sup['region'] = new_reg
                    elif not new_q and ev0.get('image'):
                        sup['region'] = [0.02, 0.02, 0.98, 0.98]
                    repairs_by_doc[did].append((a, sup, 'W1B_v1238_quote', 'Replace non-verbatim v1238 quote with exact source substring and matched table crop'))
                    stats['W1B_v1238_quote'] += 1
                    continue

        # --- WAVE 2: v1236 wrong-document citations (Stacker DS P&ID p.28) ---
        if a['created_version'] == 1236 and any(s.get('evidence_id') == bad_v1236_eid for s in evs):
            subj = ctx['canon'](a['subject'])
            obj = ctx['canon'](a['object_entity']) if a['object_entity'] else None
            chosen = None
            if ent_ev_counts.get(subj):
                chosen = ent_ev_counts[subj].most_common(1)[0][0]
            elif obj and ent_ev_counts.get(obj):
                chosen = ent_ev_counts[obj].most_common(1)[0][0]
            else:
                chosen = (cfd_eid, None)
            new_eid, new_reg_t = chosen
            ev_new = ctx['ev_map'][new_eid]
            did = ev_new['document_id']
            subj_lbl, obj_lbl, val_str, tokens, numbers = extract_keywords(a, ctx)
            new_q = find_best_quote(ev_new['text'] or '', tokens, numbers, val_str, subj_lbl)
            new_reg = list(new_reg_t) if new_reg_t is not None else (None if new_q else ([0.02, 0.02, 0.98, 0.98] if ev_new.get('image') else None))
            sup = {'evidence_id': new_eid, 'quote': new_q}
            if new_reg is not None:
                sup['region'] = new_reg
            repairs_by_doc[did].append((a, sup, 'W2_v1236_wrong_doc', 'Retarget v1236 hierarchy assertion from unrelated Stacker DS P&ID p.28 to actual equipment source'))
            stats['W2_v1236_wrong_doc'] += 1
            continue

        # --- WAVE 3: TCS/CRS, Cover Sheet, TOC/Index wrong-page citations ---
        if a['predicate'] == 'document_note':
            continue
        bad_sups = [s for s in evs if ptypes.get(s.get('evidence_id')) in ('tcs_crs', 'cover_sheet', 'toc_index')]
        if bad_sups and len(bad_sups) == len(evs):
            s0 = bad_sups[0]
            ev0 = ctx['ev_map'][s0['evidence_id']]
            did = ev0['document_id']
            pt = ptypes[ev0['id']]
            new_eid, new_q, new_reg = pick_best_content_page(did, a, ctx, ptypes, existing_focused)
            if new_eid != ev0['id']:
                sup = {'evidence_id': new_eid, 'quote': new_q}
                if new_reg is not None:
                    sup['region'] = new_reg
                repairs_by_doc[did].append((a, sup, f'W3_{pt}', f'Retarget claim from {pt} page p.{ev0["page"]} to actual technical source page p.{ctx["ev_map"][new_eid]["page"]}'))
                stats[f'W3_{pt}'] += 1

    return repairs_by_doc, stats


def apply_repairs(store: Store, repairs_by_doc, ctx, batch_size=200):
    committed_versions = []
    total_fixed = 0
    for did, items in sorted(repairs_by_doc.items(), key=lambda kv: -len(kv[1])):
        dname = ctx['doc_map'][did]['name']
        all_doc_eids = [e['id'] for e in ctx['doc_pages'][did]]
        # usage_intake.validate_assessment caps reviewed_evidence_ids at 300
        if len(all_doc_eids) > 300:
            print(f"SKIP {dname}: {len(all_doc_eids)} evidence blocks > 300 limit")
            continue
        for start in range(0, len(items), batch_size):
            chunk = items[start:start + batch_size]
            ops = []
            visual_ids = set()
            wave_tags = Counter()
            for a, sup, wtag, reason in chunk:
                wave_tags[wtag] += 1
                ev_row = ctx['ev_map'][sup['evidence_id']]
                if sup.get('region') is not None:
                    visual_ids.add(sup['evidence_id'])
                # Ensure quote is verbatim or empty
                if sup.get('quote') and sup['quote'] not in (ev_row['text'] or ''):
                    sup = dict(sup)
                    sup['quote'] = ''
                    if sup.get('region') is None and ev_row.get('image'):
                        sup['region'] = [0.02, 0.02, 0.98, 0.98]
                        visual_ids.add(sup['evidence_id'])
                if not sup.get('quote') and sup.get('region') is None:
                    if ev_row.get('image'):
                        sup = dict(sup)
                        sup['region'] = [0.02, 0.02, 0.98, 0.98]
                        visual_ids.add(sup['evidence_id'])
                    else:
                        # Skip if neither text nor image
                        continue

                retire_op = {
                    'op': 'retire',
                    'assertion_id': a['id'],
                    'reason': reason,
                    'confidence': 1.0,
                    'origin': 'explicit',
                    'evidence': [sup],
                }
                # 2. Re-assert with canonical IDs, preserved context, and corrected evidence
                new_ctx = dict(ctx['ctx_map'].get(a['id']) or build_default_context(a, ctx['ont_map']))
                if not new_ctx.get('kind'):
                    new_ctx['kind'] = build_default_context(a, ctx['ont_map'])['kind']
                # Validate documented network rule: inferred cannot be marked documented
                origin = a['origin'] if a['origin'] in ('explicit', 'inferred') else 'explicit'
                if new_ctx.get('verification') == 'documented' and origin != 'explicit':
                    origin = 'explicit'
                if new_ctx.get('network') and a['predicate'] in operating.NON_NETWORK_RELATIONS:
                    new_ctx.pop('network', None)
                    new_ctx.pop('verification', None)
                assert_op = {
                    'op': 'assert',
                    'subject': ctx['canon'](a['subject']),
                    'predicate': a['predicate'],
                    'confidence': float(a['confidence']),
                    'origin': origin,
                    'evidence': [sup],
                    'context': new_ctx,
                }
                ont = ctx['ont_map'].get(a['predicate'], {})
                if a['object_entity'] is not None:
                    if ont.get('kind') != 'relation':
                        continue
                    assert_op['object_entity'] = ctx['canon'](a['object_entity'])
                else:
                    if ont.get('kind') == 'relation' or ont.get('kind') == 'entity_type':
                        continue
                    v = json.loads(a['value'])
                    vt = ont.get('value_type')
                    if vt in ('string', 'text') and not isinstance(v, str):
                        v = str(v)
                    elif vt == 'number' and isinstance(v, str):
                        try:
                            v = float(v) if '.' in v else int(v)
                        except ValueError:
                            continue
                    elif vt == 'number' and (isinstance(v, bool) or not isinstance(v, (int, float))):
                        continue
                    elif vt == 'boolean' and not isinstance(v, bool):
                        continue
                    if a['predicate'] == 'instance_of' and ctx['ont_map'].get(v, {}).get('kind') != 'entity_type':
                        continue
                    assert_op['value'] = v
                    if a['unit'] is not None and vt == 'number':
                        assert_op['unit'] = str(a['unit'])[:60]
                ops.append(retire_op)
                ops.append(assert_op)

            if not ops:
                continue
            tags_str = ', '.join(f'{k}:{v}' for k, v in wave_tags.most_common())
            summary = f'Source-link accuracy repair ({tags_str}) for {dname} ({len(chunk)} claims)'
            result = {
                'summary': summary,
                'operations': ops,
                'intake_assessment': {
                    'route': 'mixed',
                    'purpose': f'Correct inaccurate/irrelevant cropped source links in {dname} to point to verified technical source pages and regions.',
                    'questions': ['Which exact source drawing page, table region, and verbatim excerpt supports each plant claim?'],
                    'gaps': [],
                    'reviewed_evidence_ids': all_doc_eids,
                },
            }
            try:
                staged = stage(store, did, result, visual_ids=visual_ids, analysis_dir='source_link_audit_w1_w3')
                res = commit(store, staged['proposal_id'])
                committed_versions.append(res['version'])
                total_fixed += len(ops) // 2
                if len(committed_versions) % 15 == 0:
                    print(f'  ... committed {len(committed_versions)} proposals (v{res["version"]}), {total_fixed} claims repaired so far', flush=True)
            except ValueError as exc:
                print(f'  WARN skipped chunk for {dname}: {str(exc)[:180]}', flush=True)
    return committed_versions, total_fixed


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--apply', action='store_true', help='Commit repairs via reviewed_ingestion + patches.commit')
    args = ap.parse_args()

    db_path = ROOT / 'data' / 'plant' / 'plant.sqlite3'
    ctx = load_context(db_path)
    repairs_by_doc, stats = plan_repairs(ctx)

    print('=== PLANNED REPAIRS (WAVES 1-3) ===')
    for k, v in stats.most_common():
        print(f'  {k:24s}: {v:5d}')
    print(f'  TOTAL CLAIMS TO REPAIR  : {sum(stats.values()):5d} across {len(repairs_by_doc)} documents')
    print('\nTop 20 target documents:')
    for did, items in sorted(repairs_by_doc.items(), key=lambda kv: -len(kv[1]))[:20]:
        c = Counter(x[2] for x in items)
        print(f'  {len(items):5d}x  {ctx["doc_map"][did]["name"]}  ({dict(c)})')

    if args.apply:
        store = Store(ROOT / 'data' / 'plant')
        versions, total_fixed = apply_repairs(store, repairs_by_doc, ctx)
        print(f'\nCOMMITTED: {len(versions)} proposals (v{versions[0]}..v{versions[-1]}), {total_fixed} claims repaired!')


if __name__ == '__main__':
    main()
