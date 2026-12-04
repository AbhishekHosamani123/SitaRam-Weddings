"""Put a couple's names on the signs in the Baraat hero video.

The groom and bride walk across the frame holding white signs that read
"RAM" and "SITA". For every frame this script:
  1. finds each sign's paper (near-white pixels fenced off by the dark outline),
     and takes the convex hull of its pieces as the sign outline (the groom's
     arm splits his sign in two),
  2. erases the old orange letters (never touching arms, hands or sleeves),
  3. draws the new name at the sign's angle, only on paper pixels, so arms and
     hands that cross the sign stay in front of the text.

Usage (from anywhere):
    python -I rename_signs.py <in.mp4> <out_dir> <GROOM> <BRIDE> [font.ttf]

Writes <out_dir>/hero.mp4 (1080p), hero-720.mp4 and hero-poster.jpg.
Needs opencv-python, pillow, numpy and ffmpeg on PATH.
"""
import os
import subprocess
import sys

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

SRC, OUT, GROOM, BRIDE = sys.argv[1:5]
FONT = sys.argv[5] if len(sys.argv) > 5 else "C:/Windows/Fonts/constanb.ttf"
TEXT_RGB = (206, 84, 32)
EDGE_RGB = (168, 58, 22)

os.makedirs(OUT, exist_ok=True)
K3 = np.ones((3, 3), np.uint8)
K5 = np.ones((5, 5), np.uint8)
BIG = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (int(os.environ.get("ARM_PX", "31")),) * 2)


SKIN = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (15, 15))
CLOSE = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (int(os.environ.get("CLOSE_PX", "17")),) * 2)


def redish(frame):
    hsv = cv2.cvtColor(frame, cv2.COLOR_BGR2HSV)
    h, s, _ = cv2.split(hsv)
    return (((h <= 15) | (h >= 168)) & (s > 100)).astype(np.uint8)


def masks(frame):
    hsv = cv2.cvtColor(frame, cv2.COLOR_BGR2HSV)
    h, s, v = cv2.split(hsv)
    letters = ((h >= 5) & (h <= 15) & (s > 110) & (v > 100)).astype(np.uint8)
    outline = cv2.dilate((v < 190).astype(np.uint8), K5)
    paper = ((s < 60) & (v > 215) & (outline == 0)).astype(np.uint8)
    # sleeves / dress: deep red, embroidery holes closed so gold stitches count as arm
    red = (((h <= 4) | (h >= 168)) & (s > 120)).astype(np.uint8)
    arm = cv2.dilate(cv2.morphologyEx(red, cv2.MORPH_CLOSE, np.ones((21, 21), np.uint8)), K3, iterations=2)
    return letters, paper, arm


def find_signs(paper, letters):
    n, lab, st, _ = cv2.connectedComponentsWithStats(paper, 8)
    pieces = []
    for i in range(1, n):
        x, y, w, h, a = st[i]
        if a < 4000 or w > 700 or h > 500:
            continue
        # a sign piece has letters inside its bounding box
        if letters[y:y + h, x:x + w].sum() < 200:
            continue
        pieces.append([x, x + w, (lab == i)])
    pieces.sort(key=lambda p: p[0])
    groups = []
    for p in pieces:
        if groups and p[0] - groups[-1][1] < 110:
            groups[-1][1] = max(groups[-1][1], p[1])
            groups[-1][2] = groups[-1][2] | p[2]
        else:
            groups.append(p)
    out = []
    for _, _, m in groups:
        pts = cv2.findNonZero(m.astype(np.uint8))
        hull = cv2.convexHull(pts)
        rect = cv2.minAreaRect(hull)
        out.append((hull, rect))
    return out


def norm_rect(rect):
    (cx, cy), (w, h), ang = rect
    if w < h:  # signs are landscape
        w, h = h, w
        ang += 90
    while ang > 45:
        ang -= 90
    while ang < -45:
        ang += 90
    return [cx, cy, w, h, ang]


