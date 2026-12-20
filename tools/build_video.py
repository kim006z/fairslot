#!/usr/bin/env python3
"""Build the Fairslot demo video from real screenshots of the page + narration.

Each segment is one screenshot (or a title/outro card) with a slow push-in while its
narration plays. Screenshots come from tools/shots.py against the local site.

    python3 tools/build_video.py
"""
from __future__ import annotations

import pathlib
import subprocess

from PIL import Image, ImageDraw, ImageFont

W, H = 1920, 1080
FPS = 30

PAPER = (246, 242, 232)
CARD = (255, 253, 247)
INK = (23, 33, 43)
MUTED = (88, 99, 111)
LINE = (217, 208, 189)
TEAL = (12, 107, 94)
TEAL_LIGHT = (150, 219, 205)
ORANGE = (231, 143, 90)

ROOT = pathlib.Path(__file__).resolve().parents[1]
SHOTS = ROOT / "screenshots"
MEDIA = ROOT / "media"
OUT = MEDIA / "clips"

SERIF = "/usr/share/fonts/truetype/liberation/LiberationSerif-Bold.ttf"
SANS_BOLD = "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf"
SANS = "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf"

CAPTION_H = 92


def font(path: str, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(path, size)


def brand_mark(d: ImageDraw.ImageDraw, cx: int, cy: int, r: int) -> None:
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=INK)
    d.pieslice([cx - r, cy - r, cx + r, cy + r], -90, 90, fill=TEAL_LIGHT)
    inner = max(2, r // 3)
    d.ellipse([cx - inner, cy - inner, cx + inner, cy + inner], fill=INK)


def title_card() -> Image.Image:
    img = Image.new("RGB", (W, H), INK)
    d = ImageDraw.Draw(img)
    for i in range(46):
        a = 8 - i // 8
        d.ellipse([120 - i * 4, 150 - i * 4, 720 + i * 4, 750 + i * 4],
                  outline=(18 + a, 52 + a, 52 + a), width=2)
    brand_mark(d, 200, 430, 54)
    d.text((150, 500), "Fairslot", font=font(SERIF, 150), fill=PAPER)
    d.text((156, 690), "Whose 2 a.m. is it?", font=font(SANS_BOLD, 58), fill=TEAL_LIGHT)
    d.text((156, 780), "Fair meeting times across time zones", font=font(SANS, 38), fill=(176, 196, 190))
    d.rounded_rectangle([156, 866, 980, 940], radius=37, outline=TEAL_LIGHT, width=3)
    d.text((186, 888), "Cosmo Hacks 2026  ·  College/University division", font=font(SANS_BOLD, 34), fill=PAPER)
    d.text((156, H - 76), "kim006z.github.io/fairslot", font=font(SANS, 30), fill=(128, 156, 148))
    return img


def outro_card() -> Image.Image:
    img = Image.new("RGB", (W, H), PAPER)
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, 20, H], fill=TEAL)
    brand_mark(d, 168, 150, 34)
    d.text((222, 112), "Fairslot", font=font(SERIF, 84), fill=INK)
    d.text((120, 250), "Try it now", font=font(SANS_BOLD, 40), fill=TEAL)
    d.text((120, 312), "kim006z.github.io/fairslot", font=font(SANS_BOLD, 76), fill=INK)
    d.text((120, 424), "github.com/kim006z/fairslot", font=font(SANS_BOLD, 52), fill=INK)
    d.text((120, 540), "112 tests · GitHub Actions CI · MIT licence", font=font(SANS, 40), fill=MUTED)
    d.text((120, 600), "No server · no accounts · no network at runtime · no dependencies", font=font(SANS, 36), fill=MUTED)
    d.text((120, 700), "66 all-free slots scored · worst-hit 8 vs 20 vs 32 over 4 weeks", font=font(SANS, 36), fill=MUTED)
    d.text((120, 800), "Whose 2 a.m. is it?", font=font(SERIF, 62), fill=INK)
    d.text((120, H - 76), "Cosmo Hacks 2026  ·  College/University division  ·  KIM JUNGHYUN", font=font(SANS, 30), fill=MUTED)
    return img


