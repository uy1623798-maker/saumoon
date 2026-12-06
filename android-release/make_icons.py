"""Rasterize SauMoon's rose S icon for the PWA and Android launcher.

Run: python make_icons.py (requires Pillow).
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
ANDROID = ROOT / "android-release" / "project" / "app" / "src" / "main" / "res"

size = 1024
canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
draw = ImageDraw.Draw(canvas)
draw.rounded_rectangle((0, 0, size - 1, size - 1), radius=224, fill="#cb3850")
font = ImageFont.truetype("C:/Windows/Fonts/georgiab.ttf", 620)
draw.text((512, 520), "S", font=font, fill="#fff4fa", anchor="mm", stroke_width=0)
# A small heart echoes icon.svg without adding an external image dependency.
heart = Image.new("RGBA", (size, size), (0, 0, 0, 0))
h = ImageDraw.Draw(heart)
h.ellipse((623, 206, 712, 295), fill="#ffd3e7")
h.ellipse((693, 206, 782, 295), fill="#ffd3e7")
h.polygon([(623, 254), (782, 254), (703, 365)], fill="#ffd3e7")
canvas.alpha_composite(heart)

for pixels in (192, 512):
    resized = canvas.resize((pixels, pixels), Image.Resampling.LANCZOS)
    output = Image.new("RGB", (pixels, pixels), "#fff4fa")
    output.paste(resized, mask=resized.getchannel("A"))
    output.save(ROOT / f"saumyaa-s-{pixels}.png", optimize=True)
    output.save(ROOT / f"icon-{pixels}.png", optimize=True)

for density, pixels in {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}.items():
    path = ANDROID / f"mipmap-{density}" / "ic_launcher.png"
    if path.parent.exists():
        canvas.resize((pixels, pixels), Image.Resampling.LANCZOS).save(path, optimize=True)

for density, pixels in {"mdpi": 300, "hdpi": 450, "xhdpi": 600, "xxhdpi": 900, "xxxhdpi": 1200}.items():
    folder = ANDROID / f"drawable-{density}"
    if folder.exists():
        canvas.resize((pixels, pixels), Image.Resampling.LANCZOS).save(folder / "splash.png", optimize=True)
        small = {"mdpi": 24, "hdpi": 36, "xhdpi": 48, "xxhdpi": 72, "xxxhdpi": 96}[density]
        glyph = Image.new("RGBA", (small * 4, small * 4), (0, 0, 0, 0))
        glyph_draw = ImageDraw.Draw(glyph)
        glyph_font = ImageFont.truetype("C:/Windows/Fonts/georgiab.ttf", small * 3)
        glyph_draw.text((small * 2, small * 2), "S", font=glyph_font, fill="white", anchor="mm")
        glyph.resize((small, small), Image.Resampling.LANCZOS).save(folder / "ic_notification_icon.png", optimize=True)
