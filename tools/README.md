# tools

素材生成与截图辅助脚本。这些不是运行时依赖，只在需要重新生成素材时使用。

| 脚本 | 作用 |
|---|---|
| `gen-demo-media.py` | 生成 `app/assets/demo/audio/*.wav` 与 `covers/*.webp`（numpy + Pillow） |
| `gen-icons.py` | 生成 `src-tauri/icons/` 下的应用图标 |
| `gen-wood.py` | 生成胡桃木木纹 `app/assets/wood/walnut.jpg` |
| `gen-silver.py` | 生成银灰拉丝 `app/assets/wood/silver.jpg` |
| `capture-window.ps1` | Windows 下按 DPI 感知截取应用窗口（调试用） |

运行前请先安装 Python 依赖：

```bash
pip install numpy pillow
python tools/gen-demo-media.py
```
