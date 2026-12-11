"""Read-only, bounded detail and full-page renders from immutable PDF source pages."""
import hashlib
import math
from pathlib import Path

_HASH_INDEX_CACHE = {}


def resolve_original_path(store, sha256, doc_name=''):
    """Locate original PDF in store.root/'originals' by SHA-256 or by matching filename/digest."""
    orig_dir = store.root / 'originals'
    direct = orig_dir / sha256
    if direct.is_file() and direct.stat().st_size > 0:
        return direct
    if not orig_dir.is_dir():
        raise ValueError('Original file is not present in data/plant/originals')
    # Check if user copied named PDFs (e.g. "175001-ISG-2.pdf" or "<sha256>.pdf") into originals/
    candidates = [orig_dir / f'{sha256}.pdf']
    if doc_name:
        candidates.append(orig_dir / doc_name)
    for cand in candidates:
        if cand.is_file() and cand.stat().st_size > 0:
            if hashlib.sha256(cand.read_bytes()).hexdigest() == sha256:
                try:
                    direct.hardlink_to(cand)
                except OSError:
                    direct.write_bytes(cand.read_bytes())
                return direct
    # Scan originals/ once per directory mtime in case PDFs were dropped in with custom names
    mtime = orig_dir.stat().st_mtime_ns
    cache_key = (str(orig_dir), mtime)
    idx = _HASH_INDEX_CACHE.get(cache_key)
    if idx is None:
        idx = {}
        for f in orig_dir.rglob('*'):
            if f.is_file() and f.stat().st_size > 0 and len(f.name) != 64:
                try:
                    h = hashlib.sha256(f.read_bytes()).hexdigest()
                    idx[h] = f
                except OSError:
                    pass
        _HASH_INDEX_CACHE.clear()
        _HASH_INDEX_CACHE[cache_key] = idx
    match = idx.get(sha256)
    if match and match.is_file():
        try:
            direct.hardlink_to(match)
        except OSError:
            direct.write_bytes(match.read_bytes())
        return direct
    raise ValueError('Original file is not present in data/plant/originals')


def render_page_png(store, evidence_id):
    """Serve cached page render from store.root/'renders', or auto-render on demand from originals/."""
    rows = store.rows(
        'SELECT e.page, e.image, d.sha256, d.name, d.media_type '
        'FROM evidence e JOIN documents d ON d.id=e.document_id WHERE e.id=?',
        (evidence_id,)
    )
    if not rows or not rows[0]['image']:
        raise ValueError('Rendered evidence not found')
    row = rows[0]
    render_dir = store.root / 'renders'
    render_path = render_dir / row['image']
    if render_path.is_file() and render_path.stat().st_size > 0:
        return render_path.read_bytes()
    if row['media_type'] != 'application/pdf':
        raise ValueError('Rendered page image is not present in this local folder')
    orig_path = resolve_original_path(store, row['sha256'], row['name'])
    import fitz
    with fitz.open(orig_path) as document:
        number = row['page']
        if not isinstance(number, int) or not 1 <= number <= len(document):
            raise ValueError('Source page not found')
        page = document[number - 1]
        scale = min(2.0, 1600 / max(page.rect.width, page.rect.height))
        pix = page.get_pixmap(matrix=fitz.Matrix(scale, scale), alpha=False)
        png = pix.tobytes('png')
    try:
        render_dir.mkdir(parents=True, exist_ok=True)
        render_path.write_bytes(png)
    except OSError:
        pass
    return png


def detail_png(store, evidence_id, region):
    """Render high-resolution cropped region on demand from originals/ (or fallback to page render)."""
    try:
        coordinates = [float(value) for value in region.split(',')]
    except (ValueError, AttributeError):
        raise ValueError('Region must contain four normalized coordinates') from None
    if (len(coordinates) != 4 or not all(math.isfinite(v) for v in coordinates)
            or not 0 <= coordinates[0] < coordinates[2] <= 1
            or not 0 <= coordinates[1] < coordinates[3] <= 1
            or min(coordinates[2]-coordinates[0], coordinates[3]-coordinates[1]) < .002):
        raise ValueError('Invalid source region')
    rows = store.rows('SELECT e.page, e.image, d.sha256, d.name, d.media_type FROM evidence e '
                      'JOIN documents d ON d.id=e.document_id WHERE e.id=?', (evidence_id,))
    if not rows or rows[0]['media_type'] != 'application/pdf':
        raise ValueError('PDF evidence not found')
    row = rows[0]
    import fitz
    try:
        orig_path = resolve_original_path(store, row['sha256'], row['name'])
        with fitz.open(orig_path) as document:
            number = row['page']
            if not isinstance(number, int) or not 1 <= number <= len(document):
                raise ValueError('Source page not found')
            page = document[number-1]
            bounds = page.rect
            clip = fitz.Rect(coordinates[0]*bounds.width, coordinates[1]*bounds.height,
                             coordinates[2]*bounds.width, coordinates[3]*bounds.height)
            scale = min(8, 1800/max(clip.width, clip.height))
            return page.get_pixmap(matrix=fitz.Matrix(scale, scale), clip=clip,
                                   colorspace=fitz.csRGB, alpha=False).tobytes('png')
    except ValueError:
        # Fallback: if original PDF is missing but full-page render PNG exists in renders/, crop from it!
        if row['image']:
            render_path = store.root / 'renders' / row['image']
            if render_path.is_file():
                with fitz.open(render_path) as img_doc:
                    page = img_doc[0]
                    bounds = page.rect
                    clip = fitz.Rect(coordinates[0]*bounds.width, coordinates[1]*bounds.height,
                                     coordinates[2]*bounds.width, coordinates[3]*bounds.height)
                    return page.get_pixmap(clip=clip, colorspace=fitz.csRGB, alpha=False).tobytes('png')
        raise
