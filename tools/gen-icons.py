"""生成应用图标：深色圆角底 + 黑胶唱片 + 红色指示点"""
import os
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "src-tauri", "icons")
os.makedirs(OUT, exist_ok=True)

S = 1024
img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
d = ImageDraw.Draw(img)

# 圆角深色底
r = int(S * 0.22)
d.rounded_rectangle([0, 0, S - 1, S - 1], radius=r, fill=(22, 23, 26, 255))

# 顶部柔光
glow = Image.new("RGBA", (S, S), (0, 0, 0, 0))
gd = ImageDraw.Draw(glow)
gd.ellipse([-S * 0.3, -S * 0.55, S * 0.9, S * 0.35], fill=(255, 255, 255, 26))
glow = glow.filter(ImageFilter.GaussianBlur(60))
img = Image.alpha_composite(img, glow)
d = ImageDraw.Draw(img)

# 唱片
cx = cy = S / 2
R = S * 0.335
d.ellipse([cx - R, cy - R, cx + R, cy + R], fill=(10, 10, 12, 255))
# 纹路
for i in range(1, 26):
    rr = R * (0.42 + 0.021 * i)
    d.ellipse([cx - rr, cy - rr, cx + rr, cy + rr], outline=(38, 39, 43, 255), width=2)
# 边缘镀铬
d.ellipse([cx - R, cy - R, cx + R, cy + R], outline=(196, 201, 208, 255), width=int(S * 0.012))
# 中心标签
lr = S * 0.115
d.ellipse([cx - lr, cy - lr, cx + lr, cy + lr], fill=(224, 58, 47, 255))
d.ellipse([cx - lr * 0.42, cy - lr * 0.42, cx + lr * 0.42, cy + lr * 0.42], fill=(16, 17, 19, 255))
d.ellipse([cx - lr * 0.12, cy - lr * 0.12, cx + lr * 0.12, cy + lr * 0.12], fill=(232, 236, 240, 255))

for size, name in [(512, "icon.png"), (128, "128x128.png"), (32, "32x32.png")]:
    img.resize((size, size), Image.LANCZOS).save(os.path.join(OUT, name))

# .ico 多尺寸
img.resize((256, 256), Image.LANCZOS).save(
    os.path.join(OUT, "icon.ico"),
    sizes=[(16, 16), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
)
print("icons done:", os.listdir(OUT))
