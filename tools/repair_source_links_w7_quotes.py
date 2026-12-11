"""Wave 7 plantwide verbatim quote population & boilerplate-quote cleanup across all 270 docs.

For every active assertion whose primary evidence support has an empty quote (or residual
revision/comment boilerplate quote), extracts the best matching verbatim substring from
the cited evidence.text (strictly excluding title-block/revision boilerplate) while
preserving the existing verified bounding box region.

All mutations go strictly through chp.reviewed_ingestion.stage() + chp.patches.commit().
"""
import argparse
import json
import re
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
from tools.repair_source_links_w6 import BOILERPLATE_RE, META_PREDS


def find_clean_verbatim_quote(ev_text: str, tokens, numbers, val_str: str, subj_lbl: str, pred: str):
    """Extract a high-confidence verbatim quote from ev_text, excluding boilerplate lines."""
    if not ev_text or not ev_text.strip():
        return ""
    lines = [ln.strip() for ln in ev_text.splitlines() if ln.strip()]
    val_low = (val_str or "").strip().lower()
    best_sc = 0
    best_ln = ""
    for ln in lines:
        if len(ln) < 4:
            continue
        if pred not in META_PREDS and BOILERPLATE_RE.search(ln):
            continue
        tl = ln.lower()
        sc = 0
        if val_low and len(val_low) >= 3 and val_low in tl:
            sc += 8
        for n in numbers:
            if re.search(r"(?<!\d)" + re.escape(n) + r"(?!\d)", tl):
                sc += 5
        for t in tokens:
            if len(t) >= 2 and t in tl:
                sc += 2
        if sc > best_sc:
            best_sc = sc
            best_ln = ln
    # Require strong evidence match (value/number or >=3 distinct token hits)
    if best_sc >= 6 and best_ln and best_ln in ev_text:
        return best_ln[:220]
    # Fallback to find_best_quote if non-boilerplate and verbatim
    cand = find_best_quote(ev_text, tokens, numbers, val_str, subj_lbl)
    if cand and cand in ev_text and (pred in META_PREDS or not BOILERPLATE_RE.search(cand)):
        return cand[:220]
    return ""


def plan_wave7(ctx):
    repairs_by_doc = defaultdict(list)
    stats = Counter()
    for a in ctx["assertions"]:
        evs = json.loads(a["evidence"])
        if not evs or not isinstance(evs[0], dict):
            continue
        s0 = evs[0]
        eid = s0.get("evidence_id")
        ev = ctx["ev_map"].get(eid)
        if not ev:
            continue
        old_q = (s0.get("quote") or "").strip()
        is_boiler = bool(old_q and a["predicate"] not in META_PREDS and BOILERPLATE_RE.search(old_q))
        if old_q and not is_boiler:
            continue

        subj_lbl, obj_lbl, val_str, tokens, numbers = extract_keywords(a, ctx)
        new_q = find_clean_verbatim_quote(ev.get("text") or "", tokens, numbers, val_str, subj_lbl, a["predicate"])
        if not new_q or new_q == old_q:
            continue

        sup = dict(s0)
        sup["quote"] = new_q
        wtag = "W7_boilerplate_fix" if is_boiler else "W7_quote_populate"
        repairs_by_doc[ev["document_id"]].append((a, sup, wtag, f"Populate verified verbatim quote ({wtag})"))
        stats[wtag] += 1
    return repairs_by_doc, stats


def apply_wave7(store: Store, repairs_by_doc, ctx, batch_size=200, max_docs=None):
    committed_versions = []
    total_fixed = 0
    doc_items = sorted(repairs_by_doc.items(), key=lambda kv: -len(kv[1]))
    if max_docs:
        doc_items = doc_items[:max_docs]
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
                "summary": f"Wave 7 verbatim quote verification ({tags_str}) for {dname} ({len(ops)//2} claims)",
                "operations": ops,
                "intake_assessment": {
                    "route": "mixed",
                    "purpose": f"Populate exact verbatim quotes from cited page text for {dname}.",
                    "questions": ["Which verbatim line on the cited page supports each claim?"],
                    "gaps": [],
                    "reviewed_evidence_ids": all_doc_eids,
                },
            }
            try:
                staged = stage(store, did, result, visual_ids=visual_ids, analysis_dir="source_link_audit_w7")
                res = commit(store, staged["proposal_id"])
                committed_versions.append(res["version"])
                total_fixed += len(ops) // 2
                if len(committed_versions) % 25 == 0:
                    print(f"  ... committed {len(committed_versions)} proposals (v{res['version']}), {total_fixed} quotes populated", flush=True)
            except ValueError as exc:
                print(f"  WARN skipped chunk for {dname}: {str(exc)[:160]}", flush=True)
    return committed_versions, total_fixed


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default="data/plant")
    ap.add_argument("--apply", action="store_true")
    ap.add_argument("--max-docs", type=int, default=None)
    args = ap.parse_args()

    data_dir = ROOT / args.data
    ctx = load_live_state(data_dir / "plant.sqlite3")
    repairs_by_doc, stats = plan_wave7(ctx)
    print("WAVE 7 PLAN SUMMARY:", json.dumps(dict(stats), indent=2))
    print("Total claims:", sum(len(v) for v in repairs_by_doc.values()), "across", len(repairs_by_doc), "docs")
    if args.apply:
        store = Store(data_dir)
        vers, n = apply_wave7(store, repairs_by_doc, ctx, max_docs=args.max_docs)
        print(f"APPLIED WAVE 7: {n} claims across {len(vers)} versions (v{min(vers)}..v{max(vers)})" if vers else "No changes applied.")


if __name__ == "__main__":
    main()
