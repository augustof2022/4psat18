"""Draw the PNG app icons to match app/icons/icon.svg (Pillow + Arial Bold).
Run: python tools/make_icons.py
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

OUT = Path(__file__).resolve().parent.parent / "app" / "icons"
FONT = "C:/Windows/Fonts/arialbd.ttf"
BLUE, WHITE, SOFT, YELLOW = (46, 49, 146), (255, 255, 255), (207, 210, 236), (254, 242, 0)
S = 4  # draw at 4x, then shrink for smooth edges


def draw(size):
    big = 512 * S
    im = Image.new("RGB", (big, big), BLUE)
    d = ImageDraw.Draw(im)
    # Same baselines as the SVG (y = 196 and 352), text centered on x = 256.
    d.text((256 * S, 196 * S), "4Ps", font=ImageFont.truetype(FONT, 64 * S), fill=SOFT, anchor="ms")
    d.text((256 * S, 352 * S), "18", font=ImageFont.truetype(FONT, 176 * S), fill=WHITE, anchor="ms")
    d.rounded_rectangle([176 * S, 384 * S, 336 * S - 1, 394 * S - 1], radius=5 * S, fill=YELLOW)
    return im.resize((size, size), Image.LANCZOS)


for name, size in [("icon-192.png", 192), ("icon-512.png", 512), ("apple-touch-icon.png", 180)]:
    draw(size).save(OUT / name, optimize=True)
    print("wrote", OUT / name)
