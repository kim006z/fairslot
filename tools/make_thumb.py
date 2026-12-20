#!/usr/bin/env python3
"""1350x900 (3:2) Devpost thumbnail for Fairslot, drawn from the real page screenshot."""
from __future__ import annotations

import pathlib

from PIL import Image, ImageDraw, ImageFont

ROOT = pathlib.Path(__file__).resolve().parents[1]
SHOTS = ROOT / "screenshots"
OUT = ROOT / "docs" / "thumbnail.png"
W, H = 1350, 900

PAPER = (246, 242, 232)
CARD = (255, 253, 247)
INK = (23, 33, 43)
MUTED = (88, 99, 111)
LINE = (217, 208, 189)
TEAL = (12, 107, 94)
AMBER = (138, 82, 6)
ORANGE = (162, 60, 16)

SERIF = "/usr/share/fonts/truetype/liberation/LiberationSerif-Bold.ttf"
BOLD = "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf"
SANS = "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf"


def font(path: str, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(path, size)


def pill(d: ImageDraw.ImageDraw, x: int, y: int, text: str, fg, bg, size=20) -> int:
    f = font(BOLD, size)
    w = d.textlength(text, font=f)
    d.rounded_rectangle([x, y, x + w + 26, y + size + 16], radius=(size + 16) // 2, fill=bg)
    d.text((x + 13, y + 6), text, font=f, fill=fg)
    return int(x + w + 26)


def main() -> None:
    img = Image.new("RGB", (W, H), PAPER)
    d = ImageDraw.Draw(img)

    # brand
    d.ellipse([62, 50, 88, 76], fill=INK)
    d.pieslice([62, 50, 88, 76], -90, 90, fill=TEAL)
    d.ellipse([69, 57, 81, 69], fill=PAPER)
    d.text((102, 46), "Fairslot", font=font(BOLD, 40), fill=INK)
    d.text((104, 90), "fair meeting times across time zones", font=font(SANS, 20), fill=MUTED)

    # headline
    d.text((60, 150), "Whose", font=font(SERIF, 78), fill=INK)
    d.text((60, 236), "2 a.m. is it?", font=font(SERIF, 78), fill=INK)

    d.text((62, 344), "Score every all-free slot by whose local clock pays.", font=font(SANS, 26), fill=MUTED)

    # stat rows
    stats = [
        ("Mon 12:00 UTC", "the pick — Mina 21:00 · Jonas 13:00 · Alex 07:00 · Camila 08:00", TEAL),
        ("8  vs  20  vs  32", "worst-hit after 4 weeks — Fairslot vs cheapest sum vs overlap", ORANGE),
        ("66", "all-free slots scored in week 1 · DST-aware · browser-only · 112 tests", INK),
    ]
    y = 408
    for big, label, colour in stats:
        d.rounded_rectangle([62, y + 2, 70, y + 66], radius=3, fill=TEAL)
        d.text((88, y - 4), big, font=font(SERIF, 44), fill=colour)
        d.text((88, y + 50), label, font=font(SANS, 18), fill=MUTED)
        y += 132

    d.text((62, H - 58), "kim006z.github.io/fairslot  ·  github.com/kim006z/fairslot  ·  MIT", font=font(SANS, 20), fill=MUTED)

    # the real pick panel, cropped from the 1440px screenshot
    shot = Image.open(SHOTS / "01-overview.png").convert("RGB")
    crop = shot.crop((186, 432, 1254, 920))  # the pick panel (left + comparison box)
    cw = 640
    ch = int(crop.height * cw / crop.width)
    crop = crop.resize((cw, ch), Image.LANCZOS)
    sx, sy = 660, 300
    d.rounded_rectangle([sx - 10, sy - 10, sx + cw + 10, sy + ch + 10], radius=20, fill=INK)
    img.paste(crop, (sx, sy))
    d.rectangle([0, H - 16, W, H], fill=TEAL)

    OUT.parent.mkdir(parents=True, exist_ok=True)
    img.save(OUT)
    print("wrote", OUT, img.size)


if __name__ == "__main__":
    main()
