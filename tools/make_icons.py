"""Draw the PNG app icons from the same shapes as app/icons/icon.svg (Pillow).
Run: python tools/make_icons.py
"""
from pathlib import Path
from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent.parent / "app" / "icons"
BLUE, WHITE, YELLOW = (46, 49, 146), (255, 255, 255), (254, 242, 0)
S = 4  # draw at 4x, then shrink for smooth edges


def draw(size):
    big = 512 * S
    im = Image.new("RGB", (big, big), BLUE)
    d = ImageDraw.Draw(im)

    def rr(x, y, w, h, r, fill):
        d.rounded_rectangle([x * S, y * S, (x + w) * S - 1, (y + h) * S - 1], radius=r * S, fill=fill)

    rr(176, 136, 36, 248, 14, WHITE)
    rr(176, 276, 160, 36, 14, WHITE)
    rr(300, 276, 36, 108, 12, WHITE)
    rr(156, 404, 200, 10, 5, YELLOW)
    return im.resize((size, size), Image.LANCZOS)


for name, size in [("icon-192.png", 192), ("icon-512.png", 512), ("apple-touch-icon.png", 180)]:
    draw(size).save(OUT / name, optimize=True)
    print("wrote", OUT / name)
