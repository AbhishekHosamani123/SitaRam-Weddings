# Remove baked-in checkerboard background from logo.jpg -> transparent PNG.
# v2: checkerboard residue is neutral (spread<15) and bright; zero it fully.
# Warm artwork (gold/red/skin) has high spread and is kept opaque.
import sys
from PIL import Image

SRC = r"D:\Wedding website\Framer\logo.jpg"
OUT = r"D:\Wedding website\Framer\public\logo.png"

im = Image.open(SRC).convert("RGB")
px = im.load()
w, h = im.size

def alpha_for(r, g, b):
    mx, mn = max(r, g, b), min(r, g, b)
    spread, val = mx - mn, mx
    if spread < 15 and val > 200:
        return 0                    # checkerboard white/gray + jpeg noise
    if spread < 25 and val > 225:
        return 0                    # near-white noise
    if spread < 45 and val > 185:
        # anti-aliased edge between artwork and background: soften
        return max(60, min(220, int((spread - 15) * 255 / 30)))
    return 255

out = Image.new("RGBA", (w, h))
op = out.load()
for y in range(h):
    for x in range(w):
        r, g, b = px[x, y]
        a = alpha_for(r, g, b)
        op[x, y] = (r, g, b, a) if a else (255, 255, 255, 0)

bbox = out.getbbox()
if bbox:
    out = out.crop(bbox)

out.save(OUT)
print("saved", OUT, out.size)
