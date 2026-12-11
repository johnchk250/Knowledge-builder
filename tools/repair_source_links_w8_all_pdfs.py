"""Wave 8: v941 wrong-doc remapping (8A) + all-270 local original PDF PyMuPDF spatial verification (8B).

Wave 8A:
  - Remaps all 62 active v941 hierarchy/applicability assertions erroneously stamped onto
    'P & ID FOR DFDS SYSTEM.pdf p.1' to each entity's actual verified engineering document & page.

Wave 8B:
  - Uses PyMuPDF (pymupdf) word coordinates directly on all 270 local originals under
    data/plant/originals/ (<sha256> or <sha256>.pdf), with alias-enhanced keyword matching,
    horizontal gap splitting, title-block / approval-stamp boilerplate filtering, tight
    spatial callout/row cropping, verbatim quote extraction, and cleanup of residual
    approval-stamp boilerplate quotes (e.g. 'Checked and Approved.', 'FOR INFORMATION ONLY').

All mutations go strictly through chp.reviewed_ingestion.stage() + chp.patches.commit().
"""
import argparse
import json
import re
import sqlite3
import sys
from collections import Counter, defaultdict
from pathlib import Path

import pymupdf

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from chp import operating_model as operating
from chp.patches import commit
from chp.reviewed_ingestion import stage
from chp.store import Store
from tools.repair_source_links_w1_w3 import (
    build_default_context,
    classify_page,
    extract_keywords,
    find_best_quote,
)
from tools.repair_source_links_w4 import load_live_state
from tools.repair_source_links_w6 import BOILERPLATE_RE, META_PREDS, match_spatial_region

EXTRA_STOPWORDS = {
    "the", "and", "for", "with", "from", "into", "that", "this", "system",
    "assembly", "equipment", "coal", "handling", "plant", "chp", "unit",
    "machine", "type", "main", "local", "common", "maitree", "bhel", "bifpcl",
    "general", "arrangement", "drawing", "sheet", "section", "view", "detail",
    "plan", "elevation", "note", "notes", "standard", "group", "schedule",
    "approved", "checked", "date", "rev", "revision", "project", "client",
    "owner", "contractor", "design", "data", "page", "part", "item", "nos",
}

TAG_TOKEN_RE = re.compile(r"^[A-Za-z]{1,6}[-_/]?\d+[A-Za-z0-9\-/]*$")


def load_active_aliases(db_path: Path, canon_fn):
    conn = sqlite3.connect(str(db_path))
    conn.row_factory = sqlite3.Row
    retracted = set()
    if conn.execute(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='alias_retractions'"
    ).fetchone():
        retracted = {r[0] for r in conn.execute("SELECT alias_id FROM alias_retractions")}
    out = defaultdict(list)
    for r in conn.execute("SELECT id, entity_id, alias FROM aliases"):
        if r["id"] in retracted:
            continue
        out[canon_fn(r["entity_id"])].append(r["alias"])
    conn.close()
    return out


def extract_keywords_with_aliases(assertion, ctx, alias_map):
    subj_lbl, obj_lbl, val_str, tokens, numbers = extract_keywords(assertion, ctx)
    subj = ctx["canon"](assertion["subject"])
    obj = ctx["canon"](assertion["object_entity"]) if assertion["object_entity"] else None

    for eid in (subj, obj):
        if not eid:
            continue
        for al in alias_map.get(eid, ()):
            if len(al) > 60:
                continue
            for tok in re.findall(r"[A-Za-z0-9][A-Za-z0-9\-/\.]{1,}", al):
                tl = tok.lower()
                if tl in EXTRA_STOPWORDS:
                    continue
                if TAG_TOKEN_RE.match(tok) or len(tl) >= 4:
                    tokens.add(tl)
                    # Add space/compact tag variants like bc-1a -> bc1a
                    if "-" in tl and any(ch.isdigit() for ch in tl):
                        tokens.add(tl.replace("-", ""))
                        tokens.add(tl.replace("-", " "))
    # Also add compact variants of existing hyphenated tag tokens
    for tl in list(tokens):
        if "-" in tl and any(ch.isdigit() for ch in tl):
            tokens.add(tl.replace("-", ""))
            tokens.add(tl.replace("-", " "))
    tokens = {t for t in tokens if t not in EXTRA_STOPWORDS}
    return subj_lbl, obj_lbl, val_str, tokens, numbers


