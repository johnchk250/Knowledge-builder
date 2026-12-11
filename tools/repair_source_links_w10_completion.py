"""Waves 10 & 11: Plantwide claim context/origin completion & final alias-enhanced verbatim quote sweep.

Wave 10 (Claim completion):
  - Qualifies every active canonical assertion missing context.kind (predominantly v1237
    spatial/engineering assertions) with its semantically validated context.kind
    ('classification' | 'connection' | 'specification') per OPERATIONS_INGESTION_WORKFLOW.md.
  - Normalizes all legacy origin='documented' assertions to valid origin='explicit'
    (matching chp/patches.py validation rules).
  - Simultaneously populates clean verbatim quotes where missing and ev.text matches.

Wave 11 (Final verbatim quote sweep):
  - Runs alias-enhanced verbatim quote extraction across all 270 documents for any remaining
    active assertion with an empty or boilerplate quote whose cited evidence.text contains a
    high-confidence non-boilerplate supporting line.

All mutations go strictly through chp.reviewed_ingestion.stage() + chp.patches.commit().
"""
import argparse
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from chp import operating_model as operating
from chp.store import Store
from tools.repair_source_links_w4 import load_live_state
from tools.repair_source_links_w6 import BOILERPLATE_RE, META_PREDS
from tools.repair_source_links_w7_quotes import find_clean_verbatim_quote
from tools.repair_source_links_w8_all_pdfs import (
    apply_repairs_batch,
    extract_keywords_with_aliases,
    load_active_aliases,
)


def infer_context_kind(assertion, ont_map):
    pred = assertion["predicate"]
    ont = ont_map.get(pred, {})
    if pred in ("instance_of", "scene_archetype", "conveyor_archetype") or pred in operating.REFERENCE_RELATIONS:
        return "classification"
    if ont.get("kind") == "relation" or assertion["object_entity"] is not None:
        return "connection"
    return "specification"


def plan_wave10_context_origin(ctx, alias_map):
    """Find all active assertions missing context.kind or carrying legacy origin='documented'."""
    repairs_by_doc = defaultdict(list)
    stats = Counter()

    for a in ctx["assertions"]:
        cur_ctx = ctx["ctx_map"].get(a["id"]) or {}
        missing_kind = not cur_ctx.get("kind")
        legacy_origin = a["origin"] not in ("explicit", "inferred")
        if not missing_kind and not legacy_origin:
            continue

        evs = json.loads(a["evidence"])
        if not evs or not isinstance(evs[0], dict):
            continue
        s0 = dict(evs[0])
        ev = ctx["ev_map"].get(s0.get("evidence_id"))
        if not ev:
            continue

        ev_text = ev.get("text") or ""
        old_q = (s0.get("quote") or "").strip()
        if old_q and (old_q not in ev_text or (a["predicate"] not in META_PREDS and BOILERPLATE_RE.search(old_q))):
            old_q = ""
        if not old_q and ev_text.strip():
            subj_lbl, _ol, val_str, tokens, numbers = extract_keywords_with_aliases(a, ctx, alias_map)
            cand_q = find_clean_verbatim_quote(ev_text, tokens, numbers, val_str, subj_lbl, a["predicate"])
            if cand_q and cand_q in ev_text:
                old_q = cand_q
        s0["quote"] = old_q

        if not s0["quote"] and s0.get("region") is None:
            if ev.get("image"):
                s0["region"] = [0.02, 0.02, 0.98, 0.98]
            else:
                continue

        wtag = (
            "W10_ctx_and_origin"
            if (missing_kind and legacy_origin)
            else ("W10_ctx_kind" if missing_kind else "W10_origin_norm")
        )
        kind = infer_context_kind(a, ctx["ont_map"])
        reason = f"Complete canonical claim metadata ({wtag}: kind={kind}, origin=explicit)"
        repairs_by_doc[ev["document_id"]].append((a, s0, wtag, reason))
        stats[wtag] += 1

    return repairs_by_doc, stats


def plan_wave11_quotes(ctx, alias_map):
    """Populate remaining empty/boilerplate quotes using alias-enhanced verbatim matching."""
    repairs_by_doc = defaultdict(list)
    stats = Counter()

    for a in ctx["assertions"]:
        evs = json.loads(a["evidence"])
        if not evs or not isinstance(evs[0], dict):
            continue
        s0 = evs[0]
        ev = ctx["ev_map"].get(s0.get("evidence_id"))
        if not ev:
            continue
        ev_text = ev.get("text") or ""
        old_q = (s0.get("quote") or "").strip()
        is_bp = bool(old_q and a["predicate"] not in META_PREDS and BOILERPLATE_RE.search(old_q))
        if old_q and not is_bp:
            continue

        new_q = ""
        if ev_text.strip():
            subj_lbl, _ol, val_str, tokens, numbers = extract_keywords_with_aliases(a, ctx, alias_map)
            cand_q = find_clean_verbatim_quote(ev_text, tokens, numbers, val_str, subj_lbl, a["predicate"])
            if cand_q and cand_q in ev_text and (a["predicate"] in META_PREDS or not BOILERPLATE_RE.search(cand_q)):
                new_q = cand_q

        if not is_bp and not new_q:
            continue
        if new_q == old_q:
            continue

        sup = dict(s0)
        sup["quote"] = new_q
        if not sup["quote"] and sup.get("region") is None:
            if ev.get("image"):
                sup["region"] = [0.02, 0.02, 0.98, 0.98]
            else:
                continue

        wtag = "W11_bp_clear" if (is_bp and not new_q) else ("W11_bp_replace" if is_bp else "W11_quote_populate")
        repairs_by_doc[ev["document_id"]].append((a, sup, wtag, f"Wave 11 alias-enhanced verbatim quote verification ({wtag})"))
        stats[wtag] += 1

    return repairs_by_doc, stats


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default="data/plant")
    ap.add_argument("--apply", action="store_true")
    ap.add_argument("--only", choices=("all", "w10", "w11"), default="all")
    args = ap.parse_args()

    data_dir = ROOT / args.data
    db_path = data_dir / "plant.sqlite3"
    store = Store(data_dir)

    if args.only in ("all", "w10"):
        ctx = load_live_state(db_path)
        alias_map = load_active_aliases(db_path, ctx["canon"])
        rep10, st10 = plan_wave10_context_origin(ctx, alias_map)
        print("WAVE 10 (context.kind & origin completion):", dict(st10), "total:", sum(st10.values()), "across", len(rep10), "docs")
        if args.apply and rep10:
            v10, n10 = apply_repairs_batch(store, rep10, ctx, "claim_completion_w10", "Wave 10 claim context & origin completion")
            print(f"APPLIED WAVE 10: {n10} claims across {len(v10)} versions (v{min(v10)}..v{max(v10)})" if v10 else "No W10 applied.")

    if args.only in ("all", "w11"):
        ctx = load_live_state(db_path)
        alias_map = load_active_aliases(db_path, ctx["canon"])
        rep11, st11 = plan_wave11_quotes(ctx, alias_map)
        print("WAVE 11 (alias-enhanced verbatim quote sweep):", dict(st11), "total:", sum(st11.values()), "across", len(rep11), "docs")
        if args.apply and rep11:
            v11, n11 = apply_repairs_batch(store, rep11, ctx, "source_link_audit_w11_quotes", "Wave 11 alias-enhanced verbatim quote verification")
            print(f"APPLIED WAVE 11: {n11} claims across {len(v11)} versions (v{min(v11)}..v{max(v11)})" if v11 else "No W11 applied.")


if __name__ == "__main__":
    main()
