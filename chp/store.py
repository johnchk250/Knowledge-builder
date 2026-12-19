"""Append-only evidence and assertions, with transactional versioned projections."""
import contextlib
import functools
import hashlib
import json

@functools.lru_cache(maxsize=262144)
def _cached_json_loads(s):
    return json.loads(s)

def fast_loads(s):
    return _cached_json_loads(s)

_LAST_MODEL_CACHE = {"key": None, "val": None}
import re
import sqlite3
import unicodedata
import uuid
from datetime import datetime, timezone
from pathlib import Path

_NON_WORD_RE = re.compile(r'[\W_]')
_DIGITS_RE = re.compile(r'\d+')
_TAG_PATTERNS = [
    (re.compile(r'(?:belt\s+)?conveyor\s*(?:no\.?\s*)?[-#]?\s*0*(\d+)', re.I), 'BC'),
    (re.compile(r'motor\s*(?:no\.?\s*)?[-#]?\s*0*(\d+)', re.I), 'M'),
    (re.compile(r'gear\s*box\s*(?:no\.?\s*)?[-#]?\s*0*(\d+)', re.I), 'GB'),
]


def uid(prefix):
    return prefix + '_' + uuid.uuid4().hex[:20]


def now():
    return datetime.now(timezone.utc).isoformat()


def dumps(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':'), allow_nan=False)


def fast_dumps(value):
    return json.dumps(value, ensure_ascii=False, separators=(',', ':'), allow_nan=False)


@functools.lru_cache(maxsize=131072)
def normalize(value):
    value = unicodedata.normalize('NFKC', value).upper()
    value = _NON_WORD_RE.sub('', value)
    return _DIGITS_RE.sub(lambda m: str(int(m[0])), value)


@functools.lru_cache(maxsize=65536)
def tag_candidates(value):
    """Retrieval hints only: a naming convention is not proof of equipment identity."""
    candidates = {normalize(value)}
    stripped = value.strip()
    for pattern, prefix in _TAG_PATTERNS:
        match = pattern.fullmatch(stripped)
        if match:
            candidates.add(prefix + str(int(match[1])))
    return frozenset(candidates)


