"""
Pre-generate the resized images that Framer's srcsets ask for.

The Ram Mandir pages request images such as

    /mirror/framerusercontent.com/images/<file>?scale-down-to=1024

On Framer's CDN that returns a copy whose longest side is at most 1024 px.
Static hosting ignores the query string, so every one of those requests used
to download the full-size original (up to 4096 px) - the biggest share of a
wedding page's weight on phones.

This script finds every <file>?scale-down-to=N referenced in the generated
pages/bundles and writes a WebP copy scaled to N into

    public/mirror/framerusercontent.com/images/_sd/<N>/<file>.webp

worker.mjs serves that copy for the matching URL (only to browsers that
accept WebP; anything else still gets the original). Variants that would not
be meaningfully smaller than the original are skipped.

Run after adding/changing template images:   python -I _tools/make_image_variants.py
Requires Pillow. Idempotent: existing variants are left alone unless --force.
"""
import os
import re
import sys

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PUBLIC = os.path.join(ROOT, "public")
IMAGES = os.path.join(PUBLIC, "mirror", "framerusercontent.com", "images")
OUT = os.path.join(IMAGES, "_sd")
REF_RE = re.compile(rb"framerusercontent\.com/images/([A-Za-z0-9._-]+\.(?:webp|png|jpe?g))\?scale-down-to=(\d+)")
SCAN_EXT = (".html", ".mjs", ".js")
MIN_SAVING = 0.15  # keep a variant only if it is at least 15 % smaller (bytes)
QUALITY = 84
# The Framer runtime also builds scale-down-to URLs at run time (not visible in
# the static sources), always from this ladder - pre-make those too.
STANDARD_SIZES = (160, 512, 1024, 2048, 4096)


def referenced():
    refs = set()
    for base, dirs, files in os.walk(PUBLIC):
        if os.sep + "_sd" in base:
            continue
        for name in files:
            if not name.endswith(SCAN_EXT):
                continue
            with open(os.path.join(base, name), "rb") as fh:
                for m in REF_RE.finditer(fh.read()):
                    refs.add((m.group(1).decode(), int(m.group(2))))
    for name in {n for n, _ in refs}:
        for size in STANDARD_SIZES:
            refs.add((name, size))
    return refs


def main():
    force = "--force" in sys.argv
    made = skipped = missing = 0
    saved = 0
    for name, n in sorted(referenced()):
        src = os.path.join(IMAGES, name)
        if not os.path.isfile(src):
            missing += 1
            continue
        dst = os.path.join(OUT, str(n), name + ".webp")
        if os.path.isfile(dst) and not force:
            continue
        with Image.open(src) as im:
            w, h = im.size
            longest = max(w, h)
            if n >= longest:
                skipped += 1  # Framer serves the original when it is already small enough
                continue
            scale = n / longest
            size = (max(1, round(w * scale)), max(1, round(h * scale)))
            has_alpha = im.mode in ("RGBA", "LA") or (im.mode == "P" and "transparency" in im.info)
            img = im.convert("RGBA" if has_alpha else "RGB").resize(size, Image.LANCZOS)
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            img.save(dst, "WEBP", quality=QUALITY, method=6)
        before = os.path.getsize(src)
        after = os.path.getsize(dst)
        if after > before * (1 - MIN_SAVING):
            os.remove(dst)  # not meaningfully smaller - keep serving the original
            skipped += 1
            continue
        saved += before - after
        made += 1
        print(f"{name} @{n}: {before // 1024} KiB -> {after // 1024} KiB")
    print(f"variants made: {made}, skipped: {skipped}, missing source: {missing}, bytes saved per full set: {saved // 1024} KiB")


if __name__ == "__main__":
    main()
