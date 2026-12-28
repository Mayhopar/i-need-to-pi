#!/usr/bin/env python3
"""Makes Pig's GIFs and pictures of what `film.e2e.ts` took, into `pig/assets/readme/`.

A GIF is the page as it was, the pointer drawn where it stood, and a line under it that says what is happening. The pictures are
the page with round corners. The pig itself, waking, is made of the plugin's own two pictures.

Reads `SHOTS_OUT` (else /tmp/pig-film). Needs Pillow and ffmpeg.
"""

import json
import os
import subprocess
import tempfile
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = Path(__file__).resolve().parent
RAW = Path(os.environ.get("SHOTS_OUT", "/tmp/pig-film"))
ASSETS = HERE.parents[2] / "pig" / "assets"
OUT = ASSETS / "readme"
WIDE = 1280
BAR = 64
GROUND = "#151110"
FONT = "/System/Library/Fonts/SFNS.ttf"


def font(size: int, weight: str = "Semibold") -> ImageFont.FreeTypeFont:
    face = ImageFont.truetype(FONT, size)
    try:
        face.set_variation_by_name(weight)
    except OSError:
        pass
    return face


def arrow(scale: float) -> Image.Image:
    """The pointer, its tip at its own top left."""
    over = 8
    points = [(2, 2), (2, 21.4), (6.7, 17.1), (9.9, 24.6), (13.4, 23.1), (10.2, 15.7), (16.8, 15.7)]
    big = Image.new("RGBA", (24 * over, 30 * over), 0)
    draw = ImageDraw.Draw(big)
    path = [(x * over, y * over) for x, y in points]
    draw.polygon(path, fill="#111")
    draw.line([*path, path[0], path[1]], fill="#fff", width=int(1.6 * over), joint="curve")
    return big.resize((round(24 * scale), round(30 * scale)), Image.LANCZOS)


def rounded(size: tuple[int, int], radius: int) -> Image.Image:
    mask = Image.new("L", (size[0] * 4, size[1] * 4), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, size[0] * 4 - 1, size[1] * 4 - 1), radius=radius * 4, fill=255)
    return mask.resize(size, Image.LANCZOS)


def reel(name: str, film: dict) -> None:
    frames = [frame for frame in film["frames"] if frame["reel"] == name]
    scale = WIDE / film["width"]
    high = round(film["height"] * scale)
    hand = arrow(scale * 1.1)
    titles = list(dict.fromkeys(frame["title"] for frame in frames))
    words = font(27)
    with tempfile.TemporaryDirectory() as folder:
        lines = []
        for index, frame in enumerate(frames):
            page = Image.open(RAW / frame["file"]).convert("RGB").resize((WIDE, high), Image.LANCZOS)
            if frame["pointer"]:
                x, y = frame["x"] * scale, frame["y"] * scale
                if frame["press"]:
                    ring = Image.new("RGBA", page.size, 0)
                    reach = 15 * scale
                    ImageDraw.Draw(ring).ellipse((x - reach, y - reach, x + reach, y + reach), fill=(196, 150, 214, 90),
                                                 outline=(196, 150, 214, 230), width=3)
                    page.paste(ring, (0, 0), ring)
                page.paste(hand, (round(x - 2 * scale), round(y - 2 * scale)), hand)
            picture = Image.new("RGB", (WIDE, high + BAR), GROUND)
            picture.paste(page, (0, 0))
            draw = ImageDraw.Draw(picture)
            draw.line((0, high, WIDE, high), fill="#2a2827", width=2)
            # Every title stands in the line, the one that is on lit: how far it is, without a clock.
            gap = 46
            widths = [draw.textlength(title, font=words) for title in titles]
            left = (WIDE - sum(widths) - gap * (len(titles) - 1)) / 2
            for title, width in zip(titles, widths):
                on = title == frame["title"]
                draw.text((left, high + BAR / 2 + 1), title, font=words, fill="#f4f1ef" if on else "#5f5a57", anchor="lm")
                left += width + gap
            file = f"{index:04d}.png"
            picture.save(Path(folder) / file)
            lines += [f"file '{file}'", f"duration {frame['ms'] / 1000}"]
        lines.append(lines[-2])
        (Path(folder) / "list.txt").write_text("\n".join(lines))
        out = OUT / f"{name}.gif"
        subprocess.run(
            ["ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", "list.txt", "-filter_complex",
             "[0:v]split[a][b];[a]palettegen=max_colors=220:stats_mode=full[p];"
             "[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle", "-fps_mode", "vfr", "-loop", "0", str(out)],
            check=True, cwd=folder,
        )
        seconds = sum(frame["ms"] for frame in frames) / 1000
        print(f"{out.name}: {WIDE}x{high + BAR}, {seconds:.1f} s, {out.stat().st_size // 1024} KB")


def still(name: str) -> None:
    page = Image.open(RAW / f"use-{name}.png").convert("RGB")
    page = page.resize((1600, round(page.height * 1600 / page.width)), Image.LANCZOS).convert("RGBA")
    page.putalpha(rounded(page.size, 22))
    out = OUT / f"{name}.webp"
    page.save(out, "WEBP", quality=88, method=6)
    print(f"{out.name}: {page.size[0]}x{page.size[1]}, {out.stat().st_size // 1024} KB")


def wake() -> None:
    """The pig, waking, as the plugin's empty screen has it."""
    dim, awake = (Image.open(ASSETS / name).convert("RGB").resize((320, 320), Image.LANCZOS) for name in ("pig-dim.webp", "pig.webp"))
    # How bright its eyes are, and for how long (ms): a flicker, then on; a breath with a blink in it.
    steps = [(0, 700), (.7, 60), (.08, 160), (.35, 60), (.6, 60), (.85, 60), (1, 1500), (.9, 120), (.8, 160), (.72, 300), (.8, 160),
             (.9, 120), (1, 900), (.05, 110), (1, 1600), (.5, 90), (0, 200)]
    mask = rounded((320, 320), 70)
    pictures = []
    for part, _ in steps:
        picture = Image.blend(dim, awake, part).convert("RGBA")
        picture.putalpha(mask)
        pictures.append(picture)
    out = OUT / "pig.webp"
    pictures[0].save(out, "WEBP", save_all=True, append_images=pictures[1:], duration=[ms for _, ms in steps], loop=0, quality=86,
                     method=6)
    print(f"{out.name}: {out.stat().st_size // 1024} KB")


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    film = json.loads((RAW / "film.json").read_text())
    wake()
    for name in ("draw", "together"):
        reel(name, film)
    for name in ("screens", "dashboard", "icons", "words"):
        still(name)
