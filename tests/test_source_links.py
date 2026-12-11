"""Regression tests for plantwide cropped source-link and claim-completion integrity."""
import json
import re
import sqlite3
import unittest
from pathlib import Path
from chp import operating_model as operating
from chp.store import Store

ROOT = Path(__file__).resolve().parent.parent
PLANT_DIR = ROOT / 'data' / 'plant'
PLANT_DB = PLANT_DIR / 'plant.sqlite3'

BOILERPLATE_RE = re.compile(
    r"(revised as per|client['’]s comments|shown in revised|doesn['’]t absolve|"
    r"checked and approved|comment.*reply|for approval|for information|"
    r"all dimensions are in mm|do not scale|copyright|proprietary)",
    re.I,
)
META_PREDS = {
    'drawing_number', 'document_number', 'revision', 'document_date',
    'document_title', 'vendor', 'contractor', 'client', 'project',
}


class TestSourceLinksIntegrity(unittest.TestCase):
    @unittest.skipUnless(PLANT_DB.is_file(), 'Plant database not present')
    def test_plantwide_source_links_and_claim_completion(self):
        store = Store(PLANT_DIR)
        _, inactive_ents, _ = operating.identity_state(store, store.version())
        model = store.model()
        canon = {e['id']: e['canonical_id'] for e in model['entities']}
        live_aids = {a['id'] for a in model['assertions'] if not a.get('retirement')}

        conn = sqlite3.connect(str(PLANT_DB))
        conn.row_factory = sqlite3.Row
        try:
            ev_map = {r['id']: dict(r) for r in conn.execute('SELECT id, document_id, page, text FROM evidence')}
            doc_map = {r['id']: r['name'] for r in conn.execute('SELECT id, name FROM documents')}
            ctx_map = {}
            for r in conn.execute('SELECT assertion_id, context, version FROM assertion_contexts ORDER BY version ASC'):
                ctx_map[r['assertion_id']] = json.loads(r['context'])

            bad_v1236_eid = next(
                (eid for eid, ev in ev_map.items()
                 if doc_map.get(ev['document_id']) == 'P&ID of Machine mounted DS system for Stacker Machine.pdf'
                 and ev['page'] == 28),
                None,
            )
            bad_v941_eid = next(
                (eid for eid, ev in ev_map.items()
                 if doc_map.get(ev['document_id']) == 'P & ID FOR DFDS SYSTEM.pdf'
                 and ev['page'] == 1),
                None,
            )
            tcs_conveyor_eids = {
                eid for eid, ev in ev_map.items()
                if (doc_map.get(ev['document_id']), ev['page']) in {
                    ('GA & LOAD DATA OF BELT CONVEYOR-2A-B.pdf', 3),
                    ('GA & LOAD DATA OF BELT CONVEYOR-2A-B.pdf', 4),
                    ('GA & LOAD DATA OF BELT CONVEYOR-2A-B.pdf', 5),
                    ('GA & LOAD DATA OF BELT CONVEYOR-5 A&B.pdf', 5),
                    ('GA & LOAD DATA OF BELT CONVEYOR-6 A&B.pdf', 5),
                    ('GA & LOAD DATA OF BELT CONVEYOR-15 A&B.pdf', 5),
                    ('GA & LOAD DATA OF BELT CONVEYOR-16 A&B.pdf', 5),
                }
            }

            bare_strings = 0
            missing_ev_ids = 0
            v1236_wrong_doc = 0
            v941_wrong_doc = 0
            conveyor_tcs_only = 0
            non_verbatim_quotes = 0
            boilerplate_quotes = 0
            invalid_regions = 0
            missing_context_kind = 0
            invalid_origins = 0

            for r in conn.execute('SELECT id, subject, object_entity, predicate, origin, evidence, created_version FROM assertions'):
                if r['id'] not in live_aids:
                    continue
                if canon.get(r['subject'], r['subject']) in inactive_ents:
                    continue
                if r['object_entity'] and canon.get(r['object_entity'], r['object_entity']) in inactive_ents:
                    continue

                if r['origin'] not in ('explicit', 'inferred'):
                    invalid_origins += 1
                if not (ctx_map.get(r['id']) or {}).get('kind'):
                    missing_context_kind += 1

                evs = json.loads(r['evidence'])
                if not evs:
                    missing_ev_ids += 1
                    continue
                if any(not isinstance(s, dict) for s in evs):
                    bare_strings += 1
                    continue
                if r['created_version'] == 1236 and any(s.get('evidence_id') == bad_v1236_eid for s in evs):
                    v1236_wrong_doc += 1
                if r['created_version'] == 941 and any(s.get('evidence_id') == bad_v941_eid for s in evs):
                    v941_wrong_doc += 1
                if r['predicate'] != 'document_note' and all(s.get('evidence_id') in tcs_conveyor_eids for s in evs):
                    conveyor_tcs_only += 1
                for s in evs:
                    eid = s.get('evidence_id')
                    ev = ev_map.get(eid)
                    if not ev:
                        missing_ev_ids += 1
                        continue
                    q = (s.get('quote') or '').strip()
                    if q:
                        if q not in (ev.get('text') or ''):
                            non_verbatim_quotes += 1
                        if r['predicate'] not in META_PREDS and BOILERPLATE_RE.search(q):
                            boilerplate_quotes += 1
                    reg = s.get('region')
                    if reg is not None:
                        if not (isinstance(reg, list) and len(reg) == 4 and 0 <= reg[0] < reg[2] <= 1 and 0 <= reg[1] < reg[3] <= 1):
                            invalid_regions += 1

            self.assertEqual(bare_strings, 0, 'Active assertions must not contain bare-string evidence IDs')
            self.assertEqual(missing_ev_ids, 0, 'Active assertions must reference valid evidence IDs')
            self.assertEqual(v1236_wrong_doc, 0, 'v1236 hierarchy assertions must not cite unrelated Stacker DS P&ID p.28')
            self.assertEqual(v941_wrong_doc, 0, 'v941 hierarchy assertions must not cite unrelated DFDS P&ID p.1')
            self.assertEqual(conveyor_tcs_only, 0, 'Conveyor GA technical claims must not rely solely on TCS comment sheets')
            self.assertEqual(non_verbatim_quotes, 0, 'All non-empty quotes must match extracted evidence text verbatim')
            self.assertEqual(boilerplate_quotes, 0, 'Non-metadata assertions must not use approval-stamp boilerplate quotes')
            self.assertEqual(invalid_regions, 0, 'All visual crop regions must be valid normalized [x0,y0,x1,y1] boxes')
            self.assertEqual(missing_context_kind, 0, 'All active canonical assertions must define context.kind')
            self.assertEqual(invalid_origins, 0, 'All active canonical assertions must use explicit or inferred origin')
        finally:
            conn.close()


if __name__ == '__main__':
    unittest.main()
