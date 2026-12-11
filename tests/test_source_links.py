"""Regression tests for plantwide cropped source-link integrity."""
import json
import sqlite3
import unittest
from pathlib import Path
from chp import operating_model as operating
from chp.store import Store

ROOT = Path(__file__).resolve().parent.parent
PLANT_DIR = ROOT / 'data' / 'plant'
PLANT_DB = PLANT_DIR / 'plant.sqlite3'


class TestSourceLinksIntegrity(unittest.TestCase):
    @unittest.skipUnless(PLANT_DB.is_file(), 'Plant database not present')
    def test_no_bare_string_or_known_wrong_page_citations(self):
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

            bad_v1236_eid = next(
                (eid for eid, ev in ev_map.items()
                 if doc_map.get(ev['document_id']) == 'P&ID of Machine mounted DS system for Stacker Machine.pdf'
                 and ev['page'] == 28),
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
            v1236_wrong_doc = 0
            conveyor_tcs_only = 0
            v1238_bad_quotes = 0

            for r in conn.execute('SELECT id, subject, object_entity, predicate, evidence, created_version FROM assertions'):
                if r['id'] not in live_aids:
                    continue
                if canon.get(r['subject'], r['subject']) in inactive_ents:
                    continue
                if r['object_entity'] and canon.get(r['object_entity'], r['object_entity']) in inactive_ents:
                    continue
                evs = json.loads(r['evidence'])
                if any(not isinstance(s, dict) for s in evs):
                    bare_strings += 1
                    continue
                if r['created_version'] == 1236 and any(s.get('evidence_id') == bad_v1236_eid for s in evs):
                    v1236_wrong_doc += 1
                if r['predicate'] != 'document_note' and evs and all(s.get('evidence_id') in tcs_conveyor_eids for s in evs):
                    conveyor_tcs_only += 1
                if r['created_version'] == 1238:
                    for s in evs:
                        q = s.get('quote') or ''
                        if q and q not in (ev_map.get(s.get('evidence_id'), {}).get('text') or ''):
                            v1238_bad_quotes += 1

            self.assertEqual(bare_strings, 0, 'Active assertions must not contain bare-string evidence IDs')
            self.assertEqual(v1236_wrong_doc, 0, 'v1236 hierarchy assertions must not cite unrelated Stacker DS P&ID p.28')
            self.assertEqual(conveyor_tcs_only, 0, 'Conveyor GA technical claims must not rely solely on TCS comment sheets')
            self.assertEqual(v1238_bad_quotes, 0, 'v1238 quotes must match extracted evidence text verbatim')
        finally:
            conn.close()


if __name__ == '__main__':
    unittest.main()