def text_layer(name, w, h):
    """RGBA image of the name centred on a w x h sign."""
    W, H = int(w), int(h)
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    size = int(H * 0.62)
    while size > 10:
        f = ImageFont.truetype(FONT, size)
        b = d.textbbox((0, 0), name, font=f, stroke_width=max(1, size // 40))
        if b[2] - b[0] <= W * 0.80 and b[3] - b[1] <= H * 0.50:
            break
        size -= 2
    sw = max(1, size // 40)
    b = d.textbbox((0, 0), name, font=f, stroke_width=sw)
    x = (W - (b[2] - b[0])) / 2 - b[0]
    y = (H - (b[3] - b[1])) / 2 - b[1]
    d.text((x, y), name, font=f, fill=TEXT_RGB + (255,), stroke_width=sw, stroke_fill=EDGE_RGB + (255,))
    return np.array(img)


cap = cv2.VideoCapture(SRC)
fps = cap.get(cv2.CAP_PROP_FPS)
frames = []
while True:
    ok, fr = cap.read()
    if not ok:
        break
    frames.append(fr)
N = len(frames)

# pass 1: sign poses per frame
poses = [[None, None] for _ in range(N)]
hulls = [[None, None] for _ in range(N)]
for i, fr in enumerate(frames):
    letters, paper, _ = masks(fr)
    signs = find_signs(paper, letters)
    if len(signs) == 2:
        for k in range(2):
            hulls[i][k] = signs[k][0]
            poses[i][k] = norm_rect(signs[k][1])

# fill gaps and smooth (centre follows the motion, size/angle are steadier)
for k in range(2):
    arr = [p[k] for p in poses]
    good = [j for j, p in enumerate(arr) if p is not None]
    if not good:
        sys.exit("could not find the signs")
    for j in range(N):
        if arr[j] is None:
            near = min(good, key=lambda g: abs(g - j))
            arr[j] = list(arr[near])
            hulls[j][k] = hulls[near][k]
    a = np.array(arr, dtype=np.float64)
    sm = a.copy()
    for j in range(N):
        lo, hi = max(0, j - 2), min(N, j + 3)
        sm[j, :2] = a[lo:hi, :2].mean(0)
        lo, hi = max(0, j - 6), min(N, j + 7)
        sm[j, 2:] = np.median(a[lo:hi, 2:], 0)
    for j in range(N):
        poses[j][k] = sm[j]

# one fixed text image per sign, sized from the median sign
layers = []
for k, name in enumerate([GROOM, BRIDE]):
    med = np.median(np.array([poses[j][k] for j in range(N)]), 0)
    layers.append((text_layer(name, med[2], med[3]), med[2], med[3]))

tmp = os.path.join(OUT, "_frames")
os.makedirs(tmp, exist_ok=True)
SAMPLE = [int(x) for x in os.environ.get("SAMPLE", "").split(",") if x]
checks = []
for i, fr in enumerate(frames):
    if SAMPLE and i not in SAMPLE:
        continue
    letters, paper, arm = masks(fr)
    out = fr.copy()
    for k in range(2):
        hull = hulls[i][k]
        inside = np.zeros(fr.shape[:2], np.uint8)
        cv2.fillConvexPoly(inside, hull, 1)
        inside = cv2.erode(inside, K5, iterations=2)
        # Arms, hands and bangles enter the sign from outside, so every non-paper
        # blob touching the sign's edge is an occluder. Letters float in the
        # middle; their strong orange core is taken out first so a letter that
        # touches the sleeve is not mistaken for part of the arm.
        hsv = cv2.cvtColor(fr, cv2.COLOR_BGR2HSV)
        hh, ss, vv = cv2.split(hsv)
        pure = ((ss < 42) & (vv > 226)).astype(np.uint8)          # clean paper
        # solid letter fill is ~RGB(199,68,28); the sleeve red has far less green
        bb, gg, rr = [c.astype(np.int16) for c in cv2.split(fr)]
        core = ((rr > 160) & (gg >= 48) & (gg <= 105) & (bb <= 70) & (rr - gg > 90)).astype(np.uint8)
        nonpure = inside & (1 - pure)
        # arms and hands are much thicker than letter strokes, and they always
        # enter the sign from its border; letters float in the middle
        seeds = cv2.morphologyEx(nonpure, cv2.MORPH_OPEN, BIG)
        band = inside - cv2.erode(inside, K3, iterations=6)
        n, lab = cv2.connectedComponents(seeds, connectivity=8)
        touch = np.unique(lab[(band > 0) & (seeds > 0)])
        occ = np.isin(lab, touch[touch > 0]).astype(np.uint8)
        # bare arms and hands: skin is lighter and much less saturated than the letters
        skin = inside & ((hh >= 5) & (hh <= 22) & (ss > 55) & (ss < 150) & (vv > 190)).astype(np.uint8)
        occ |= cv2.morphologyEx(skin, cv2.MORPH_OPEN, SKIN)
        # grow through the whole arm / hand (skin, bangles, finger outlines) but
        # never across the thin border around a letter, so letters stay out
        grow_in = nonpure & (1 - cv2.dilate(core, K3, iterations=3))
        for _ in range(int(os.environ.get("GROW", "60"))):
            nxt = cv2.dilate(occ, K3) & grow_in | occ
            if np.array_equal(nxt, occ):
                break
            occ = nxt
        # fill holes inside each arm / hand (sleeve pixels that looked like letter fill)
        occ = cv2.morphologyEx(occ, cv2.MORPH_CLOSE, CLOSE)
        cs, _ = cv2.findContours(occ, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
        occ = np.zeros_like(occ)
        cv2.drawContours(occ, [c for c in cs if cv2.contourArea(c) > 150], -1, 1, -1)
        occ = cv2.dilate(occ, K3) & inside
        # the words sit in the middle band of the sign; edges (sleeve trim, the
        # hand holding the top) are never touched
        cx, cy, w, h, ang = poses[i][k]
        zone = np.zeros_like(inside)
        cv2.fillConvexPoly(zone, cv2.boxPoints(((cx, cy), (w * 0.9, h * 0.68), ang)).astype(np.int32), 1)
        erase = inside & zone & (1 - pure) & (1 - occ)
        erase = cv2.dilate(erase, K3) & (1 - occ) & inside & zone
        paper = pure
        if os.environ.get("DEBUG"):
            dbg = fr.copy(); dbg[occ > 0] = (dbg[occ > 0] * .5 + np.array([255, 0, 0]) * .5).astype(np.uint8)
            dbg[erase > 0] = (dbg[erase > 0] * .5 + np.array([0, 255, 0]) * .5).astype(np.uint8)
            dbg[core > 0] = (0, 255, 255)
            x, y, w, h = cv2.boundingRect(hull)
            cv2.imwrite(os.path.join(OUT, "dbg_%d_%d.png" % (i, k)), dbg[y:y + h, x:x + w])
        pv = fr[(paper & inside) > 0]
        paper_col = np.median(pv, 0) if len(pv) else np.array([228, 238, 250])
        out[erase > 0] = paper_col.astype(np.uint8)
        soft = cv2.GaussianBlur(erase.astype(np.float32), (5, 5), 0)[..., None]
        out = (out * 1.0 * (1 - soft) + cv2.GaussianBlur(out, (5, 5), 0) * soft).astype(np.uint8)
        # pixels the new text may cover: anything on the sign that is not an occluder
        allowed = inside & (1 - occ)
        allowed = cv2.GaussianBlur(allowed.astype(np.float32), (3, 3), 0)

        cx, cy, w, h, ang = poses[i][k]
        img, lw, lh = layers[k]
        sc = w / lw
        M = cv2.getRotationMatrix2D((lw / 2, lh / 2), -ang, sc)
        M[0, 2] += cx - lw / 2
        M[1, 2] += cy - lh / 2
        warped = cv2.warpAffine(img, M, (fr.shape[1], fr.shape[0]), flags=cv2.INTER_LINEAR, borderValue=(0, 0, 0, 0))
        alpha = (warped[:, :, 3].astype(np.float32) / 255.0) * allowed
        rgb = warped[:, :, :3][:, :, ::-1].astype(np.float32)
        out = (out.astype(np.float32) * (1 - alpha[..., None]) + rgb * alpha[..., None]).astype(np.uint8)
    if SAMPLE:
        checks.append(cv2.resize(out[230:600, 450:1500], (700, 247)))
        continue
    cv2.imwrite(os.path.join(tmp, "f%04d.png" % i), out)
    if i == 0:
        cv2.imwrite(os.path.join(OUT, "hero-poster.jpg"), out, [cv2.IMWRITE_JPEG_QUALITY, 86])

if SAMPLE:
    cv2.imwrite(os.path.join(OUT, "check.jpg"), np.vstack(checks))
    sys.exit(0)


def ff(*args):
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", str(fps), "-i", os.path.join(tmp, "f%04d.png"), *args], check=True)


ff("-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "24", "-preset", "slow", "-movflags", "+faststart", "-an", os.path.join(OUT, "hero.mp4"))
ff("-vf", "scale=-2:720", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "26", "-preset", "slow", "-movflags", "+faststart", "-an", os.path.join(OUT, "hero-720.mp4"))
for f in os.listdir(tmp):
    os.remove(os.path.join(tmp, f))
os.rmdir(tmp)
print("done", N, "frames")
