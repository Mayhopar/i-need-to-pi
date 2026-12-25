#!/usr/bin/env python3
"""Makes `docs/tour.gif`, the README's first picture, of the film `shots.e2e.ts` took.

A frame of the film is the page whole. Here it gets the Mac app's controls, is seen through the camera the frame names
(the whole window, or a part of it closer), and stands as a window on the meadow over its caption, with the pointer
drawn where it was. Every frame is drawn in one palette, and nothing but the window and the caption is ever drawn
again, so what stays the same from one frame to the next costs nothing in the file.

Reads `SHOTS_OUT` (else /tmp/i-need-to-pi-shots/raw), writes `docs/tour.gif`. Needs what `frame.py` needs.
"""

import json
import sys
from collections import Counter
from typing import Optional

from PIL import Image, ImageChops, ImageDraw

from frame import DOCS, HERE, LOOKS, RADIUS, RAW, controls, data_url, render

# The picture, and the window in it (px).
WIDTH, HEIGHT = 1360, 890
LENS = (80, 44, 1200, 750)
CAPTION = (290, 816, 780, 50)
# How long a held frame shows, against what the film asked: the film is unhurried, a README's picture is not.
HOLD = 0.8
# The pointer's size in a frame of the whole window; closer, it grows, but less than the page does.
POINTER = 1.35
# Where the film says the camera moves, the frames drawn on its way and how long each shows (ms).
EASE = (5, 50)
# Of the 255 colours, how many are the meadow's. The rest are the page's: the most frequent as they are.
MEADOW = 64
EXACT = 40
CLEAR = 255
FRAME = "#2f2b2a"


def backdrop() -> Image.Image:
    """The meadow, and on it the window's place: its shadow, and the frame's colour where the page will stand."""
    x, y, w, h = LENS
    html = (
        f'<html><body style="margin:0;width:{WIDTH}px;height:{HEIGHT}px;'
        f'background:url({data_url(HERE / "meadow.jpg")}) center/cover">'
        f'<div style="position:absolute;left:{x}px;top:{y}px;width:{w}px;height:{h}px;border-radius:{RADIUS}px;'
        f'background:{FRAME};box-shadow:{LOOKS["dark"]["shadow"]}"></div></body></html>'
    )
    return render(html, WIDTH, HEIGHT, 1).convert("RGB")


def controls_over(look: str) -> Image.Image:
    """The Mac app's controls as a layer over a page's top left corner, at the film's twice the size."""
    html = (
        '<html style="background:transparent"><body style="margin:0"><div style="position:relative;width:300px;'
        'height:52px;font:400 13px/16px system-ui;-webkit-font-smoothing:antialiased">'
        + controls(look) + "</div></body></html>"
    )
    return render(html, 300, 52, 2)


def caption(title: str, text: str) -> Image.Image:
    """A caption: the plugin's name and what the frames under it show, in a bar of one size."""
    _, _, w, h = CAPTION
    html = (
        '<html style="background:transparent"><body style="margin:0"><div style="box-sizing:border-box;'
        f'width:{w}px;height:{h}px;border-radius:{h / 2}px;background:#151110;border:1px solid #3d3937;display:flex;'
        'align-items:center;justify-content:center;gap:14px;font:400 21px/1 system-ui;'
        '-webkit-font-smoothing:antialiased;white-space:nowrap">'
        f'<span style="font-weight:600;color:#f4f3f2">{title}</span>'
        f'<span style="color:#b3afac">{text}</span></div></body></html>'
    )
    return render(html, w, h, 1)


def pointer() -> Image.Image:
    """The arrow, eight times its size, its tip at (2, 2)."""
    html = (
        '<html style="background:transparent"><body style="margin:0"><svg width="26" height="32" viewBox="0 0 26 32" '
        'style="display:block;filter:drop-shadow(0 1px 1.5px rgba(0,0,0,.4))">'
        '<path d="M2 2v19.4l4.7-4.3 3.2 7.5 3.5-1.5-3.2-7.4h6.6z" fill="#111" stroke="#fff" stroke-width="1.5" '
        'stroke-linejoin="round"/></svg></body></html>'
    )
    return render(html, 26, 32, 8)


def rounded(size: tuple[int, int], radius: float, inset: float = 0, line: float = 0) -> Image.Image:
    """A rounded rectangle's coverage: filled, or with `line` its outline alone, `inset` from the edge."""
    over = 4
    w, h = size
    mask = Image.new("L", (w * over, h * over), 0)
    box = (inset * over, inset * over, (w - inset) * over - 1, (h - inset) * over - 1)
    draw = ImageDraw.Draw(mask)
    if line:
        draw.rounded_rectangle(box, radius=(radius - inset) * over, outline=255, width=round(line * over))
    else:
        draw.rounded_rectangle(box, radius=radius * over, fill=255)
    return mask.resize(size, Image.LANCZOS)