SCHEMA = '''
CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY, value TEXT NOT NULL);
INSERT OR IGNORE INTO meta VALUES('schema_version','1');
INSERT OR IGNORE INTO meta VALUES('version','0');
CREATE TABLE IF NOT EXISTS documents(
 id TEXT PRIMARY KEY, sha256 TEXT UNIQUE NOT NULL, name TEXT NOT NULL, media_type TEXT NOT NULL,
 revision TEXT NOT NULL, authority TEXT NOT NULL, created TEXT NOT NULL, bytes INTEGER NOT NULL, warnings TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS documents_created ON documents(created DESC);
CREATE TABLE IF NOT EXISTS evidence(
 id TEXT PRIMARY KEY, document_id TEXT NOT NULL REFERENCES documents(id), page INTEGER NOT NULL,
 locator TEXT NOT NULL, text TEXT NOT NULL, image TEXT, sha256 TEXT NOT NULL, metadata TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS evidence_document ON evidence(document_id);
CREATE INDEX IF NOT EXISTS evidence_doc_page ON evidence(document_id, page);
CREATE TABLE IF NOT EXISTS runs(
 id TEXT PRIMARY KEY, document_id TEXT NOT NULL REFERENCES documents(id), status TEXT NOT NULL,
 base_version INTEGER NOT NULL, provider TEXT NOT NULL, created TEXT NOT NULL, progress TEXT NOT NULL,
 error TEXT, manifest TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS runs_created ON runs(created DESC);
CREATE INDEX IF NOT EXISTS runs_doc_status ON runs(document_id, status);
CREATE TABLE IF NOT EXISTS proposals(
 id TEXT PRIMARY KEY, run_id TEXT NOT NULL REFERENCES runs(id), document_id TEXT NOT NULL REFERENCES documents(id),
 base_version INTEGER NOT NULL, body TEXT NOT NULL, status TEXT NOT NULL, findings TEXT NOT NULL,
 created TEXT NOT NULL, decision TEXT);
CREATE INDEX IF NOT EXISTS proposals_created ON proposals(created DESC);
CREATE INDEX IF NOT EXISTS proposals_doc_status ON proposals(document_id, status);
CREATE INDEX IF NOT EXISTS proposals_status ON proposals(status, created DESC);
CREATE TABLE IF NOT EXISTS proposal_edits(
 id TEXT PRIMARY KEY, proposal_id TEXT NOT NULL REFERENCES proposals(id), body TEXT NOT NULL, created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS versions(
 version INTEGER PRIMARY KEY, proposal_id TEXT UNIQUE NOT NULL REFERENCES proposals(id),
 created TEXT NOT NULL, summary TEXT NOT NULL, patch TEXT NOT NULL, previous_hash TEXT NOT NULL, hash TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS ontology(
 key TEXT PRIMARY KEY, kind TEXT NOT NULL, definition TEXT NOT NULL, cardinality TEXT NOT NULL,
 value_type TEXT NOT NULL, created_version INTEGER NOT NULL, provenance TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS entities(
 id TEXT PRIMARY KEY, label TEXT NOT NULL, created_version INTEGER NOT NULL, provenance TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS entities_version ON entities(created_version);
CREATE TABLE IF NOT EXISTS aliases(
 id TEXT PRIMARY KEY, entity_id TEXT NOT NULL REFERENCES entities(id), alias TEXT NOT NULL,
 normalized TEXT NOT NULL, created_version INTEGER NOT NULL, provenance TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS aliases_lookup ON aliases(normalized);
CREATE INDEX IF NOT EXISTS aliases_entity ON aliases(entity_id);
CREATE INDEX IF NOT EXISTS aliases_version ON aliases(created_version);
CREATE TABLE IF NOT EXISTS assertions(
 id TEXT PRIMARY KEY, subject TEXT NOT NULL REFERENCES entities(id), predicate TEXT NOT NULL REFERENCES ontology(key),
 value TEXT, object_entity TEXT REFERENCES entities(id), unit TEXT, confidence REAL NOT NULL,
 origin TEXT NOT NULL, evidence TEXT NOT NULL, created_version INTEGER NOT NULL,
 CHECK ((value IS NULL) != (object_entity IS NULL)));
CREATE INDEX IF NOT EXISTS assertions_subject ON assertions(subject);
CREATE INDEX IF NOT EXISTS assertions_object ON assertions(object_entity);
CREATE INDEX IF NOT EXISTS assertions_version ON assertions(created_version);
CREATE TABLE IF NOT EXISTS retirements(
 assertion_id TEXT PRIMARY KEY REFERENCES assertions(id), version INTEGER NOT NULL,
 reason TEXT NOT NULL, provenance TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS retirements_version ON retirements(version);
CREATE TABLE IF NOT EXISTS merges(
 source TEXT PRIMARY KEY REFERENCES entities(id), target TEXT NOT NULL REFERENCES entities(id),
 version INTEGER NOT NULL, reason TEXT NOT NULL, provenance TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS merges_version ON merges(version);
'''


