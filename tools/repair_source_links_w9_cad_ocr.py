"""Wave 9: High-resolution tiled WinRT OCR spatial verification for vector/SHX CAD drawings.

Renders cited pages of PDFs with remaining full-sheet/null regions into overlapping high-res
tiles via PyMuPDF, runs Windows built-in WinRT OCR (Windows.Media.Ocr.OcrEngine) in batches,
caches per-page normalized word bounding boxes under tmp/winrt_ocr_cache/, and tightens
matching CAD callouts, equipment tags, connection spans, and table rows into verified focused
bounding boxes [x0,y0,x1,y1].

Strict integrity guarantees:
  - Never fabricates quotes from OCR text (only preserves or extracts verbatim ev.text substrings).
  - Requires high-confidence tag/value/number match (>= 8 pts) and excludes approval-stamp boilerplate.
  - All mutations go strictly through chp.reviewed_ingestion.stage() + chp.patches.commit().
"""
import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
import json
import re
import subprocess
import sys
import tempfile
from collections import Counter, defaultdict
from pathlib import Path

import pymupdf

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from chp.store import Store
from tools.repair_source_links_w4 import load_live_state
from tools.repair_source_links_w6 import BOILERPLATE_RE, META_PREDS
from tools.repair_source_links_w8_all_pdfs import (
    EXTRA_STOPWORDS,
    TAG_TOKEN_RE,
    apply_repairs_batch,
    extract_keywords_with_aliases,
    get_orig_path,
    load_active_aliases,
)

PS_BATCH_OCR = r'''
param([string]$InputJson, [string]$OutputJson)
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
})[0]
Function Await($WinRtTask, $ResultType) {
    $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
    $netTask = $asTask.Invoke($null, @($WinRtTask))
    $netTask.Wait(-1) | Out-Null
    $netTask.Result
}
[Windows.Storage.StorageFile, Windows.Storage, ContentType=WindowsRuntime] | Out-Null
[Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType=WindowsRuntime] | Out-Null
[Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType=WindowsRuntime] | Out-Null

$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
$items = Get-Content -Raw -Path $InputJson | ConvertFrom-Json
$out = @{}
foreach ($item in $items) {
    $imgPath = $item.path
    $key = $item.key
    try {
        $file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($imgPath)) ([Windows.Storage.StorageFile])
        $stream = Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
        $decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
        $bitmap = Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
        $res = Await ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
        $w = [double]$bitmap.PixelWidth
        $h = [double]$bitmap.PixelHeight
        $words = New-Object System.Collections.ArrayList
        foreach ($ln in $res.Lines) {
            foreach ($wd in $ln.Words) {
                $r = $wd.BoundingRect
                [void]$words.Add(@(
                    [math]::Round($r.X / $w, 5),
                    [math]::Round($r.Y / $h, 5),
                    [math]::Round(($r.X + $r.Width) / $w, 5),
                    [math]::Round(($r.Y + $r.Height) / $h, 5),
                    $wd.Text
                ))
            }
        }
        $out[$key] = $words
        $stream.Dispose()
    } catch {
        $out[$key] = @()
    }
}
$out | ConvertTo-Json -Depth 5 -Compress | Set-Content -Path $OutputJson -Encoding UTF8
'''

TAG_PREFIXES = (
    "eac|eba|uef|uee|ead|eae|eaf|ebd|ebc|ebb|uax|kf|tt|dfdsc|dfdsp|dfds|bc|tp|"
    "sul|vgf|de|sp|mcc|fd|fg|qb|cv|ral|es|sw|pw|dw|bf|cr|pc|hc|gt|rg"
)
SHX_I_RE = re.compile(rf"\b({TAG_PREFIXES})-([il]{{1,2}})([ab]?)\b", re.I)
SHX_8_RE = re.compile(rf"\b(eac|eba|bc)-(\d+)8\b", re.I)
CAD_TITLE_RE = re.compile(
    r"(drawing updated as per|customer comments|bhel job no|status of drg|"
    r"supersedes|package vendor|customer drawing no|sheet \d+ of \d+)",
    re.I,
)


def normalize_ocr_text(txt: str) -> str:
    """Normalize common AutoCAD SHX OCR dash/glyph confusions for matching only."""
    t = txt.lower()
    t = re.sub(r"[—–−_]+", "-", t)
    t = re.sub(r"-{2,}", "-", t)
    variants = [t]
    # eac-ia -> eac-1a, eac-ii -> eac-11, ead-i -> ead-1
    t1 = SHX_I_RE.sub(lambda m: f"{m.group(1)}-{'1' * len(m.group(2))}{m.group(3)}", t)
    if t1 != t:
        variants.append(t1)
    # eac-28 -> eac-2b, eac-58 -> eac-5b
    t2 = SHX_8_RE.sub(lambda m: f"{m.group(1)}-{m.group(2)}b", t1)
    if t2 != t1:
        variants.append(t2)
    return " | ".join(variants)