def shot_frame(path: pathlib.Path, caption: str, top: int = 0) -> Image.Image:
    shot = Image.open(path).convert("RGB")
    target_h = H - CAPTION_H
    scale = max(W / shot.width, target_h / shot.height)
    shot = shot.resize((round(shot.width * scale), round(shot.height * scale)), Image.LANCZOS)
    top = min(top, max(0, shot.height - target_h))
    shot = shot.crop((0, top, W, top + target_h))
    canvas = Image.new("RGB", (W, H), CARD)
    canvas.paste(shot, (0, 0))
    d = ImageDraw.Draw(canvas)
    d.rectangle([0, target_h, W, H], fill=INK)
    d.rectangle([0, target_h, W, target_h + 4], fill=TEAL_LIGHT)
    d.text((54, target_h + 24), caption, font=font(SANS_BOLD, 34), fill=PAPER)
    return canvas


def audio_seconds(path: pathlib.Path) -> float:
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", str(path)],
        capture_output=True, text=True, check=True,
    )
    return float(out.stdout.strip())


def render_segment(index: int, image: Image.Image, audio: pathlib.Path, pad: float) -> pathlib.Path:
    OUT.mkdir(parents=True, exist_ok=True)
    still = OUT / f"segment-{index}.png"
    image.save(still)
    duration = audio_seconds(audio) + pad
    clip = OUT / f"segment-{index}.mp4"
    subprocess.run(
        [
            "ffmpeg", "-y", "-loop", "1", "-i", str(still), "-i", str(audio),
            "-t", f"{duration:.2f}",
            "-vf", "scale=2112:1188,zoompan=z='min(1+0.00012*on,1.045)':d=1:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=1920x1080:fps=30",
            "-af", f"adelay=240|240,apad=pad_dur={pad:.2f}",
            "-c:v", "libx264", "-preset", "medium", "-crf", "19", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-b:a", "160k", "-shortest", str(clip),
        ],
        check=True, capture_output=True,
    )
    print(f"segment {index}: {duration:.1f}s  {audio.name}")
    return clip


def main() -> None:
    clips = []
    clips.append(render_segment(1, title_card(), MEDIA / "vo" / "vo1.mp3", 1.2))
    clips.append(render_segment(2, shot_frame(SHOTS / "01-overview.png",
        "The overlap grid is all green at 10:00 UTC — 05:00 in Toronto, 06:00 in Halifax"),
        MEDIA / "vo" / "vo2.mp3", 0.8))
    clips.append(render_segment(3, shot_frame(SHOTS / "05-heatmap.png",
        "Score every hour by local clock: comfortable 0 · shoulder 2 · late night 5 · sleep hours 8"),
        MEDIA / "vo" / "vo3.mp3", 0.8))
    clips.append(render_segment(4, shot_frame(SHOTS / "02-pick.png",
        "Fairslot pick: Mon 12:00 UTC — Mina 21:00 · Jonas 13:00 · Alex 07:00 · Camila 08:00"),
        MEDIA / "vo" / "vo4.mp3", 0.8))
    clips.append(render_segment(5, shot_frame(SHOTS / "03-plans.png",
        "Four weekly meetings: overlap grid worst 32 · lowest total 20 · Fairslot 8"),
        MEDIA / "vo" / "vo5.mp3", 0.8))
    clips.append(render_segment(6, shot_frame(SHOTS / "04-candidates.png",
        "Every free slot ranked — each member's local clock and penalty side by side"),
        MEDIA / "vo" / "vo6.mp3", 0.8))
    clips.append(render_segment(7, shot_frame(SHOTS / "06-reading-fallback.png",
        "No shared slot? Fall back to best attendance and say so — then copy the plan or download .ics"),
        MEDIA / "vo" / "vo7.mp3", 0.8))
    clips.append(render_segment(8, outro_card(), MEDIA / "vo" / "vo8.mp3", 2.0))

    listing = OUT / "clips.txt"
    listing.write_text("".join(f"file '{clip.name}'\n" for clip in clips))
    final = MEDIA / "fairslot-demo.mp4"
    subprocess.run(
        ["ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i", str(listing), "-c", "copy", str(final)],
        check=True, capture_output=True,
    )
    print("wrote", final, f"{audio_seconds(final):.1f}s")


if __name__ == "__main__":
    main()
