import os
import numpy as np
from PIL import Image, ImageFilter

OUT = os.path.join(os.path.dirname(__file__), "..", "app", "assets", "wood")
os.makedirs(OUT, exist_ok=True)
S = 1024
rng = np.random.default_rng(77)

# 拉丝：横向细纹（沿 x 拉长，沿 y 高频）
col = rng.random((S, 1)).astype(np.float32)
arr = np.repeat(col, S, axis=1)
img = Image.fromarray((arr * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.6))
fine = np.asarray(img, np.float32) / 255.0

fine2 = np.asarray(
    Image.fromarray((np.repeat(rng.random((S, 1)).astype(np.float32), S, axis=1) * 255).astype(np.uint8))
    .filter(ImageFilter.GaussianBlur(2.2)), np.float32) / 255.0

# 大块明暗
small = rng.random((6, 6)).astype(np.float32)
big = np.asarray(Image.fromarray((small * 255).astype(np.uint8)).resize((S, S), Image.BICUBIC)
                 .filter(ImageFilter.GaussianBlur(90)), np.float32) / 255.0

yy, xx = np.mgrid[0:S, 0:S].astype(np.float32) / S
v = 0.62 + (fine - 0.5) * 0.16 + (fine2 - 0.5) * 0.10 + (big - 0.5) * 0.22
v += 0.10 * (1.0 - yy)            # 上亮下暗
v = np.clip(v, 0, 1)

# 冷银灰
base = np.array([168, 172, 178], dtype=np.float32)
hi = np.array([232, 235, 239], dtype=np.float32)
lo = np.array([104, 109, 116], dtype=np.float32)

t = v[..., None]
rgb = np.where(t < 0.55, lo + (base - lo) * (t / 0.55), base + (hi - base) * ((t - 0.55) / 0.45))
rgb = np.clip(rgb, 0, 255).astype(np.uint8)
im = Image.fromarray(rgb).filter(ImageFilter.GaussianBlur(0.3))
p = os.path.join(OUT, "silver.jpg")
im.save(p, quality=88)
print("saved", p)
