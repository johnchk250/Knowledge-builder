"""Wave 6 original-PDF verification, tight spatial callout/row cropping, and quote population.

Uses pdfplumber word coordinates on downloaded original PDFs (<sha256>.pdf in downloads/)
with horizontal gap splitting (so landscape CAD drawings, P&IDs, and multi-column datasheets
produce tight local callout/table-row crops instead of full-width strips), title-block /
revision-table filtering, and exact verbatim quote extraction.

Caches per-PDF spatial segment indices in <downloads>/_pdf_cache/ and only indexes
pages actually cited by target assertions.

All mutations go strictly through chp.reviewed_ingestion.stage() + chp.patches.commit().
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
from tools.repair_source_links_w1_w3 import (
    build_default_context,
    extract_keywords,
    find_best_quote,
)
from tools.repair_source_links_w4 import load_live_state


BOILERPLATE_RE = re.compile(
    r"(revised as per|client['’]s comments|shown in revised|doesn['’]t absolve|"
    r"checked and approved|comment.*reply|for approval|for information|"
    r"all dimensions are in mm|do not scale|copyright|proprietary)",
    re.I,
)
META_PREDS = {
    "drawing_number", "document_number", "revision", "document_date",
    "document_title", "vendor", "contractor", "client", "project",
}


def build_spatial_segments(pdf_path: Path, needed_pages: set, cache_dir: Path):
    """Extract normalized spatially-segmented line chunks [(text, [x0,y0,x1,y1])] for needed 1-indexed pages."""
    import pdfplumber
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
        with pdfplumber.open(str(pdf_path)) as pdf:
            total_p = len(pdf.pages)
            for p_idx in missing:
                if p_idx > total_p:
                    cached[p_idx] = []
                    continue
                page = pdf.pages[p_idx - 1]
                w, h = float(page.width), float(page.height)
                if w <= 0 or h <= 0:
                    cached[p_idx] = []
                    continue
                try:
                    words = page.extract_words(keep_blank_chars=False, use_text_flow=False)
                except Exception:
                    cached[p_idx] = []
                    continue
                if not words:
                    cached[p_idx] = []
                    continue
                y_tol = max(5.0, min(14.0, h * 0.008))
                x_gap = max(35.0, w * 0.075)

                rows = []
                for wd in sorted(words, key=lambda x: (round(x["top"] / y_tol), x["x0"])):
                    if not rows or abs(wd["top"] - rows[-1][0]["top"]) > y_tol:
                        rows.append([wd])
                    else:
                        rows[-1].append(wd)

                segs = []
                for row in rows:
                    row.sort(key=lambda x: x["x0"])
                    cur = [row[0]]
                    for wd in row[1:]:
                        if wd["x0"] - cur[-1]["x1"] > x_gap:
                            segs.append(cur)
                            cur = [wd]
                        else:
                            cur.append(wd)
                    segs.append(cur)

                indexed = []
                for seg in segs:
                    txt = " ".join(wd["text"] for wd in seg).strip()
                    if not txt:
                        continue
                    x0 = max(0.0, min(wd["x0"] for wd in seg) / w)
                    y0 = max(0.0, min(wd["top"] for wd in seg) / h)
                    x1 = min(1.0, max(wd["x1"] for wd in seg) / w)
                    y1 = min(1.0, max(wd["bottom"] for wd in seg) / h)
                    if x1 > x0 and y1 > y0:
                        indexed.append([txt, [round(x0, 4), round(y0, 4), round(x1, 4), round(y1, 4)]])
                cached[p_idx] = indexed
        cache_file.write_text(json.dumps({str(k): v for k, v in cached.items()}), encoding="utf-8")
    return cached


def score_segment(txt: str, tokens, numbers, val_low: str, pred: str):
    tl = txt.lower()
    if pred not in META_PREDS and BOILERPLATE_RE.search(tl):
        return 0
    sc = 0
    if val_low and len(val_low) >= 3 and val_low in tl:
        sc += 8
    for n in numbers:
        if re.search(r"(?<!\d)" + re.escape(n) + r"(?!\d)", tl):
            sc += 5
    for t in tokens:
        if len(t) >= 2 and t in tl:
            sc += 2
    return sc


def match_spatial_region(segs, tokens, numbers, val_str: str, pred: str, is_cad_sheet: bool):
    """Find best matching spatial segment cluster and return (bbox, matched_text)."""
    if not segs:
        return None, ""
    val_low = (val_str or "").strip().lower()
    scores = [score_segment(txt, tokens, numbers, val_low, pred) for txt, _ in segs]
    best_idx = max(range(len(scores)), key=lambda i: scores[i])
    best_sc = scores[best_idx]

    min_sc = 4 if is_cad_sheet else 6
    if best_sc < min_sc:
        return None, ""

    best_txt, best_box = segs[best_idx]
    bx0, by0, bx1, by1 = best_box

    dx_pad = 0.14 if is_cad_sheet else 0.18
    dy_pad = 0.055 if is_cad_sheet else 0.065
    cluster = [(best_txt, best_box)]
    for i, (txt, box) in enumerate(segs):
        if i == best_idx:
            continue
        if pred not in META_PREDS and BOILERPLATE_RE.search(txt):
            continue
        x0, y0, x1, y1 = box
        y_close = (y0 <= by1 + dy_pad) and (y1 >= by0 - dy_pad)
        x_close = (x0 <= bx1 + dx_pad) and (x1 >= bx0 - dx_pad)
        if y_close and x_close:
            cluster.append((txt, box))

    cx0 = max(0.0, min(b[0] for _, b in cluster) - 0.02)
    cy0 = max(0.0, min(b[1] for _, b in cluster) - 0.015)
    cx1 = min(1.0, max(b[2] for _, b in cluster) + 0.02)
    cy1 = min(1.0, max(b[3] for _, b in cluster) + 0.015)

    area = (cx1 - cx0) * (cy1 - cy0)
    if area >= 0.45:
        cx0 = max(0.0, bx0 - 0.03)
        cy0 = max(0.0, by0 - 0.02)
        cx1 = min(1.0, bx1 + 0.03)
        cy1 = min(1.0, by1 + 0.02)
        area = (cx1 - cx0) * (cy1 - cy0)

    if area >= 0.55 or (cx1 - cx0) < 0.03 or (cy1 - cy0) < 0.015:
        return None, ""

    return [round(cx0, 4), round(cy0, 4), round(cx1, 4), round(cy1, 4)], best_txt


def plan_wave6(ctx, downloads_dir: Path, only_sha_prefixes=None):
    cache_dir = downloads_dir / "_pdf_cache"

    # First pass: determine which pages are actually cited by target assertions per downloaded doc
    needed_pages_by_doc = defaultdict(set)
    candidate_assertions = []
    avail_docs = {}
    for did, doc in ctx["doc_map"].items():
        sha = doc["sha256"]
        if only_sha_prefixes and not any(sha.startswith(p) for p in only_sha_prefixes):
            continue
        cand = downloads_dir / f"{sha}.pdf"
        if cand.is_file():
            avail_docs[did] = cand

    for a in ctx["assertions"]:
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
        is_full_or_none = (
            reg is None
            or not isinstance(reg, list)
            or len(reg) != 4
            or (reg[2] - reg[0]) * (reg[3] - reg[1]) >= 0.65
        )
        if not is_full_or_none and old_q:
            continue
        needed_pages_by_doc[ev["document_id"]].add(ev["page"])
        candidate_assertions.append((a, s0, ev, is_full_or_none, old_q))

    pdf_indices = {}
    doc_is_cad = {}
    for did, cand in avail_docs.items():
        pages = needed_pages_by_doc.get(did)
        if not pages:
            continue
        doc = ctx["doc_map"][did]
        print(f"Indexing {doc['name']} ({doc['sha256'][:12]}, {len(pages)} cited pages) ...", flush=True)
        pdf_indices[did] = build_spatial_segments(cand, pages, cache_dir)
        nm = doc["name"].lower()
        doc_is_cad[did] = any(
            k in nm for k in ("flow diagram", "p & id", "p&id", "ga ", "g a ", "ga_", "dw systems", "sld", "powerpack")
        )

    repairs_by_doc = defaultdict(list)
    stats = Counter()
    per_doc_stats = defaultdict(Counter)

    for a, s0, ev, is_full_or_none, old_q in candidate_assertions:
        did = ev["document_id"]
        if did not in pdf_indices:
            continue
        eid = s0["evidence_id"]
        reg = s0.get("region")
        subj_lbl, obj_lbl, val_str, tokens, numbers = extract_keywords(a, ctx)
        pg_segs = pdf_indices[did].get(ev["page"])
        if not pg_segs:
            continue

        new_reg, matched_line = match_spatial_region(
            pg_segs, tokens, numbers, val_str, a["predicate"], doc_is_cad[did]
        )

        final_reg = reg
        changed = False
        wtag = None

        if is_full_or_none and new_reg is not None:
            final_reg = new_reg
            changed = True
            wtag = "W6_null_to_tight" if reg is None else "W6_full_to_tight"

        ev_text = ev.get("text") or ""
        new_q = old_q
        if not new_q:
            if matched_line and matched_line in ev_text and not BOILERPLATE_RE.search(matched_line):
                new_q = matched_line[:220]
            else:
                cand_q = find_best_quote(ev_text, tokens, numbers, val_str, subj_lbl)
                if cand_q and not BOILERPLATE_RE.search(cand_q):
                    new_q = cand_q
            if new_q:
                changed = True
                if wtag is None:
                    wtag = "W6_quote_only"

        if not changed:
            continue

        sup = {"evidence_id": eid, "quote": new_q}
        if final_reg is not None:
            sup["region"] = final_reg
        repairs_by_doc[did].append((a, sup, wtag, f"Original-PDF verified source link upgrade ({wtag})"))
        stats[wtag] += 1
        per_doc_stats[ctx["doc_map"][did]["name"]][wtag] += 1

    return repairs_by_doc, stats, per_doc_stats


def apply_wave6(store: Store, repairs_by_doc, ctx, batch_size=200):
    committed_versions = []
    total_fixed = 0
    doc_items = sorted(repairs_by_doc.items(), key=lambda kv: -len(kv[1]))
    for did, items in doc_items:
        dname = ctx["doc_map"][did]["name"]
        all_doc_eids = [e["id"] for e in ctx["doc_pages"][did]]
        if len(all_doc_eids) > 300:
            continue
        for start in range(0, len(items), batch_size):
            chunk = items[start : start + batch_size]
            ops = []
            visual_ids = set()
            wave_tags = Counter()
            for a, sup, wtag, reason in chunk:
                wave_tags[wtag] += 1
                ont = ctx["ont_map"].get(a["predicate"], {})
                new_ctx = dict(ctx["ctx_map"].get(a["id"]) or build_default_context(a, ctx["ont_map"]))
                if not new_ctx.get("kind"):
                    new_ctx["kind"] = build_default_context(a, ctx["ont_map"])["kind"]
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
                visual_ids.add(sup["evidence_id"])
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
                "summary": f"Wave 6 original-PDF verification ({tags_str}) for {dname} ({len(ops)//2} claims)",
                "operations": ops,
                "intake_assessment": {
                    "route": "mixed",
                    "purpose": f"Verify and tighten cropped source links and verbatim quotes against original PDF {dname}.",
                    "questions": ["Which exact line, callout, or table row on the cited original PDF page supports each claim?"],
                    "gaps": [],
                    "reviewed_evidence_ids": all_doc_eids,
                },
            }
            try:
                staged = stage(store, did, result, visual_ids=visual_ids, analysis_dir="source_link_audit_w6")
                res = commit(store, staged["proposal_id"])
                committed_versions.append(res["version"])
                total_fixed += len(ops) // 2
                print(f"  Committed v{res['version']}: {len(ops)//2} claims in {dname}", flush=True)
            except ValueError as exc:
                print(f"  WARN skipped chunk for {dname}: {str(exc)[:180]}", flush=True)
    return committed_versions, total_fixed


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default="data/plant")
    ap.add_argument("--downloads", default="/working_dir/c_04721ec05afb0df8/downloads")
    ap.add_argument("--apply", action="store_true")
    ap.add_argument("--sha", nargs="*", help="Optional SHA256 prefixes to filter")
    args = ap.parse_args()

    data_dir = ROOT / args.data
    db_path = data_dir / "plant.sqlite3"
    ctx = load_live_state(db_path)
    repairs_by_doc, stats, per_doc_stats = plan_wave6(ctx, Path(args.downloads), args.sha)
    print("\nWAVE 6 PLAN SUMMARY:", json.dumps(dict(stats), indent=2))
    print("Total claims to upgrade:", sum(len(v) for v in repairs_by_doc.values()), "across", len(repairs_by_doc), "docs")
    for dname, c in sorted(per_doc_stats.items(), key=lambda kv: -sum(kv[1].values())):
        print(f"  {sum(c.values()):5d}  {dict(c)}  {dname}")

    if args.apply:
        store = Store(data_dir)
        vers, n = apply_wave6(store, repairs_by_doc, ctx)
        print(f"\nAPPLIED WAVE 6: {n} claims across {len(vers)} versions (v{min(vers)}..v{max(vers)})" if vers else "\nNo changes applied.")


if __name__ == "__main__":
    main()
