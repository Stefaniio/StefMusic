"""胡桃木纹理 v4：细密暗线 + 不规则弯曲（sawtooth 脉冲，更接近真实木纹）。"""
import os
import numpy as np
from PIL import Image, ImageFilter

OUT = os.path.join(os.path.dirname(__file__), "..", "app", "assets", "wood")
os.makedirs(OUT, exist_ok=True)
S = 1024
rng = np.random.default_rng(1234)


def noise2d(cells, blur, size=S):
    small = rng.random((cells, cells)).astype(np.float32)
    img = Image.fromarray((small * 255).astype(np.uint8)).resize((size, size), Image.BICUBIC)
    return np.asarray(img.filter(ImageFilter.GaussianBlur(blur)), dtype=np.float32) / 255.0


yy, xx = np.mgrid[0:S, 0:S].astype(np.float32) / S

w1 = (noise2d(3, 110) - 0.5) * 2.0
w2 = (noise2d(7, 45) - 0.5) * 2.0
w3 = (noise2d(18, 14) - 0.5) * 2.0
w4 = (noise2d(60, 4) - 0.5) * 2.0


def line_layer(freq, warp, sharp=6.0):
    u = yy * freq + warp
    f = u - np.floor(u)
    # 细暗线：脉冲越窄越像木纹
    pulse = 1.0 - np.power(np.abs(2.0 * f - 1.0), sharp)
    return pulse


l1 = line_layer(14.0, w1 * 3.2 + w2 * 1.4)          # 主纹
l2 = line_layer(37.0, w2 * 2.4 + w3 * 1.1, 8.0)     # 次纹
l3 = line_layer(95.0, w3 * 1.6 + w4 * 0.8, 10.0)    # 细纹

# 底色（浅）
base = 0.80 + (w1 - 0.5) * 0.16 + (w2 - 0.5) * 0.07
# 暗线叠加
shade = base * (1.0 - l1 * 0.50) * (1.0 - l2 * 0.34) * (1.0 - l3 * 0.18)

# 细孔
pores = noise2d(320, 0.5)
shade = shade * 0.94 + pores * 0.06

# 矿物暗纹
streak = noise2d(5, 50)
shade = shade * (1.0 - np.clip((streak - 0.66) * 3.5, 0, 1) * 0.30)

shade = np.clip(shade, 0, 1)

dark = np.array([56, 34, 20], dtype=np.float32)
mid = np.array([118, 78, 50], dtype=np.float32)
light = np.array([198, 154, 114], dtype=np.float32)

t = shade[..., None]
rgb = np.where(t < 0.55, dark + (mid - dark) * (t / 0.55), mid + (light - mid) * ((t - 0.55) / 0.45))

lighting = 1.07 - 0.13 * (yy * 0.5 + xx * 0.5)
rgb *= lighting[..., None]
rgb[..., 0] *= 1.06
rgb[..., 2] *= 0.94

rgb = np.clip(rgb, 0, 255).astype(np.uint8)
img = Image.fromarray(rgb).filter(ImageFilter.GaussianBlur(0.45))
path = os.path.join(OUT, "walnut.jpg")
img.save(path, quality=86)
print("saved", path)