class Stage:
    """What every frame is drawn with."""

    def __init__(self, film: dict):
        self.page = (film["width"], film["height"])
        self.back = backdrop()
        self.controls = {look: controls_over(look) for look in LOOKS}
        self.mask = rounded(LENS[2:], RADIUS)
        edge = rounded(LENS[2:], RADIUS, line=0.75)
        self.edge = {look: (Image.new("RGB", LENS[2:], LOOKS[look]["edge"]), edge) for look in LOOKS}
        self.arrow = pointer()
        self.captions: dict[tuple[str, str], Image.Image] = {}

    def view(self, camera: dict) -> tuple[float, float, float]:
        """
        What a camera sees: the page's px at the lens's left and top, and how many of them the lens is wide. A camera
        that names no closeness sees the whole window; one that names it has that many of the lens's px per page px.
        """
        _, _, w, h = LENS
        wide = w / camera["zoom"] if camera["zoom"] else self.page[0]
        high = wide * h / w
        return (min(max(camera["x"], 0), self.page[0] - wide), min(max(camera["y"], 0), self.page[1] - high), wide)

    def frame(self, shot: dict, view: Optional[tuple[float, float, float]] = None) -> Image.Image:
        """The picture of one frame of the film, through its own camera or through `view`."""
        x, y, w, h = LENS
        page = Image.open(RAW / shot["file"]).convert("RGB")
        over = self.controls[shot["look"]]
        page.paste(over, (0, 0), over)
        left, top, wide = view or self.view(shot["camera"])
        zoom = w / wide
        seen = page.resize((w, h), Image.LANCZOS, box=(left * 2, top * 2, (left + wide) * 2, (top + h / zoom) * 2))
        # The pointer, and a ring around its tip where it presses.
        size = POINTER * (zoom * self.page[0] / w) ** 0.5
        arrow = self.arrow.resize((round(26 * size), round(32 * size)), Image.LANCZOS)
        tip = ((shot["x"] - left) * zoom, (shot["y"] - top) * zoom)
        if shot["click"]:
            ring = Image.new("L", (w, h), 0)
            reach = 13 * size
            ImageDraw.Draw(ring).ellipse(
                (tip[0] - reach, tip[1] - reach, tip[0] + reach, tip[1] + reach), fill=70, outline=200, width=round(2 * size))
            seen.paste(Image.new("RGB", (w, h), "#ffffff"), (0, 0), ring)
        seen.paste(arrow, (round(tip[0] - 2 * size), round(tip[1] - 2 * size)), arrow)
        picture = self.back.copy()
        picture.paste(seen, (x, y), self.mask)
        picture.paste(self.edge[shot["look"]][0], (x, y), self.edge[shot["look"]][1])
        words = (shot["title"], shot["text"])
        bar = self.captions.setdefault(words, caption(*words))
        picture.paste(bar, CAPTION[:2], bar)
        return picture

    def film(self, shots: list[dict]) -> tuple[list[Image.Image], list[int], list[bool]]:
        """
        Every picture of the film, how long each shows (ms) and whether it is a held one. Where a frame says the camera
        moves to it, the way there is drawn first: the same page, seen from in between.
        """
        pictures, times, held = [], [], []
        before = None
        for shot in shots:
            view = self.view(shot["camera"])
            if shot["ease"] and before is not None and before != view:
                count, ms = EASE
                for step in range(1, count + 1):
                    part = step / (count + 1)
                    eased = part * part * (3 - 2 * part)
                    between = tuple(a + (b - a) * eased for a, b in zip(before, view))
                    pictures.append(self.frame(shot, between))
                    times.append(ms)
                    held.append(False)
            pictures.append(self.frame(shot))
            hold = shot["ms"] > 150
            times.append(round(shot["ms"] * (HOLD if hold else 1) / 10) * 10)
            held.append(hold)
            before = view
        return pictures, times, held


def drawn() -> Image.Image:
    """Where a frame is drawn again: the window and the caption's bar, to their edges' last touched px."""
    area = Image.new("L", (WIDTH, HEIGHT), 0)
    area.paste(rounded(LENS[2:], RADIUS).point(lambda v: 255 if v else 0), LENS[:2])
    bar = rounded(CAPTION[2:], CAPTION[3] / 2).point(lambda v: 255 if v else 0)
    area.paste(bar, CAPTION[:2], bar)
    return area


def indices(frame: Image.Image) -> Image.Image:
    """A palette picture's indices as greys, to compare two frames of one palette."""
    return Image.frombytes("L", frame.size, frame.tobytes())


