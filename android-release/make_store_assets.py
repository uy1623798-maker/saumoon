"""Create a simple 1024x500 Google Play feature graphic from the app icon.

Run: python make_store_assets.py (requires Pillow).
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "store-assets"
OUT.mkdir(exist_ok=True)

image = Image.new("RGB", (1024, 500))
pixels = image.load()
for y in range(500):
    for x in range(1024):
        t = (x / 1024 * 0.6 + y / 500 * 0.4)
        pixels[x, y] = tuple(round(a * (1 - t) + b * t) for a, b in zip((255, 239, 246), (233, 222, 255)))

draw = ImageDraw.Draw(image)
draw.ellipse((690, -180, 1190, 320), fill=(250, 211, 229))
draw.ellipse((-180, 300, 320, 800), fill=(244, 208, 226))

icon = Image.open(ROOT / "project" / "app" / "src" / "main" / "res" / "mipmap-xxxhdpi" / "ic_launcher.png").convert("RGBA").resize((270, 270))
image.paste(icon, (679, 115), icon)

font_dir = Path("C:/Windows/Fonts")
bold = font_dir / "segoeuib.ttf"
regular = font_dir / "segoeui.ttf"
title_font = ImageFont.truetype(str(bold), 88)
tag_font = ImageFont.truetype(str(regular), 34)
draw.text((88, 151), "SauMoon", font=title_font, fill=(97, 42, 77))
draw.text((92, 274), "A little chat for two", font=tag_font, fill=(116, 69, 103))

image.save(OUT / "feature-graphic.png", optimize=True)