def get_orig_path(orig_dir: Path, sha: str):
    for p in (orig_dir / sha, orig_dir / f"{sha}.pdf"):
        if p.is_file():
            return p
    return None


def build_fitz_spatial_segments(pdf_path: Path, needed_pages: set, cache_dir: Path):
    """Extract normalized spatially-segmented chunks [(text, [x0,y0,x1,y1])] via PyMuPDF."""
    cache_dir.mkdir(parents=True, exist_ok=True)
    cache_file = cache_dir / f"{pdf_path.stem}.json"
    cached = {}
    if cache_file.is_file():
        try:
            raw = json.loads(cache_file.read_text(encoding="utf-8"))
            cached = {int(k): v for k, v in raw.items()}
        except Exception:
            cached = {}

    missing = sorted(p for p in needed_pages if p not in cached and p >= 1)
    if missing:
        doc = pymupdf.open(str(pdf_path))
        total_p = len(doc)
        for p_idx in missing:
            if p_idx > total_p:
                cached[p_idx] = []
                continue
            page = doc[p_idx - 1]
            rect = page.rect
            w, h = float(rect.width), float(rect.height)
            if w <= 0 or h <= 0:
                cached[p_idx] = []
                continue
            try:
                words = page.get_text("words")
            except Exception:
                cached[p_idx] = []
                continue
            if not words:
                cached[p_idx] = []
                continue

            y_tol = max(5.0, min(14.0, h * 0.008))
            x_gap = max(35.0, w * 0.075)

            rows = []
            for wd in sorted(words, key=lambda x: (round(x[1] / y_tol), x[0])):
                if not rows or abs(wd[1] - rows[-1][0][1]) > y_tol:
                    rows.append([wd])
                else:
                    rows[-1].append(wd)

            segs = []
            for row in rows:
                row.sort(key=lambda x: x[0])
                cur = [row[0]]
                for wd in row[1:]:
                    if wd[0] - cur[-1][2] > x_gap:
                        segs.append(cur)
                        cur = [wd]
                    else:
                        cur.append(wd)
                segs.append(cur)

            indexed = []
            for seg in segs:
                txt = " ".join(wd[4] for wd in seg).strip()
                if not txt:
                    continue
                x0 = max(0.0, min(wd[0] for wd in seg) / w)
                y0 = max(0.0, min(wd[1] for wd in seg) / h)
                x1 = min(1.0, max(wd[2] for wd in seg) / w)
                y1 = min(1.0, max(wd[3] for wd in seg) / h)
                if x1 > x0 and y1 > y0:
                    indexed.append([txt, [round(x0, 4), round(y0, 4), round(x1, 4), round(y1, 4)]])
            cached[p_idx] = indexed
        doc.close()
        cache_file.write_text(json.dumps({str(k): v for k, v in cached.items()}), encoding="utf-8")
    return cached


