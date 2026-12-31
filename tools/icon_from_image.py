"""Build the app icons from one square source image (green motif on dark ground).

    python tools/icon_from_image.py icons/source.jpg

The source is redrawn as a clean two-colour image (app green on app background),
which removes JPEG noise. Writes icons/icon-192.png, icon-512.png and
maskable-512.png; the maskable one shrinks the motif into Android's safe circle
(radius 40 % of the width) so the round crop never cuts it.
"""
import sys, pathlib
import numpy as np
from PIL import Image

BG = np.array([0x0f, 0x11, 0x15], float)   # --bg in app.css
FG = np.array([0x4a, 0xde, 0x80], float)   # --acc in app.css
SAFE_R = 0.40                               # Android's maskable safe circle

root = pathlib.Path(__file__).resolve().parent.parent
src = Image.open(sys.argv[1] if len(sys.argv) > 1 else root / 'icons' / 'source.jpg').convert('RGB')
a = np.asarray(src).astype(float)
g = a[:, :, 1]
lo, hi = np.median(g[g < 60]), np.median(g[g > 150])
alpha = np.clip((g - lo) / (hi - lo), 0, 1)
alpha[alpha < 0.04] = 0
alpha[alpha > 0.96] = 1
mask = Image.fromarray((alpha * 255).astype(np.uint8))      # the motif as a coverage mask

ys, xs = np.nonzero(alpha > 0.5)
w = alpha.shape[1]
# centre on the motif's outline (the leaf makes the drawing lopsided)
cx, cy = (xs.min() + xs.max()) / 2, (ys.min() + ys.max()) / 2
reach = np.sqrt(((xs - cx) / w) ** 2 + ((ys - cy) / w) ** 2).max()

def render(size, scale):
    m = mask.resize((round(w * scale * size / w),) * 2, Image.LANCZOS)
    full = Image.new('L', (size, size), 0)
    k = m.width / w                                   # source px -> output px
    full.paste(m, (round(size / 2 - cx * k), round(size / 2 - cy * k)))
    k = np.asarray(full).astype(float)[:, :, None] / 255
    return Image.fromarray((BG * (1 - k) + FG * k).round().astype(np.uint8), 'RGB')

out = root / 'icons'
render(192, 1).save(out / 'icon-192.png', optimize=True)
render(512, 1).save(out / 'icon-512.png', optimize=True)
s = SAFE_R / reach                                    # fill the safe circle, no more
render(512, s).save(out / 'maskable-512.png', optimize=True)
print(f'motif reaches {reach:.3f} of the width; maskable scaled to {s:.2f}')