def grid_for_page(w: float, h: float):
    mx = max(w, h)
    if mx >= 1200:
        return (3, 2, 2000.0) if w >= h else (2, 3, 2000.0)
    if mx >= 700:
        return (2, 2, 1800.0)
    return (1, 2, 1700.0) if h > w else (2, 1, 1700.0)


def dedupe_and_segment_words(words):
    """Deduplicate overlap-tile words and group into horizontal spatial segments."""
    if not words:
        return []
    # Keep longest word when two boxes overlap tightly
    deduped = []
    for w in sorted(words, key=lambda x: (-len(x[4]), x[1], x[0])):
        cx = 0.5 * (w[0] + w[2])
        cy = 0.5 * (w[1] + w[3])
        dup = False
        for d in deduped:
            dcx = 0.5 * (d[0] + d[2])
            dcy = 0.5 * (d[1] + d[3])
            if abs(cx - dcx) < 0.008 and abs(cy - dcy) < 0.006:
                dup = True
                break
        if not dup:
            deduped.append(w)

    y_tol = 0.010
    x_gap = 0.055
    rows = []
    for wd in sorted(deduped, key=lambda x: (round(x[1] / y_tol), x[0])):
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
        if not txt or len(txt) < 2:
            continue
        x0 = max(0.0, min(wd[0] for wd in seg))
        y0 = max(0.0, min(wd[1] for wd in seg))
        x1 = min(1.0, max(wd[2] for wd in seg))
        y1 = min(1.0, max(wd[3] for wd in seg))
        if x1 > x0 and y1 > y0:
            indexed.append([txt, [round(x0, 4), round(y0, 4), round(x1, 4), round(y1, 4)]])
    return indexed


def ocr_pages_batch(page_jobs, orig_dir: Path, cache_dir: Path, chunk_pages: int = 8, workers: int = 4):
    """Run parallel batched tiled WinRT OCR for uncached (sha, page) jobs and return {(sha, page): segs}."""
    cache_dir.mkdir(parents=True, exist_ok=True)
    result = {}
    todo = []
    for sha, pg in sorted(set(page_jobs)):
        cf = cache_dir / f"{sha}_p{pg}.json"
        if cf.is_file():
            try:
                result[(sha, pg)] = json.loads(cf.read_text(encoding="utf-8"))
                continue
            except Exception:
                pass
        todo.append((sha, pg))

    if not todo:
        return result

    print(f"Running tiled WinRT OCR on {len(todo)} uncached CAD pages ({len(result)} cached, {workers} workers)...", flush=True)
    chunks = [todo[i : i + chunk_pages] for i in range(0, len(todo), chunk_pages)]

    def _run_chunk(chunk_idx: int, batch):
        chunk_res = {}
        with tempfile.TemporaryDirectory(prefix=f"chp_winrt_ocr_{chunk_idx}_") as td:
            td_path = Path(td)
            ps_file = td_path / "batch_ocr.ps1"
            ps_file.write_text(PS_BATCH_OCR, encoding="utf-8")
            tiles_meta = []
            page_tiles = defaultdict(list)

            by_sha = defaultdict(list)
            for sha, pg in batch:
                by_sha[sha].append(pg)

            for sha, pgs in by_sha.items():
                pdf_p = get_orig_path(orig_dir, sha)
                if not pdf_p:
                    for pg in pgs:
                        chunk_res[(sha, pg)] = []
                    continue
                try:
                    doc = pymupdf.open(str(pdf_p))
                except Exception:
                    for pg in pgs:
                        chunk_res[(sha, pg)] = []
                    continue
                for pg in pgs:
                    if pg < 1 or pg > len(doc):
                        chunk_res[(sha, pg)] = []
                        continue
                    page = doc[pg - 1]
                    rect = page.rect
                    if rect.width <= 0 or rect.height <= 0:
                        chunk_res[(sha, pg)] = []
                        continue
                    nx, ny, target_px = grid_for_page(rect.width, rect.height)
                    ov = 0.04
                    for iy in range(ny):
                        for ix in range(nx):
                            tx0 = max(0.0, ix / nx - ov)
                            ty0 = max(0.0, iy / ny - ov)
                            tx1 = min(1.0, (ix + 1) / nx + ov)
                            ty1 = min(1.0, (iy + 1) / ny + ov)
                            clip = pymupdf.Rect(
                                rect.width * tx0, rect.height * ty0, rect.width * tx1, rect.height * ty1
                            )
                            zoom = min(4.5, target_px / max(1.0, clip.width))
                            pix = page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), clip=clip, alpha=False)
                            key = f"{sha[:12]}_p{pg}_{ix}_{iy}"
                            tp = td_path / f"{key}.png"
                            pix.save(str(tp))
                            entry = {"key": key, "path": str(tp), "box": [tx0, ty0, tx1, ty1]}
                            tiles_meta.append(entry)
                            page_tiles[(sha, pg)].append(entry)
                doc.close()

            if tiles_meta:
                in_json = td_path / "in.json"
                out_json = td_path / "out.json"
                in_json.write_text(json.dumps(tiles_meta), encoding="utf-8")
                subprocess.run(
                    [
                        "powershell", "-NoProfile", "-ExecutionPolicy", "Bypass",
                        "-File", str(ps_file),
                        "-InputJson", str(in_json),
                        "-OutputJson", str(out_json),
                    ],
                    check=True,
                )
                raw = json.loads(out_json.read_text(encoding="utf-8-sig"))
                for (sha, pg), tlist in page_tiles.items():
                    all_words = []
                    for t in tlist:
                        tx0, ty0, tx1, ty1 = t["box"]
                        tw, th = tx1 - tx0, ty1 - ty0
                        for wx0, wy0, wx1, wy1, txt in raw.get(t["key"], []):
                            all_words.append((
                                round(tx0 + wx0 * tw, 4),
                                round(ty0 + wy0 * th, 4),
                                round(tx0 + wx1 * tw, 4),
                                round(ty0 + wy1 * th, 4),
                                str(txt),
                            ))
                    segs = dedupe_and_segment_words(all_words)
                    chunk_res[(sha, pg)] = segs
                    (cache_dir / f"{sha}_p{pg}.json").write_text(json.dumps(segs), encoding="utf-8")
        return len(batch), chunk_res

    done = 0
    with ThreadPoolExecutor(max_workers=workers) as ex:
        futs = [ex.submit(_run_chunk, idx, ch) for idx, ch in enumerate(chunks)]
        for fut in as_completed(futs):
            n_pg, chunk_res = fut.result()
            result.update(chunk_res)
            done += n_pg
            if done % 32 == 0 or done == len(todo):
                print(f"  OCR progress: {done}/{len(todo)} pages", flush=True)
    return result