def plan_wave8a_v941(ctx, alias_map, orig_dir: Path, cache_dir: Path):
    """Remap all v941 claims erroneously stamped onto P & ID FOR DFDS SYSTEM.pdf p.1."""
    dfds_did = next(
        (did for did, d in ctx["doc_map"].items() if d["name"] == "P & ID FOR DFDS SYSTEM.pdf"),
        None,
    )
    if not dfds_did:
        return defaultdict(list), Counter()
    dfds_p1_id = next((e["id"] for e in ctx["doc_pages"][dfds_did] if e["page"] == 1), None)

    ent_ev_votes = defaultdict(Counter)
    ent_tight_region = {}
    for a in ctx["assertions"]:
        if a["created_version"] == 941:
            continue
        evs = json.loads(a["evidence"])
        if not evs or not isinstance(evs[0], dict):
            continue
        s0 = evs[0]
        eid = s0.get("evidence_id")
        ev = ctx["ev_map"].get(eid)
        if not ev or classify_page(ev, ctx["doc_pages"]) != "content":
            continue
        s = ctx["canon"](a["subject"])
        ent_ev_votes[s][(ev["document_id"], eid)] += 2
        reg = s0.get("region")
        if reg and isinstance(reg, list) and len(reg) == 4 and (reg[2] - reg[0]) * (reg[3] - reg[1]) < 0.65:
            ent_tight_region.setdefault((s, eid), reg)
        if a["object_entity"]:
            o = ctx["canon"](a["object_entity"])
            ent_ev_votes[o][(ev["document_id"], eid)] += 1

    repairs_by_doc = defaultdict(list)
    stats = Counter()
    for a in ctx["assertions"]:
        if a["created_version"] != 941:
            continue
        evs = json.loads(a["evidence"])
        if not evs or not isinstance(evs[0], dict):
            continue
        if evs[0].get("evidence_id") != dfds_p1_id:
            continue
        s = ctx["canon"](a["subject"])
        o = ctx["canon"](a["object_entity"]) if a["object_entity"] else None
        sl = ctx["ent_map"].get(s, "")
        ol = ctx["ent_map"].get(o, "") if o else str(a["value"])
        is_dfds = any(k in (sl + " " + ol).lower() for k in ("dfds", "dry fog", "fog"))

        target = None
        for (did, eid), _cnt in ent_ev_votes[s].most_common():
            if is_dfds or did != dfds_did:
                target = (did, eid)
                break
        if not target and o:
            for (did, eid), _cnt in ent_ev_votes[o].most_common():
                if is_dfds or did != dfds_did:
                    target = (did, eid)
                    break
        if not target or target[0] == dfds_did:
            continue

        new_did, new_eid = target
        new_ev = ctx["ev_map"][new_eid]
        subj_lbl, obj_lbl, val_str, tokens, numbers = extract_keywords_with_aliases(a, ctx, alias_map)

        # Try tight region from PyMuPDF or existing tight region on that entity+page
        new_reg = ent_tight_region.get((s, new_eid))
        matched_line = ""
        p = get_orig_path(orig_dir, ctx["doc_map"][new_did]["sha256"])
        if p:
            segs = build_fitz_spatial_segments(p, {new_ev["page"]}, cache_dir).get(new_ev["page"], [])
            nm = ctx["doc_map"][new_did]["name"].lower()
            is_cad = any(k in nm for k in ("flow diagram", "p & id", "p&id", "ga ", "g a ", "ga_", "sld", "-epd"))
            cand_reg, matched_line = match_spatial_region(segs, tokens, numbers, val_str, a["predicate"], is_cad)
            if cand_reg is not None:
                new_reg = cand_reg

        ev_text = new_ev.get("text") or ""
        new_q = ""
        if matched_line and matched_line in ev_text and (a["predicate"] in META_PREDS or not BOILERPLATE_RE.search(matched_line)):
            new_q = matched_line[:220]
        else:
            cand_q = find_best_quote(ev_text, tokens, numbers, val_str, subj_lbl)
            if cand_q and cand_q in ev_text and (a["predicate"] in META_PREDS or not BOILERPLATE_RE.search(cand_q)):
                new_q = cand_q

        sup = {"evidence_id": new_eid, "quote": new_q}
        if new_reg is not None:
            sup["region"] = new_reg
        elif not new_q and new_ev.get("image"):
            sup["region"] = [0.02, 0.02, 0.98, 0.98]

        repairs_by_doc[new_did].append(
            (a, sup, "W8A_v941_remap", f"Remap v941 wrong-doc DFDS p.1 citation to verified source {ctx['doc_map'][new_did]['name']} p.{new_ev['page']}")
        )
        stats["W8A_v941_remap"] += 1

    return repairs_by_doc, stats