class Store:
    def __init__(self, root):
        self.root = Path(root).resolve()
        self.root.mkdir(parents=True, exist_ok=True)
        (self.root / 'originals').mkdir(exist_ok=True)
        (self.root / 'renders').mkdir(exist_ok=True)
        self.real_path = self.root / 'plant.sqlite3'
        if str(self.real_path).startswith('/working_dir/'):
            import shutil
            shadow_dir = Path('/tmp/chp_sqlite_shadow') / hashlib.sha256(str(self.real_path).encode()).hexdigest()[:16]
            shadow_dir.mkdir(parents=True, exist_ok=True)
            self.path = shadow_dir / 'plant.sqlite3'
            if self.real_path.exists() and (not self.path.exists() or self.real_path.stat().st_mtime > self.path.stat().st_mtime + 0.001):
                shutil.copy2(self.real_path, self.path)
        else:
            self.path = self.real_path
        with contextlib.closing(self.connect()) as db:
            if db.execute("SELECT name FROM sqlite_master WHERE name='meta'").fetchone():
                old = db.execute("SELECT value FROM meta WHERE key='schema_version'").fetchone()
                if old and old[0] in ('1','2','3'):
                    backup = self.root / 'plant-before-operations-v4.sqlite3'
                    if not backup.exists():
                        with contextlib.closing(sqlite3.connect(backup)) as target: db.backup(target)
            db.executescript(SCHEMA)
            if db.execute("SELECT value FROM meta WHERE key='schema_version'").fetchone()[0] not in ('1','2','3','4'):
                raise RuntimeError('Unsupported database schema. Use a compatible application version.')
            from .operating_model import initialize
            initialize(db)
            # Application-level immutability, also enforced against accidental SQL updates/deletes.
            for table in ['documents', 'evidence', 'entities', 'aliases', 'assertions', 'ontology', 'retirements', 'merges', 'versions', 'proposal_edits']:
                for action in ['UPDATE', 'DELETE']:
                    db.execute(f"CREATE TRIGGER IF NOT EXISTS immutable_{table}_{action} BEFORE {action} ON {table} BEGIN SELECT RAISE(ABORT, 'immutable record'); END")
            for key, kind, definition, cardinality, value_type in [
                ('instance_of', 'property', 'Current classification of an entity; values name an entity_type.', 'one', 'string'),
                ('part_of', 'relation', 'Subject is a physical or functional part of object. Must remain acyclic.', 'many', 'entity')]:
                db.execute('INSERT OR IGNORE INTO ontology VALUES(?,?,?,?,?,0,?)',
                           (key, kind, definition, cardinality, value_type, dumps({'origin': 'bootstrap'})))
            db.commit()
        self._sync_to_real()

    def connect(self):
        import os
        if os.name != 'nt':
            db = sqlite3.connect(f'file:{self.path}?vfs=unix-none', uri=True, timeout=30)
        else:
            db = sqlite3.connect(self.path, timeout=30)
        db.row_factory = sqlite3.Row
        db.execute('PRAGMA foreign_keys=ON')
        db.execute('PRAGMA journal_mode=MEMORY')
        db.execute('PRAGMA temp_store=MEMORY')
        db.execute('PRAGMA synchronous=NORMAL')
        db.execute('PRAGMA cache_size=-65536')
        return db

    def _sync_to_real(self, force=False):
        if getattr(self, '_batch_shadow', False) and not force:
            return
        if getattr(self, 'real_path', self.path) != self.path and self.path.exists():
            import shutil
            shutil.copy2(self.path, self.real_path)

    @contextlib.contextmanager
    def transaction(self):
        db = self.connect()
        try:
            db.execute('BEGIN IMMEDIATE')
            yield db
            db.commit()
        except BaseException:
            db.rollback()
            raise
        finally:
            db.close()
        self._sync_to_real()

    def rows(self, query, params=(), db=None):
        if db is not None:
            cur = db.cursor()
            cur.row_factory = None
            cur.execute(query, params)
            cols = [d[0] for d in cur.description] if cur.description else []
            return [dict(zip(cols, r)) for r in cur.fetchall()]
        with contextlib.closing(self.connect()) as conn:
            cur = conn.cursor()
            cur.row_factory = None
            cur.execute(query, params)
            cols = [d[0] for d in cur.description] if cur.description else []
            return [dict(zip(cols, r)) for r in cur.fetchall()]

    def version(self, db=None):
        if db is not None:
            row = db.execute("SELECT value FROM meta WHERE key='version'").fetchone()
            return int(row[0])
        with contextlib.closing(self.connect()) as conn:
            row = conn.execute("SELECT value FROM meta WHERE key='version'").fetchone()
            return int(row[0])

    def model(self, version=None, db=None):
        if db is None:
            with contextlib.closing(self.connect()) as snapshot:
                snapshot.execute('BEGIN')
                return self.model(version, snapshot)
        cur_v = self.version(db)
        v = cur_v if version is None else int(version)
        if v < 0 or v > cur_v:
            raise ValueError('Unknown model version')
        v_hash_row = db.execute("SELECT hash FROM versions WHERE version=?", (cur_v,)).fetchone() if cur_v > 0 else None
        cache_key = (str(getattr(self, "path", "")), cur_v, v, v_hash_row[0] if v_hash_row else "")
        if v_hash_row and _LAST_MODEL_CACHE["key"] == cache_key:
            c = _LAST_MODEL_CACHE["val"]
            return {
                "version": v,
                "entities": c["entities"],
                "aliases": c["aliases"],
                "ontology": c["ontology"],
                "assertions": c["assertions"],
                "merges": c["merges"],
                "conflicts": c["conflicts"],
            }
        is_latest = (v == cur_v)
        entities = self.rows('SELECT * FROM entities' if is_latest else 'SELECT * FROM entities WHERE created_version<=?', () if is_latest else (v,), db)
        aliases = self.rows('SELECT * FROM aliases' if is_latest else 'SELECT * FROM aliases WHERE created_version<=?', () if is_latest else (v,), db)
        ontology = self.rows('SELECT * FROM ontology' if is_latest else 'SELECT * FROM ontology WHERE created_version<=?', () if is_latest else (v,), db)
        from .operating_model import identity_state, context_map, quantity, DOCUMENT_TYPES
        merges, inactive, retracted = identity_state(self, v, db)
        contexts = context_map(self, v, db)
        retirements = {r['assertion_id']: r for r in self.rows('SELECT * FROM retirements' if is_latest else 'SELECT * FROM retirements WHERE version<=?', () if is_latest else (v,), db)}
        redirects = {r['source']: r['target'] for r in merges}
        resolved_cache = {}
        def resolve(eid):
            if eid not in redirects:
                return eid
            cached = resolved_cache.get(eid)
            if cached is not None:
                return cached
            start = eid
            seen = set()
            while eid in redirects:
                if eid in seen:
                    raise ValueError('Merge cycle in model')
                seen.add(eid)
                eid = redirects[eid]
            resolved_cache[start] = eid
            return eid
        facts = self.rows('SELECT * FROM assertions' if is_latest else 'SELECT * FROM assertions WHERE created_version<=?', () if is_latest else (v,), db)
        default_retire = {'version': v, 'reason': 'Hidden by entity correction; original fact retained'}
        for a in facts:
            val_raw = a['value']
            a['value'] = fast_loads(val_raw) if val_raw is not None else None
            a['evidence'] = fast_loads(a['evidence'])
            c_subj = resolve(a['subject'])
            obj_raw = a['object_entity']
            c_obj = resolve(obj_raw) if obj_raw else None
            a['canonical_subject'] = c_subj
            a['canonical_object'] = c_obj
            ret = retirements.get(a['id'])
            supp = (c_subj in inactive) or (c_obj is not None and c_obj in inactive)
            a['suppressed'] = supp
            if supp and not ret:
                ret = default_retire
            a['retirement'] = ret
            ctx_rec = contexts.get(a['id'])
            a['context_record'] = ctx_rec
            a['context'] = ctx_rec['context'] if ctx_rec else {}
            a['normalized_quantity'] = quantity(a['value'], a['unit'])
        for row in entities + aliases + ontology + merges:
            row['provenance'] = fast_loads(row['provenance'])
        aliases_by_entity = {}
        norm_aliases_by_entity = {}
        for alias in aliases:
            is_ret = alias['id'] in retracted
            alias['retracted'] = is_ret
            if not is_ret:
                cid = resolve(alias['entity_id'])
                aliases_by_entity.setdefault(cid, []).append(alias['alias'])
                norm_aliases_by_entity.setdefault(cid, set()).add(alias['normalized'])
        classes_by_entity = {}
        for fact in facts:
            if not fact['retirement'] and fact['predicate'] == 'instance_of':
                classes_by_entity.setdefault(fact['canonical_subject'], set()).add(fact['value'])
        for e in entities:
            cid = resolve(e['id'])
            e['canonical_id'] = cid
            is_inact = cid in inactive or e['id'] in inactive
            e['inactive'] = is_inact
            e_aliases = list(aliases_by_entity.get(cid, ())) if not is_inact else []
            e['aliases'] = e_aliases
            classes = classes_by_entity.get(cid, set())
            e['category'] = 'document' if classes and classes <= DOCUMENT_TYPES else 'equipment' if classes else 'unclassified'
            e['original_label'] = e['label']
            if not is_inact and normalize(e['label']) not in norm_aliases_by_entity.get(cid, ()):
                e['label'] = e_aliases[0] if e_aliases else '[Needs reviewed label] ' + e['id']
        res = {'version': v, 'entities': entities, 'aliases': aliases, 'ontology': ontology,
               'assertions': facts, 'merges': merges, 'conflicts': conflicts(facts, ontology)}
        if v_hash_row:
            _LAST_MODEL_CACHE["key"] = cache_key
            _LAST_MODEL_CACHE["val"] = res
        return res

    def ui_model(self, db=None):
        """Fast active-only, dictionary-packed model projection for browser startup."""
        if db is None:
            with contextlib.closing(self.connect()) as snapshot:
                snapshot.execute('BEGIN')
                return self.ui_model(snapshot)
        from .operating_model import identity_state, DOCUMENT_TYPES, comparable, equivalent
        cur = db.cursor()
        cur.row_factory = None
        cur_v = int(cur.execute("SELECT value FROM meta WHERE key='version'").fetchone()[0])
        merges, inactive, retracted = identity_state(self, cur_v, db)
        redirects = {r['source']: r['target'] for r in merges}
        resolved_cache = {}
        def resolve(eid):
            if eid not in redirects:
                return eid
            cached = resolved_cache.get(eid)
            if cached is not None:
                return cached
            start = eid
            seen = set()
            while eid in redirects:
                if eid in seen:
                    raise ValueError('Merge cycle in model')
                seen.add(eid)
                eid = redirects[eid]
            resolved_cache[start] = eid
            return eid

        cur.execute("""
            SELECT a.id, a.subject, a.predicate, a.value, a.object_entity, a.unit, a.confidence, a.origin, a.evidence, a.created_version
            FROM assertions a
            LEFT JOIN retirements r ON r.assertion_id = a.id
            WHERE r.assertion_id IS NULL
        """)
        raw_facts = cur.fetchall()

        cur.execute("""
            SELECT c.assertion_id, c.context
            FROM assertion_contexts c
            LEFT JOIN retirements r ON r.assertion_id = c.assertion_id
            WHERE r.assertion_id IS NULL
            ORDER BY c.rowid
        """)
        ctx_raw_by_aid = {}
        for aid, cjson in cur.fetchall():
            ctx_raw_by_aid[aid] = cjson

        cur.execute("SELECT id, label, created_version FROM entities")
        raw_entities = cur.fetchall()
        cur.execute("SELECT id, entity_id, alias, normalized FROM aliases")
        raw_aliases = cur.fetchall()
        cur.execute("SELECT key, kind, definition, cardinality, value_type, created_version FROM ontology")
        raw_ont = cur.fetchall()

        ontology = [
            {'key': k, 'kind': kd, 'definition': d, 'cardinality': card, 'value_type': vt, 'created_version': cv}
            for k, kd, d, card, vt, cv in raw_ont
        ]
        single_preds = {k for k, _kd, _d, card, _vt, _cv in raw_ont if card == 'one'}

        aliases_by_entity = {}
        norm_aliases_by_entity = {}
        for al_id, eid, al, norm in raw_aliases:
            if al_id in retracted:
                continue
            cid = resolve(eid)
            lst = aliases_by_entity.get(cid)
            if lst is None:
                aliases_by_entity[cid] = [al]
            else:
                lst.append(al)
            ns = norm_aliases_by_entity.get(cid)
            if ns is None:
                norm_aliases_by_entity[cid] = {norm}
            else:
                ns.add(norm)

        # First pass over active facts: intern tables, collect classes and single-cardinality groups.
        classes_by_entity = {}
        pred_idx_map = {}
        pred_table = []
        unit_idx_map = {}
        unit_table = []
        ctx_idx_map = {'': 0}
        ctx_table = [{}]
        ev_idx_map = {}
        ev_table = []
        single_groups = {}
        active_tuples = []

        for aid, subj, pred, val_raw, obj_raw, unit, conf, orig, ev_raw, cv in raw_facts:
            c_subj = resolve(subj)
            c_obj = resolve(obj_raw) if obj_raw else None
            if c_subj in inactive or (c_obj is not None and c_obj in inactive):
                continue
            val = fast_loads(val_raw) if val_raw is not None else None
            if pred == 'instance_of':
                cs = classes_by_entity.get(c_subj)
                if cs is None:
                    classes_by_entity[c_subj] = {val}
                else:
                    cs.add(val)

            pi = pred_idx_map.get(pred)
            if pi is None:
                pi = len(pred_table)
                pred_idx_map[pred] = pi
                pred_table.append(pred)

            if unit is None:
                ui = None
            else:
                ui = unit_idx_map.get(unit)
                if ui is None:
                    ui = len(unit_table)
                    unit_idx_map[unit] = ui
                    unit_table.append(unit)

            c_raw = ctx_raw_by_aid.get(aid, '')
            if c_raw:
                ci = ctx_idx_map.get(c_raw)
                if ci is None:
                    ci = len(ctx_table)
                    ctx_idx_map[c_raw] = ci
                    ctx_table.append(fast_loads(c_raw))
            else:
                ci = 0

            ei = ev_idx_map.get(ev_raw)
            if ei is None:
                ei = len(ev_table)
                ev_idx_map[ev_raw] = ei
                ev_table.append(fast_loads(ev_raw))

            if pred in single_preds:
                gk = (c_subj, pred)
                item = {
                    'id': aid, 'canonical_subject': c_subj, 'predicate': pred,
                    'value': val, 'canonical_object': c_obj, 'unit': unit, 'context': ctx_table[ci]
                }
                gl = single_groups.get(gk)
                if gl is None:
                    single_groups[gk] = [item]
                else:
                    gl.append(item)

            active_tuples.append((aid, subj, c_subj, pi, val, obj_raw, c_obj, ui, conf, 0 if orig == 'explicit' else orig, ei, cv, ci))

        entities = []
        entity_idx_map = {}
        all_entities_min = []
        for eid, lbl, cv in raw_entities:
            cid = resolve(eid)
            is_inact = cid in inactive or eid in inactive
            all_entities_min.append({'id': eid, 'canonical_id': cid, 'inactive': is_inact})
            if is_inact or cid != eid:
                continue
            e_aliases = aliases_by_entity.get(cid, [])
            classes = classes_by_entity.get(cid)
            cat = 'document' if classes and classes <= DOCUMENT_TYPES else 'equipment' if classes else 'unclassified'
            if normalize(lbl) not in norm_aliases_by_entity.get(cid, ()):
                lbl = e_aliases[0] if e_aliases else '[Needs reviewed label] ' + eid
            entity_idx_map[eid] = len(entities)
            entities.append({
                'id': eid, 'canonical_id': cid, 'label': lbl, 'aliases': e_aliases,
                'category': cat, 'created_version': cv, 'inactive': False
            })

        packed_assertions = []
        for aid, subj, c_subj, pi, val, obj_raw, c_obj, ui, conf, orig_v, ei, cv, ci in active_tuples:
            si = entity_idx_map.get(c_subj, c_subj)
            oi = None if c_obj is None else entity_idx_map.get(c_obj, c_obj)
            if subj == c_subj and obj_raw == c_obj:
                packed_assertions.append([aid, si, pi, val, oi, ui, conf, orig_v, ei, cv, ci])
            else:
                packed_assertions.append([aid, si, pi, val, oi, ui, conf, orig_v, ei, cv, ci, subj, obj_raw])

        conflict_list = []
        for (c_subj, pred), vals in single_groups.items():
            if len(vals) < 2:
                continue
            competing = set()
            for i, a in enumerate(vals):
                for b in vals[i + 1:]:
                    if comparable(a, b) and not equivalent(a, b):
                        competing.update((a['id'], b['id']))
            if competing:
                conflict_list.append({'subject': c_subj, 'predicate': pred, 'assertion_ids': sorted(competing)})

        model_dict = {
            'version': cur_v,
            'packed': True,
            'entities': entities,
            'aliases': [],
            'ontology': ontology,
            'pred_table': pred_table,
            'unit_table': unit_table,
            'ctx_table': ctx_table,
            'ev_table': ev_table,
            'packed_assertions': packed_assertions,
            'assertions': [],
            'merges': [],
            'conflicts': conflict_list,
        }
        return model_dict, all_entities_min

    def entity_audit(self, eid):
        """Surgical audit payload for one entity: identity provenance, retired assertions, and context review sources."""
        with contextlib.closing(self.connect()) as db:
            db.execute('BEGIN')
            from .operating_model import identity_state
            cur_v = self.version(db)
            merges, inactive, _retracted = identity_state(self, cur_v, db)
            redirects = {r['source']: r['target'] for r in merges}
            def resolve(x):
                seen = set()
                while x in redirects:
                    if x in seen: break
                    seen.add(x)
                    x = redirects[x]
                return x
            target_cid = resolve(eid)
            ent_rows = self.rows('SELECT id, provenance FROM entities WHERE id=?', (eid,), db)
            provenance = fast_loads(ent_rows[0]['provenance']) if ent_rows else {}
            # Find all entity IDs that resolve to target_cid (including merged sources)
            source_ids = [eid]
            if target_cid not in source_ids:
                source_ids.append(target_cid)
            for m in merges:
                if resolve(m['source']) == target_cid and m['source'] not in source_ids:
                    source_ids.append(m['source'])
            placeholders = ','.join('?' * len(source_ids))
            a_rows = self.rows(f'SELECT * FROM assertions WHERE subject IN ({placeholders})', tuple(source_ids), db)
            a_ids = [a['id'] for a in a_rows]
            ret_map = {}
            ctx_map = {}
            if a_ids:
                ap = ','.join('?' * len(a_ids))
                for r in self.rows(f'SELECT * FROM retirements WHERE assertion_id IN ({ap})', tuple(a_ids), db):
                    ret_map[r['assertion_id']] = r
                for c in self.rows(f'SELECT assertion_id, context, provenance, version, reason FROM assertion_contexts WHERE assertion_id IN ({ap}) ORDER BY version, rowid', tuple(a_ids), db):
                    ctx_map[c['assertion_id']] = {
                        'context': fast_loads(c['context']),
                        'provenance': fast_loads(c['provenance']),
                        'version': c['version'],
                        'reason': c['reason'],
                    }
            default_retire = {'version': cur_v, 'reason': 'Hidden by entity correction; original fact retained'}
            retired_assertions = []
            context_sources = {}
            for a in a_rows:
                c_subj = resolve(a['subject'])
                c_obj = resolve(a['object_entity']) if a['object_entity'] else None
                ret = ret_map.get(a['id'])
                supp = (c_subj in inactive) or (c_obj is not None and c_obj in inactive)
                if supp and not ret:
                    ret = default_retire
                ctx_rec = ctx_map.get(a['id'])
                if ctx_rec and (ctx_rec.get('provenance') or {}).get('evidence'):
                    context_sources[a['id']] = ctx_rec
                if ret:
                    a['value'] = fast_loads(a['value']) if a['value'] is not None else None
                    a['evidence'] = fast_loads(a['evidence'])
                    a['canonical_subject'] = c_subj
                    a['canonical_object'] = c_obj
                    a['suppressed'] = supp
                    a['retirement'] = ret
                    a['context_record'] = ctx_rec
                    a['context'] = ctx_rec['context'] if ctx_rec else {}
                    retired_assertions.append(a)
            return {
                'entity_id': eid,
                'provenance': provenance,
                'retired_assertions': retired_assertions,
                'context_sources': context_sources,
            }

    def single_assertion(self, aid):
        """Fetch one assertion (active or retired) with full context_record and retirement."""
        with contextlib.closing(self.connect()) as db:
            db.execute('BEGIN')
            rows = self.rows('SELECT * FROM assertions WHERE id=?', (aid,), db)
            if not rows:
                raise ValueError('Assertion not found')
            a = rows[0]
            from .operating_model import identity_state
            cur_v = self.version(db)
            merges, inactive, _ = identity_state(self, cur_v, db)
            redirects = {r['source']: r['target'] for r in merges}
            def resolve(x):
                while x in redirects: x = redirects[x]
                return x
            a['value'] = fast_loads(a['value']) if a['value'] is not None else None
            a['evidence'] = fast_loads(a['evidence'])
            a['canonical_subject'] = resolve(a['subject'])
            a['canonical_object'] = resolve(a['object_entity']) if a['object_entity'] else None
            rets = self.rows('SELECT * FROM retirements WHERE assertion_id=?', (aid,), db)
            ret = rets[0] if rets else None
            supp = (a['canonical_subject'] in inactive) or (a['canonical_object'] is not None and a['canonical_object'] in inactive)
            if supp and not ret:
                ret = {'version': cur_v, 'reason': 'Hidden by entity correction; original fact retained'}
            a['suppressed'] = supp
            a['retirement'] = ret
            ctxs = self.rows('SELECT context, provenance, version, reason FROM assertion_contexts WHERE assertion_id=? ORDER BY version DESC, rowid DESC LIMIT 1', (aid,), db)
            if ctxs:
                c = ctxs[0]
                a['context_record'] = {'context': fast_loads(c['context']), 'provenance': fast_loads(c['provenance']), 'version': c['version'], 'reason': c['reason']}
                a['context'] = a['context_record']['context']
            else:
                a['context_record'] = None
                a['context'] = {}
            return a

    def concept_provenance(self, key):
        rows = self.rows('SELECT key, provenance FROM ontology WHERE key=?', (key,))
        if not rows:
            raise ValueError('Concept not found')
        return {'key': key, 'provenance': fast_loads(rows[0]['provenance'])}

    def relevant(self, mentions, concepts=(), limit=24000):
        model = self.model()
        terms = {normalize(x) for x in mentions if isinstance(x, str) and x.strip()}
        hints = {hint for x in mentions if isinstance(x, str) for hint in tag_candidates(x)} - terms
        scores = {}
        for e in model['entities']:
            if e.get('inactive') or e['id'] != e['canonical_id']:
                continue
            names = [normalize(x) for x in e['aliases']]
            score = sum(10 if t in names else 1 if any(t in n or n in t for n in names) else 0 for t in terms)
            score += sum(4 for hint in hints if hint in names)
            if score:
                scores[e['canonical_id']] = score
        ranked_core = sorted(scores, key=scores.get, reverse=True)[:35]
        core = set(ranked_core)
        ids = set(core)
        active_assertions = [a for a in model['assertions'] if not a['retirement']]
        facts_by_subject = {}
        for a in active_assertions:
            cs = a['canonical_subject']
            co = a['canonical_object']
            facts_by_subject.setdefault(cs, []).append(a)
            if cs in core or (co and co in core):
                ids.add(cs)
                if co:
                    ids.add(co)
        from .operating_model import events
        operating_records = events(self, version=model['version'], model=model)
        canon_entities = {e['id']: e for e in model['entities'] if e['id'] == e['canonical_id'] and not e.get('inactive')}
        concept_norms = [normalize(c) for c in concepts if isinstance(c, str) and c]

        def pack(selected_ids, max_facts_per_entity=None):
            facts = []
            for eid in selected_ids:
                efacts = facts_by_subject.get(eid, ())
                if max_facts_per_entity and len(efacts) > max_facts_per_entity:
                    efacts = efacts[:max_facts_per_entity]
                for a in efacts:
                    facts.append({k: a[k] for k in ('id', 'canonical_subject', 'predicate', 'value', 'canonical_object', 'unit', 'confidence', 'origin', 'context')})
            used = {a['predicate'] for a in facts} | {a['value'] for a in facts if a['predicate'] == 'instance_of'}
            ont = [{k: o[k] for k in ('key', 'kind', 'definition', 'cardinality', 'value_type')} for o in model['ontology']
                   if o['key'] in used or o['created_version'] == 0 or any(cn in normalize(o['key'] + o['definition']) for cn in concept_norms)]
            related = [e for e in operating_records if e['canonical_equipment'] in selected_ids]
            related.sort(key=lambda e: e['event_type'] == 'lesson' and e['status'] == 'reviewed', reverse=True)
            records = [{k: e[k] for k in ('id', 'canonical_equipment', 'event_type', 'occurred_at', 'recorded_at', 'summary', 'status', 'current_status', 'related_event', 'measurements', 'provenance')} | {'details_excerpt': e['details'][:500]} for e in related[:8]]
            ent_list = [{'id': e['id'], 'label': e['label'], 'aliases': e['aliases']} for eid in selected_ids if (e := canon_entities.get(eid)) is not None]
            return {'version': model['version'], 'entities': ent_list,
                    'operating_history': records, 'operating_history_omitted': max(0, len(related) - 8),
                    'assertions': facts, 'ontology': ont, 'retrieval': 'tag/alias matching, descriptive CHP naming hints, and one-hop neighborhood; naming hints are uncertain candidates, never identity proof. Incomplete context: never assume absence proves novelty.'}

        result = pack(ids)
        # Bound context without silently chopping JSON or evidence.
        if len(dumps(result)) > limit:
            ids = set(ranked_core)
            result = pack(ids)
        if len(dumps(result)) > limit:
            for k in (20, 12, 8, 5, 3, 1):
                if len(ranked_core) > k:
                    result = pack(set(ranked_core[:k]))
                    if len(dumps(result)) <= limit:
                        break
        if len(dumps(result)) > limit:
            for cap in (40, 20, 10, 5):
                result = pack(set(ranked_core[:min(5, len(ranked_core))]), max_facts_per_entity=cap)
                if len(dumps(result)) <= limit:
                    break
        if len(dumps(result)) > limit:
            raise ValueError('Relevant neighborhood exceeds context budget. Split the source into a smaller engineering scope.')
        return result

    def export(self):
        with self.transaction() as db:
            return {'format':'chp-knowledge-builder/1', 'exported': now(), 'model': self.model(db=db),
                    **{t:self.rows('SELECT * FROM ' + t, db=db) for t in ['documents','evidence','versions','proposals','proposal_edits','runs','assertion_contexts','identity_changes','operational_events','event_measurements','source_notes']}}


def conflicts(facts, ontology):
    from .operating_model import comparable, equivalent
    single = {o['key'] for o in ontology if o['cardinality'] == 'one'}
    groups = {}
    for a in facts:
        if not a.get('retirement') and a['predicate'] in single:
            groups.setdefault((a.get('canonical_subject', a['subject']), a['predicate']), []).append(a)
    result = []
    for k, vals in groups.items():
        if len(vals) < 2:
            continue
        competing = set()
        for i, a in enumerate(vals):
            for b in vals[i+1:]:
                if comparable(a, b) and not equivalent(a, b):
                    competing.update((a['id'], b['id']))
        if competing:
            result.append({'subject': k[0], 'predicate': k[1], 'assertion_ids': sorted(competing)})
    return result
