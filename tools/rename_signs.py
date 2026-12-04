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
FONT = sys.argv[5] if len(sys.argv) > 5 else "C:/Windows/Fonts/GOUDOSB.TTF"
TEXT_RGB = (199, 70, 30)
EDGE_RGB = (150, 44, 18)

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


def order_quad(pts):
    """Corners as tl, tr, br, bl for a landscape sign tilted less than 45 degrees."""
    pts = np.array(pts, dtype=np.float32).reshape(-1, 2)
    c = pts.mean(0)
    ang = np.arctan2(pts[:, 1] - c[1], pts[:, 0] - c[0])
    pts = pts[np.argsort(ang)]                 # clockwise on screen, starting near the left
    tl = int(np.argmin(pts.sum(1)))            # top-left = smallest x + y
    q = np.roll(pts, -tl, axis=0)
    if np.linalg.norm(q[1] - q[0]) < np.linalg.norm(q[3] - q[0]):
        q = np.roll(q, -1, axis=0)             # long side must run left to right
    return q.astype(np.float32)


def quad_of(hull):
    """The sign's four corners (tl, tr, br, bl) from its convex hull."""
    peri = cv2.arcLength(hull, True)
    for eps in np.linspace(0.01, 0.08, 15):
        ap = cv2.approxPolyDP(hull, eps * peri, True)
        if len(ap) == 4:
            return order_quad(ap)
    return order_quad(cv2.boxPoints(cv2.minAreaRect(hull)))


def text_layer(name, W, H):
    """RGBA image of the name on a W x H sign, matching the hand-drawn lettering:
    a calligraphic serif, slightly condensed, cap height ~42% of the sign, thin dark rim."""
    W, H = int(W), int(H)
    squeeze = 0.82                      # the drawing's letters are a little narrower than the font
    size = int(H * 0.8)
    while size > 10:
        f = ImageFont.truetype(FONT, size)
        rim = max(1, round(size / 70))
        b = ImageDraw.Draw(Image.new("RGBA", (1, 1))).textbbox((0, 0), name, font=f, stroke_width=rim)
        tw, th = (b[2] - b[0]) * squeeze, b[3] - b[1]
        if tw <= W * 0.84 and th <= H * 0.50:
            break
        size -= 2
    tw_raw, th = b[2] - b[0], b[3] - b[1]
    t = Image.new("RGBA", (tw_raw + 4, th + 4), (0, 0, 0, 0))
    d = ImageDraw.Draw(t)
    d.text((2 - b[0], 2 - b[1]), name, font=f, fill=TEXT_RGB + (255,), stroke_width=rim, stroke_fill=EDGE_RGB + (255,))
    t = t.resize((max(1, round(t.width * squeeze)), t.height), Image.LANCZOS)
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    # optical centre sits a touch above the middle, like the original word
    img.alpha_composite(t, (round((W - t.width) / 2), round((H - t.height) / 2 - H * 0.05)))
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

# pass 1: each sign's outline (hull) and corners per frame
hulls = [[None, None] for _ in range(N)]
quads = [[None, None] for _ in range(N)]
for i, fr in enumerate(frames):
    letters, paper, _ = masks(fr)
    signs = find_signs(paper, letters)
    if len(signs) == 2:
        for k in range(2):
            hulls[i][k] = signs[k][0]
            quads[i][k] = quad_of(signs[k][0])
for k in range(2):
    good = [j for j in range(N) if quads[j][k] is not None]
    if not good:
        sys.exit("could not find the signs")
    for j in range(N):
        if quads[j][k] is None:
            near = min(good, key=lambda g: abs(g - j))
            quads[j][k], hulls[j][k] = quads[near][k], hulls[near][k]
    # light smoothing (±1 frame) so the text sits still on the sign but never lags its tilt
    raw = np.array([quads[j][k] for j in range(N)])
    for j in range(N):
        lo, hi = max(0, j - 1), min(N, j + 2)
        quads[j][k] = raw[lo:hi].mean(0)


def letter_core(fr, region):
    """Solid letter-orange blobs inside region (embroidery specks dropped), blurred for ECC."""
    bb, gg, rr = [c.astype(np.int16) for c in cv2.split(fr)]
    core = ((rr > 160) & (gg >= 48) & (gg <= 105) & (bb <= 70) & (rr - gg > 90)).astype(np.uint8) & region
    n, lab, st, _ = cv2.connectedComponentsWithStats(core, 8)
    big = np.isin(lab, [c for c in range(1, n) if st[c, 4] >= 250]).astype(np.float32)
    return cv2.GaussianBlur(big, (0, 0), 3)