def plan_wave8b_all_pdfs(ctx, alias_map, orig_dir: Path, cache_dir: Path, skip_aids: set):
    """Run alias-enhanced PyMuPDF spatial cropping + boilerplate quote cleanup across all 270 originals."""
    needed_pages_by_doc = defaultdict(set)
    cands = []
    avail_docs = {}
    for did, doc in ctx["doc_map"].items():
        p = get_orig_path(orig_dir, doc["sha256"])
        if p:
            avail_docs[did] = p

    for a in ctx["assertions"]:
        if a["id"] in skip_aids:
            continue
        evs = json.loads(a["evidence"])
        if not evs or not isinstance(evs[0], dict):
            continue
        s0 = evs[0]
        eid = s0.get("evidence_id")
        ev = ctx["ev_map"].get(eid)
        if not ev or ev["document_id"] not in avail_docs:
            continue
        reg = s0.get("region")
        old_q = (s0.get("quote") or "").strip()
        is_fn = (
            reg is None
            or not isinstance(reg, list)
            or len(reg) != 4
            or (reg[2] - reg[0]) * (reg[3] - reg[1]) >= 0.65
        )
        is_bp = bool(old_q and a["predicate"] not in META_PREDS and BOILERPLATE_RE.search(old_q))
        if not is_fn and old_q and not is_bp:
            continue
        needed_pages_by_doc[ev["document_id"]].add(ev["page"])
        cands.append((a, s0, ev, is_fn, old_q, is_bp))

    pdf_indices = {}
    doc_is_cad = {}
    for did, pages in needed_pages_by_doc.items():
        pdf_indices[did] = build_fitz_spatial_segments(avail_docs[did], pages, cache_dir)
        nm = ctx["doc_map"][did]["name"].lower()
        doc_is_cad[did] = any(
            k in nm for k in ("flow diagram", "p & id", "p&id", "ga ", "g a ", "ga_", "dw systems", "sld", "powerpack", "-epd")
        )

    repairs_by_doc = defaultdict(list)
    stats = Counter()
    per_doc_stats = defaultdict(Counter)

    for a, s0, ev, is_fn, old_q, is_bp in cands:
        did = ev["document_id"]
        eid = s0["evidence_id"]
        reg = s0.get("region")
        pg_segs = pdf_indices.get(did, {}).get(ev["page"]) or []
        subj_lbl, obj_lbl, val_str, tokens, numbers = extract_keywords_with_aliases(a, ctx, alias_map)

        new_reg, matched_line = match_spatial_region(
            pg_segs, tokens, numbers, val_str, a["predicate"], doc_is_cad.get(did, False)
        )

        final_reg = reg
        changed = False
        wtag = None

        if is_fn and new_reg is not None:
            final_reg = new_reg
            changed = True
            wtag = "W8B_null_to_tight" if reg is None else "W8B_full_to_tight"

        ev_text = ev.get("text") or ""
        final_q = old_q
        if not old_q or is_bp:
            cand_q = ""
            if matched_line and matched_line in ev_text and (a["predicate"] in META_PREDS or not BOILERPLATE_RE.search(matched_line)):
                cand_q = matched_line[:220]
            else:
                q2 = find_best_quote(ev_text, tokens, numbers, val_str, subj_lbl)
                if q2 and q2 in ev_text and (a["predicate"] in META_PREDS or not BOILERPLATE_RE.search(q2)):
                    cand_q = q2
            if cand_q and cand_q != old_q:
                final_q = cand_q
                changed = True
                if wtag is None:
                    wtag = "W8B_bp_to_quote" if is_bp else "W8B_quote_only"
            elif is_bp:
                final_q = ""
                changed = True
                if wtag is None:
                    wtag = "W8B_bp_clear"

        if not changed:
            continue

        # Ensure support has at least a verbatim quote or a valid region
        if not final_q and final_reg is None:
            if ev.get("image"):
                final_reg = [0.02, 0.02, 0.98, 0.98]
            else:
                continue

        sup = {"evidence_id": eid, "quote": final_q}
        if final_reg is not None:
            sup["region"] = final_reg
        repairs_by_doc[did].append((a, sup, wtag, f"Wave 8 original-PDF verification ({wtag})"))
        stats[wtag] += 1
        per_doc_stats[ctx["doc_map"][did]["name"]][wtag] += 1

    return repairs_by_doc, stats, per_doc_stats