def palette(pictures: list[Image.Image], back: Image.Image, area: Image.Image) -> Image.Image:
    """
    One palette for the film: the meadow's colours, the page's most frequent ones as they are, and for the rest of the
    page a cut of its colours in which a rare one (a red bar, a green dot) weighs nearly as much as the background.
    """
    seen: Counter = Counter()
    for picture in pictures:
        part = Image.composite(picture, Image.new("RGB", picture.size, FRAME), area)
        for count, colour in part.getcolors(maxcolors=1 << 24):
            seen[colour] += count
    exact = [colour for colour, _ in seen.most_common(EXACT)]
    # The rest, to 6 bits a channel, each as often as the fourth root of its count.
    coarse: Counter = Counter()
    for (r, g, b), count in seen.items():
        coarse[(r & 0xFC | 2, g & 0xFC | 2, b & 0xFC | 2)] += count
    spread = [colour for colour, count in coarse.items() for _ in range(max(1, round(count ** 0.25)))]
    strip = Image.new("RGB", (len(spread), 1))
    strip.putdata(spread)
    rest = CLEAR - MEADOW - EXACT
    cut = strip.quantize(rest, method=Image.Quantize.MEDIANCUT, kmeans=3).getpalette()[: rest * 3]
    meadow = Image.composite(Image.new("RGB", back.size, (120, 170, 90)), back, area)
    sky = meadow.quantize(MEADOW, method=Image.Quantize.MEDIANCUT, kmeans=3).getpalette()[: MEADOW * 3]
    colours = [value for colour in exact for value in colour] + cut + sky
    colours += [0] * (768 - len(colours))
    holder = Image.new("P", (1, 1))
    holder.putpalette(colours)
    return holder


def main() -> None:
    script = RAW / "film.json"
    if not script.is_file():
        sys.exit(f"no film in {RAW}: run shots.e2e.ts first")
    film = json.loads(script.read_text())
    stage = Stage(film)
    pictures, asked, held = stage.film(film["frames"])
    area = drawn()
    # The palette looks at the held frames: between them the pointer or the camera alone moves.
    colours = palette([picture for picture, hold in zip(pictures, held) if hold], stage.back, area)
    # The meadow once, its colours mixed in dots; the window and the bar of each frame in their nearest colours. The
    # palette's last place means "as before", so a px that landed on it takes the colour nearest to that place's.
    listed = colours.getpalette()
    spare = listed[CLEAR * 3:CLEAR * 3 + 3]
    nearest = min(range(CLEAR), key=lambda at: sum((a - b) ** 2 for a, b in zip(listed[at * 3:at * 3 + 3], spare)))
    solid = [nearest if index == CLEAR else index for index in range(256)]
    back = stage.back.quantize(palette=colours, dither=Image.Dither.FLOYDSTEINBERG).point(solid)
    frames = []
    for picture in pictures:
        frame = back.copy()
        frame.paste(picture.quantize(palette=colours, dither=Image.Dither.NONE).point(solid), (0, 0), area)
        frames.append(frame)
    # A frame that shows nothing new makes the one before it last longer. In the others, what is as it was is left
    # clear, so only what changed is written.
    clear = Image.new("P", (WIDTH, HEIGHT), CLEAR)
    kept = [frames[0]]
    written = [frames[0]]
    times = [asked[0]]
    for frame, ms in zip(frames[1:], asked[1:]):
        changed = ImageChops.difference(indices(kept[-1]), indices(frame))
        if changed.getbbox() is None:
            times[-1] += ms
            continue
        step = frame.copy()
        step.paste(clear, (0, 0), changed.point(lambda v: 0 if v else 255))
        step.info["transparency"] = CLEAR
        kept.append(frame)
        written.append(step)
        times.append(ms)
    out = DOCS / "tour.gif"
    written[0].save(out, save_all=True, append_images=written[1:], duration=times, loop=0, disposal=1, optimize=False)
    print(f"tour.gif: {WIDTH}x{HEIGHT}, {len(kept)} frames, {sum(times) / 1000:.1f} s, {out.stat().st_size // 1024} KB")
    # Read back, it must show what was drawn.
    with Image.open(out) as gif:
        if gif.n_frames != len(kept):
            sys.exit(f"tour.gif: {gif.n_frames} frames read back, {len(kept)} drawn")
        for index, frame in enumerate(kept):
            gif.seek(index)
            if ImageChops.difference(gif.convert("RGB"), frame.convert("RGB")).getbbox() is not None:
                sys.exit(f"tour.gif: frame {index} reads back differently")


if __name__ == "__main__":
    main()
