# 生成 PWA 应用图标（渐变背景 + 九尾狐 emoji）
from PIL import Image, ImageDraw, ImageFont
import os

OUT = r"D:\miqi\frontend\icons"
os.makedirs(OUT, exist_ok=True)

FONT = r"C:\Windows\Fonts\seguiemj.ttf"


def make_icon(size, path):
    # 渐变背景（左上蓝 #4A90D9 → 右下绿 #34C77B）
    img = Image.new("RGBA", (size, size))
    draw = ImageDraw.Draw(img)
    top = (74, 144, 217)
    bottom = (52, 199, 123)
    for y in range(size):
        t = y / (size - 1)
        color = tuple(int(top[i] + (bottom[i] - top[i]) * t) for i in range(3))
        draw.line([(0, y), (size, y)], fill=color + (255,))

    # 圆角遮罩
    mask = Image.new("L", (size, size), 0)
    md = ImageDraw.Draw(mask)
    r = int(size * 0.22)
    md.rounded_rectangle([0, 0, size - 1, size - 1], radius=r, fill=255)
    img.putalpha(mask)

    # 中央 🦊 emoji
    emoji_size = int(size * 0.62)
    try:
        font = ImageFont.truetype(FONT, emoji_size)
        emoji = "\U0001F98A"
        bbox = draw.textbbox((0, 0), emoji, font=font)
        w, h = bbox[2] - bbox[0], bbox[3] - bbox[1]
        x = (size - w) // 2 - bbox[0]
        y = (size - h) // 2 - bbox[1]
        draw.text((x, y), emoji, font=font, embedded_color=True)
    except Exception as e:
        print(f"emoji 渲染失败({e})，改用文字")
        font = ImageFont.truetype(r"C:\Windows\Fonts\msyh.ttc", int(size * 0.4))
        draw.text((size / 2, size / 2), "米", font=font, fill=(255, 255, 255, 255), anchor="mm")

    img.save(path, "PNG")
    print(f"OK {path} ({size}x{size})")


make_icon(192, os.path.join(OUT, "icon-192.png"))
make_icon(512, os.path.join(OUT, "icon-512.png"))
make_icon(180, os.path.join(OUT, "apple-touch-icon.png"))