# The detected outline is unreliable when a hand breaks the sign's edge, so the
# corners come from tracking the original letters (rigid on the sign) instead:
# take corners from one clean reference frame and carry them with the letters.
REF = int(os.environ.get("REF_FRAME", str(N // 2)))
SCALE = 0.5
crit = (cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 80, 1e-5)
small = lambda m: cv2.resize(m, None, fx=SCALE, fy=SCALE, interpolation=cv2.INTER_AREA)
for k in range(2):
    ref_quad = quad_of(hulls[REF][k])
    reg = np.zeros(frames[0].shape[:2], np.uint8)
    cv2.fillConvexPoly(reg, hulls[REF][k], 1)
    tmpl = small(letter_core(frames[REF], reg))
    warps = {REF: np.eye(2, 3, dtype=np.float32)}
    for order in (range(REF + 1, N), range(REF - 1, -1, -1)):
        prev = REF
        for j in order:
            w = warps[prev].copy()
            # search near where the sign was in the previous frame
            pq = cv2.transform(ref_quad[None], np.vstack([w, [0, 0, 1]])[:2])[0]
            reg = np.zeros(frames[0].shape[:2], np.uint8)
            cv2.fillConvexPoly(reg, pq.astype(np.int32), 1)
            reg = cv2.dilate(reg, np.ones((61, 61), np.uint8))
            cur = small(letter_core(frames[j], reg))
            ws = w.copy(); ws[:, 2] *= SCALE
            try:
                _, ws = cv2.findTransformECC(tmpl, cur, ws, cv2.MOTION_AFFINE, crit, None, 5)
                ws[:, 2] /= SCALE
                w = ws
            except cv2.error:
                print("frame", j, "sign", k, "tracking kept previous")
            warps[j] = w
            prev = j
    for j in range(N):
        quads[j][k] = cv2.transform(ref_quad[None], warps[j])[0].astype(np.float32)
    jumps = [float(np.abs(quads[j][k] - quads[j - 1][k]).max()) for j in range(1, N)]
    print("sign", k, "largest corner move between frames: %.1f px" % max(jumps))

layers = []
for k, name in enumerate([GROOM, BRIDE]):
    q = np.array([quads[j][k] for j in range(N)])
    W = np.median(np.linalg.norm(q[:, 1] - q[:, 0], axis=1) + np.linalg.norm(q[:, 2] - q[:, 3], axis=1)) / 2
    H = np.median(np.linalg.norm(q[:, 3] - q[:, 0], axis=1) + np.linalg.norm(q[:, 2] - q[:, 1], axis=1)) / 2
    layers.append(text_layer(name, W * 2, H * 2))  # drawn at 2x, scaled down when warped

tmp = os.path.join(OUT, "_frames")
os.makedirs(tmp, exist_ok=True)
SAMPLE = [int(x) for x in os.environ.get("SAMPLE", "").split(",") if x]
checks = []
for i, fr in enumerate(frames):
    if SAMPLE and i not in SAMPLE:
        continue
    hsv = cv2.cvtColor(fr, cv2.COLOR_BGR2HSV)
    hh, ss, vv = cv2.split(hsv)
    bb, gg, rr = [c.astype(np.int16) for c in cv2.split(fr)]
    pure = ((ss < 42) & (vv > 226)).astype(np.uint8)                       # clean paper
    core = ((rr > 160) & (gg >= 48) & (gg <= 105) & (bb <= 70) & (rr - gg > 90)).astype(np.uint8)  # letter fill ~RGB(199,68,28)
    sleeve = ((rr > 140) & (gg < 45) & (rr - gg > 120)).astype(np.uint8)  # deep red cloth
    out = fr.copy()
    for k in range(2):
        inside = np.zeros(fr.shape[:2], np.uint8)
        cv2.fillConvexPoly(inside, hulls[i][k], 1)
        inside = cv2.erode(inside, K5, iterations=2)
        # letters = big solid blobs of letter orange that are not sitting inside the cloth
        n, lab, st, _ = cv2.connectedComponentsWithStats(core & inside, 8)
        lcore = np.zeros_like(inside)
        for c in range(1, n):
            if st[c, 4] < 250:
                continue
            blob = (lab == c).astype(np.uint8)
            ring = cv2.dilate(blob, K5, iterations=2) - blob
            if (sleeve[ring > 0].mean() if ring.any() else 0) > 0.35:
                continue  # an embroidery edge on the sleeve, not a letter
            lcore |= blob
        # the letters' shading and soft edge: grow a few px, never into cloth
        letter = lcore.copy()
        # ink outlines of arms/hands are dark and dull; the letters' rim is dark but saturated red
        outline = ((vv < 90) | ((ss < 120) & (vv < 170))).astype(np.uint8)
        near = inside & (1 - pure) & (1 - sleeve)          # the letter's own rim: always taken
        far = near & (1 - outline)                          # beyond it: never an ink outline
        for step in range(5):
            letter = cv2.dilate(letter, K3) & (near if step < 3 else far) | letter
        # keep a small guard around the sleeve so its edge is never nibbled
        letter &= 1 - cv2.dilate(sleeve, K3, iterations=2)
        # everything else on the sign that is not paper is an arm, hand or bangle
        occ = inside & (1 - pure) & (1 - letter)
        # arms, hands and bangles always reach in from the sign's edge; loose bits in
        # the middle are leftovers of the old letters' rims
        band = inside - cv2.erode(inside, K3, iterations=8)
        n, lab, st, _ = cv2.connectedComponentsWithStats(occ, 8)
        edge_ids = set(np.unique(lab[(band > 0) & (occ > 0)]).tolist())
        keep = [c for c in range(1, n) if c in edge_ids or st[c, 4] > 1500]
        occ = np.isin(lab, keep).astype(np.uint8)
        erase = inside & (1 - pure) & (1 - occ)
        if os.environ.get("DEBUG"):
            dbg = fr.copy(); dbg[occ > 0] = (dbg[occ > 0] * .5 + np.array([255, 0, 0]) * .5).astype(np.uint8)
            dbg[erase > 0] = (dbg[erase > 0] * .5 + np.array([0, 255, 0]) * .5).astype(np.uint8)
            x, y, w, h = cv2.boundingRect(hulls[i][k])
            cv2.imwrite(os.path.join(OUT, "dbg_%d_%d.png" % (i, k)), dbg[y:y + h, x:x + w])
        # fill the old letters from the paper around them (no flat patch)
        x, y, w, h = cv2.boundingRect(hulls[i][k])
        x0, y0 = max(0, x - 8), max(0, y - 8)
        x1, y1 = min(fr.shape[1], x + w + 8), min(fr.shape[0], y + h + 8)
        filled = out.copy()
        pv = fr[(pure & inside) > 0]
        paper_col = (np.median(pv, 0) if len(pv) else np.array([228, 238, 250])).astype(np.uint8)
        # inpaint may only borrow from paper: hide arms / outside behind paper colour first
        src = out[y0:y1, x0:x1].copy()
        notpaper = ((1 - pure) | (1 - inside))[y0:y1, x0:x1] > 0
        src[notpaper] = paper_col
        m = cv2.dilate(erase, K3)[y0:y1, x0:x1] * 255
        filled[y0:y1, x0:x1] = cv2.inpaint(src, m, 6, cv2.INPAINT_TELEA)
        soft = cv2.GaussianBlur(cv2.dilate(erase, K3).astype(np.float32), (5, 5), 0)[..., None] * (1 - occ[..., None])
        soft = np.maximum(soft, erase[..., None].astype(np.float32))
        out = (out * (1 - soft) + filled * soft).astype(np.uint8)
        # new name, warped onto the sign's corners, drawn behind arms and hands
        img = layers[k]
        lh, lw = img.shape[:2]
        Hm = cv2.getPerspectiveTransform(np.float32([[0, 0], [lw, 0], [lw, lh], [0, lh]]), quads[i][k])
        warped = cv2.warpPerspective(img, Hm, (fr.shape[1], fr.shape[0]), flags=cv2.INTER_AREA, borderValue=(0, 0, 0, 0))
        allowed = cv2.GaussianBlur((inside & (1 - occ)).astype(np.float32), (3, 3), 0)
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