def extract_entity_tags(eid, ctx, alias_map):
    """Extract distinctive tag tokens (e.g. eac-1a, uef-3, dfdsc-1a, mcc-2) for a single entity."""
    if not eid:
        return set()
    tags = set()
    texts = [ctx["ent_map"].get(eid, "")] + list(alias_map.get(eid, ()))
    for txt in texts:
        if len(txt) > 65:
            continue
        for tok in re.findall(r"[A-Za-z0-9][A-Za-z0-9\-/]{1,}", txt):
            tl = tok.lower()
            if TAG_TOKEN_RE.match(tok) and tl not in EXTRA_STOPWORDS and len(tl) >= 3:
                tags.add(tl)
                if "-" in tl:
                    tags.add(tl.replace("-", " "))
    return tags


def score_ocr_segment(norm_txt: str, box, subj_tags, obj_tags, tokens, numbers, val_low: str, pred: str, claim_low: str = ""):
    if pred not in META_PREDS:
        if BOILERPLATE_RE.search(norm_txt) or CAD_TITLE_RE.search(norm_txt):
            return 0, False, False
        # Exclude standard CAD lower-right title/revision block zone for technical claims
        if box[0] >= 0.48 and box[1] >= 0.83:
            return 0, False, False
    sc = 0
    hit_subj = False
    hit_obj = False
    for tg in subj_tags:
        if re.search(r"(?<![a-z0-9])" + re.escape(tg) + r"(?![a-z0-9])", norm_txt):
            sc += 10
            hit_subj = True
            break
    for tg in obj_tags:
        if re.search(r"(?<![a-z0-9])" + re.escape(tg) + r"(?![a-z0-9])", norm_txt):
            sc += 8
            hit_obj = True
            break
    # Disambiguate CHP vs AHP / LHP plant-area prefixes (e.g. CHP MCC-2 vs AHP MCC-2)
    if "chp" in claim_low and "ahp" not in claim_low and re.search(r"\bahp\b", norm_txt) and not re.search(r"\bchp\b", norm_txt):
        return 0, False, False
    if "ahp" in claim_low and "chp" not in claim_low and re.search(r"\bchp\b", norm_txt) and not re.search(r"\bahp\b", norm_txt):
        return 0, False, False
    if val_low and len(val_low) >= 3 and val_low in norm_txt:
        sc += 8
    num_hits = 0
    for n in numbers:
        if re.search(r"(?<!\d)" + re.escape(n) + r"(?!\d)", norm_txt):
            sc += 5
            num_hits += 1
            if num_hits >= 2:
                break
    tok_hits = 0
    for t in tokens:
        if len(t) >= 3 and t in norm_txt:
            sc += 2
            tok_hits += 1
            if tok_hits >= 3:
                break
    return sc, hit_subj, hit_obj