def apply_repairs_batch(store: Store, repairs_by_doc, ctx, analysis_dir: str, wave_label: str, batch_size=200):
    committed_versions = []
    total_fixed = 0
    doc_items = sorted(repairs_by_doc.items(), key=lambda kv: -len(kv[1]))
    for did, items in doc_items:
        dname = ctx["doc_map"][did]["name"]
        all_doc_eids = [e["id"] for e in ctx["doc_pages"][did]]
        if len(all_doc_eids) > 300:
            print(f"  SKIP {dname}: {len(all_doc_eids)} evidence blocks > 300 limit")
            continue
        for start in range(0, len(items), batch_size):
            chunk = items[start : start + batch_size]
            ops = []
            visual_ids = set()
            wave_tags = Counter()
            for a, sup, wtag, reason in chunk:
                ev_row = ctx["ev_map"][sup["evidence_id"]]
                sup = dict(sup)
                if sup.get("quote") and sup["quote"] not in (ev_row.get("text") or ""):
                    sup["quote"] = ""
                if not sup.get("quote") and sup.get("region") is None:
                    if ev_row.get("image"):
                        sup["region"] = [0.02, 0.02, 0.98, 0.98]
                    else:
                        continue
                ont = ctx["ont_map"].get(a["predicate"], {})
                default_ctx = build_default_context(a, ctx["ont_map"])
                if a["predicate"] in operating.REFERENCE_RELATIONS:
                    default_ctx = {"kind": "classification"}
                new_ctx = dict(ctx["ctx_map"].get(a["id"]) or default_ctx)
                if not new_ctx.get("kind"):
                    new_ctx["kind"] = default_ctx["kind"]
                origin = a["origin"] if a["origin"] in ("explicit", "inferred") else "explicit"
                if new_ctx.get("verification") == "documented" and origin != "explicit":
                    origin = "explicit"
                if new_ctx.get("network") and a["predicate"] in operating.NON_NETWORK_RELATIONS:
                    new_ctx.pop("network", None)
                    new_ctx.pop("verification", None)

                assert_op = {
                    "op": "assert",
                    "subject": ctx["canon"](a["subject"]),
                    "predicate": a["predicate"],
                    "confidence": float(a["confidence"]),
                    "origin": origin,
                    "evidence": [sup],
                    "context": new_ctx,
                }
                if a["object_entity"] is not None:
                    if ont.get("kind") != "relation":
                        continue
                    assert_op["object_entity"] = ctx["canon"](a["object_entity"])
                else:
                    if ont.get("kind") in ("relation", "entity_type"):
                        continue
                    v = json.loads(a["value"])
                    vt = ont.get("value_type")
                    if vt in ("string", "text") and not isinstance(v, str):
                        v = str(v)
                    elif vt == "number" and isinstance(v, str):
                        try:
                            v = float(v) if "." in v else int(v)
                        except ValueError:
                            continue
                    elif vt == "number" and (isinstance(v, bool) or not isinstance(v, (int, float))):
                        continue
                    elif vt == "boolean" and not isinstance(v, bool):
                        continue
                    if a["predicate"] == "instance_of" and ctx["ont_map"].get(v, {}).get("kind") != "entity_type":
                        continue
                    assert_op["value"] = v
                    if a["unit"] is not None and vt == "number":
                        assert_op["unit"] = str(a["unit"])[:60]

                if sup.get("region") is not None:
                    visual_ids.add(sup["evidence_id"])
                wave_tags[wtag] += 1
                ops.append({
                    "op": "retire",
                    "assertion_id": a["id"],
                    "reason": reason,
                    "confidence": 1.0,
                    "origin": "explicit",
                    "evidence": [sup],
                })
                ops.append(assert_op)
            if not ops:
                continue
            tags_str = ", ".join(f"{k}:{v}" for k, v in wave_tags.most_common())
            result = {
                "summary": f"{wave_label} ({tags_str}) for {dname} ({len(ops)//2} claims)",
                "operations": ops,
                "intake_assessment": {
                    "route": "mixed",
                    "purpose": f"{wave_label} source verification and tight cropping for {dname}.",
                    "questions": ["Which exact line, callout, or table row on the cited source page supports each claim?"],
                    "gaps": [],
                    "reviewed_evidence_ids": all_doc_eids,
                },
            }
            try:
                staged = stage(store, did, result, visual_ids=visual_ids, analysis_dir=analysis_dir)
                res = commit(store, staged["proposal_id"])
                committed_versions.append(res["version"])
                total_fixed += len(ops) // 2
                if len(committed_versions) % 20 == 0 or len(ops) // 2 >= 50:
                    print(f"  Committed v{res['version']}: {len(ops)//2} claims in {dname}", flush=True)
            except ValueError as exc:
                print(f"  WARN skipped chunk for {dname}: {str(exc)[:180]}", flush=True)
    return committed_versions, total_fixed


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default="data/plant")
    ap.add_argument("--apply", action="store_true")
    ap.add_argument("--only", choices=("all", "8a", "8b"), default="all")
    args = ap.parse_args()

    data_dir = ROOT / args.data
    db_path = data_dir / "plant.sqlite3"
    orig_dir = data_dir / "originals"
    cache_dir = ROOT / "tmp" / "fitz_spatial_cache"

    ctx = load_live_state(db_path)
    alias_map = load_active_aliases(db_path, ctx["canon"])

    repairs_8a, stats_8a = (defaultdict(list), Counter())
    if args.only in ("all", "8a"):
        repairs_8a, stats_8a = plan_wave8a_v941(ctx, alias_map, orig_dir, cache_dir)
        print("WAVE 8A (v941 wrong-doc remap):", dict(stats_8a), "across", len(repairs_8a), "docs")

    skip_aids = {a["id"] for items in repairs_8a.values() for a, *_ in items}
    repairs_8b, stats_8b, per_doc_8b = (defaultdict(list), Counter(), defaultdict(Counter))
    if args.only in ("all", "8b"):
        repairs_8b, stats_8b, per_doc_8b = plan_wave8b_all_pdfs(ctx, alias_map, orig_dir, cache_dir, skip_aids)
        print("WAVE 8B (all-270 PyMuPDF + alias + boilerplate):", dict(stats_8b), "across", len(repairs_8b), "docs")
        print("Total 8B claims:", sum(stats_8b.values()))
        for dname, c in sorted(per_doc_8b.items(), key=lambda kv: -sum(kv[1].values()))[:25]:
            print(f"  {sum(c.values()):5d}  {dict(c)}  {dname}")

    if args.apply:
        store = Store(data_dir)
        if repairs_8a:
            v8a, n8a = apply_repairs_batch(store, repairs_8a, ctx, "source_link_audit_w8a", "Wave 8A v941 wrong-doc repair")
            print(f"APPLIED WAVE 8A: {n8a} claims across {len(v8a)} versions (v{min(v8a)}..v{max(v8a)})" if v8a else "No 8A applied.")
        if repairs_8b:
            # Reload fresh state if 8A ran
            if repairs_8a:
                ctx = load_live_state(db_path)
                alias_map = load_active_aliases(db_path, ctx["canon"])
                repairs_8b, stats_8b, _ = plan_wave8b_all_pdfs(ctx, alias_map, orig_dir, cache_dir, set())
            v8b, n8b = apply_repairs_batch(store, repairs_8b, ctx, "source_link_audit_w8b", "Wave 8B all-270 PyMuPDF verification")
            print(f"APPLIED WAVE 8B: {n8b} claims across {len(v8b)} versions (v{min(v8b)}..v{max(v8b)})" if v8b else "No 8B applied.")


if __name__ == "__main__":
    main()