def match_ocr_region(norm_segs, subj_tags, obj_tags, tokens, numbers, val_str: str, pred: str, claim_low: str = ""):
    if not norm_segs:
        return None
    val_low = (val_str or "").strip().lower()
    scored = []
    best_subj_idx = None
    best_subj_sc = 0
    best_obj_idx = None
    best_obj_sc = 0

    for i, (_raw, norm_txt, box) in enumerate(norm_segs):
        sc, hs, ho = score_ocr_segment(norm_txt, box, subj_tags, obj_tags, tokens, numbers, val_low, pred, claim_low)
        scored.append(sc)
        if hs and sc > best_subj_sc:
            best_subj_sc = sc
            best_subj_idx = i
        if ho and not hs and sc > best_obj_sc:
            best_obj_sc = sc
            best_obj_idx = i

    best_idx = max(range(len(scored)), key=lambda i: scored[i])
    best_sc = scored[best_idx]
    if best_sc < 8:
        return None

    # For directional connections where BOTH subject and object tags appear nearby on the same CAD sheet,
    # frame both endpoints cleanly if the combined box stays focused (< 0.42 area).
    if best_subj_idx is not None and best_obj_idx is not None and best_subj_idx != best_obj_idx:
        sb = norm_segs[best_subj_idx][2]
        ob = norm_segs[best_obj_idx][2]
        ux0 = max(0.0, min(sb[0], ob[0]) - 0.025)
        uy0 = max(0.0, min(sb[1], ob[1]) - 0.02)
        ux1 = min(1.0, max(sb[2], ob[2]) + 0.025)
        uy1 = min(1.0, max(sb[3], ob[3]) + 0.02)
        uarea = (ux1 - ux0) * (uy1 - uy0)
        if 0.002 <= uarea < 0.38 and (ux1 - ux0) <= 0.55:
            return [round(ux0, 4), round(uy0, 4), round(ux1, 4), round(uy1, 4)]

    # Otherwise build a tight callout/row cluster around best_idx
    bx0, by0, bx1, by1 = norm_segs[best_idx][2]
    dx_pad, dy_pad = 0.055, 0.038
    cluster = [norm_segs[best_idx][2]]
    for i, (_raw, norm_txt, box) in enumerate(norm_segs):
        if i == best_idx:
            continue
        if pred not in META_PREDS and (BOILERPLATE_RE.search(norm_txt) or CAD_TITLE_RE.search(norm_txt) or (box[0] >= 0.48 and box[1] >= 0.83)):
            continue
        x0, y0, x1, y1 = box
        if (y0 <= by1 + dy_pad and y1 >= by0 - dy_pad) and (x0 <= bx1 + dx_pad and x1 >= bx0 - dx_pad):
            cluster.append(box)

    cx0 = max(0.0, min(b[0] for b in cluster) - 0.015)
    cy0 = max(0.0, min(b[1] for b in cluster) - 0.015)
    cx1 = min(1.0, max(b[2] for b in cluster) + 0.015)
    cy1 = min(1.0, max(b[3] for b in cluster) + 0.015)
    area = (cx1 - cx0) * (cy1 - cy0)
    if area >= 0.30 or (cx1 - cx0) > 0.52:
        cx0 = max(0.0, bx0 - 0.03)
        cy0 = max(0.0, by0 - 0.022)
        cx1 = min(1.0, bx1 + 0.03)
        cy1 = min(1.0, by1 + 0.022)
        area = (cx1 - cx0) * (cy1 - cy0)

    if area >= 0.42 or (cx1 - cx0) < 0.025 or (cy1 - cy0) < 0.012:
        return None
    return [round(cx0, 4), round(cy0, 4), round(cx1, 4), round(cy1, 4)]


def plan_wave9(ctx, alias_map, orig_dir: Path, cache_dir: Path, min_doc_claims: int = 1):
    # Identify all assertions still having full/null region
    cands = []
    doc_fn_counts = Counter()
    for a in ctx["assertions"]:
        evs = json.loads(a["evidence"])
        if not evs or not isinstance(evs[0], dict):
            continue
        s0 = evs[0]
        ev = ctx["ev_map"].get(s0.get("evidence_id"))
        if not ev or not ev.get("image"):
            continue
        reg = s0.get("region")
        is_fn = (
            reg is None
            or not isinstance(reg, list)
            or len(reg) != 4
            or (reg[2] - reg[0]) * (reg[3] - reg[1]) >= 0.65
        )
        if not is_fn:
            continue
        doc_fn_counts[ev["document_id"]] += 1
        cands.append((a, s0, ev))

    page_jobs = []
    filtered_cands = []
    for a, s0, ev in cands:
        did = ev["document_id"]
        if doc_fn_counts[did] < min_doc_claims:
            continue
        sha = ctx["doc_map"][did]["sha256"]
        page_jobs.append((sha, ev["page"]))
        filtered_cands.append((a, s0, ev, sha))

    ocr_map = ocr_pages_batch(page_jobs, orig_dir, cache_dir)
    # Pre-normalize segments once per page
    norm_map = {
        k: [(txt, normalize_ocr_text(txt), box) for txt, box in segs]
        for k, segs in ocr_map.items()
    }

    repairs_by_doc = defaultdict(list)
    stats = Counter()
    per_doc_stats = defaultdict(Counter)

    for a, s0, ev, sha in filtered_cands:
        norm_segs = norm_map.get((sha, ev["page"]))
        if not norm_segs:
            continue
        subj = ctx["canon"](a["subject"])
        obj = ctx["canon"](a["object_entity"]) if a["object_entity"] else None
        subj_tags = extract_entity_tags(subj, ctx, alias_map)
        obj_tags = extract_entity_tags(obj, ctx, alias_map)
        _sl, _ol, val_str, tokens, numbers = extract_keywords_with_aliases(a, ctx, alias_map)
        claim_low = f"{_sl} {_ol} {val_str}".lower()

        new_reg = match_ocr_region(norm_segs, subj_tags, obj_tags, tokens, numbers, val_str, a["predicate"], claim_low)
        if new_reg is None:
            continue

        old_q = (s0.get("quote") or "").strip()
        if old_q and (old_q not in (ev.get("text") or "") or (a["predicate"] not in META_PREDS and BOILERPLATE_RE.search(old_q))):
            old_q = ""

        wtag = "W9_ocr_null_to_tight" if s0.get("region") is None else "W9_ocr_full_to_tight"
        sup = {"evidence_id": s0["evidence_id"], "quote": old_q, "region": new_reg}
        repairs_by_doc[ev["document_id"]].append((a, sup, wtag, f"Wave 9 tiled WinRT OCR CAD verification ({wtag})"))
        stats[wtag] += 1
        per_doc_stats[ctx["doc_map"][ev["document_id"]]["name"]][wtag] += 1

    return repairs_by_doc, stats, per_doc_stats


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default="data/plant")
    ap.add_argument("--apply", action="store_true")
    ap.add_argument("--min-doc-claims", type=int, default=1)
    args = ap.parse_args()

    data_dir = ROOT / args.data
    db_path = data_dir / "plant.sqlite3"
    orig_dir = data_dir / "originals"
    cache_dir = ROOT / "tmp" / "winrt_ocr_cache"

    ctx = load_live_state(db_path)
    alias_map = load_active_aliases(db_path, ctx["canon"])

    repairs_by_doc, stats, per_doc_stats = plan_wave9(ctx, alias_map, orig_dir, cache_dir, min_doc_claims=args.min_doc_claims)
    print("\nWAVE 9 (TILED WINRT OCR CAD) SUMMARY:", json.dumps(dict(stats), indent=2))
    print("Total claims to tighten:", sum(stats.values()), "across", len(repairs_by_doc), "docs")
    for dname, c in sorted(per_doc_stats.items(), key=lambda kv: -sum(kv[1].values()))[:35]:
        print(f"  {sum(c.values()):5d}  {dict(c)}  {dname}")

    if args.apply and repairs_by_doc:
        store = Store(data_dir)
        vers, n = apply_repairs_batch(store, repairs_by_doc, ctx, "source_link_audit_w9_ocr", "Wave 9 tiled OCR CAD verification")
        print(f"\nAPPLIED WAVE 9: {n} claims across {len(vers)} versions (v{min(vers)}..v{max(vers)})" if vers else "\nNo Wave 9 changes applied.")


if __name__ == "__main__":
    main()
