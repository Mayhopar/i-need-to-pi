#!/usr/bin/env python3
"""Makes the README's moving pictures of the films `shots.e2e.ts` took: `docs/tour.gif`, the whole tour, and short ones
of one thing each, `docs/browser.webp`, `docs/unread.webp` and `docs/limits.webp`. `python3 tour.py browser unread` makes only those named.

A frame of the film is the page whole. Here it gets the Mac app's controls and stands as a window on the meadow, with
the pointer drawn where it was: that is the scene. The camera the frame names sees the scene whole or a part of it
closer, and closer everything grows as one picture: the meadow, the window's shadow, corners and edge, and the page. The
caption is no part of the scene: it lies over the picture, always in one place and at one size.

Every frame is drawn in one palette. While the camera stands still the meadow is drawn once, so what stays the same from
one frame to the next costs nothing in the file; only the camera's moves write the whole picture again.

Reads `SHOTS_OUT` (else /tmp/i-need-to-pi-shots/raw), writes into `docs/`. Needs what `frame.py` needs.
"""

import json
import sys
from collections import Counter

from PIL import Image, ImageChops, ImageDraw, ImageFilter

from frame import DOCS, HERE, LOOKS, RADIUS, RAW, controls, data_url, render

# The scene, which is the picture where the camera sees all of it, and the window in it (px).
WIDTH, HEIGHT = 1360, 890
WINDOW = (80, 44, 1200, 750)
CAPTION = (290, 816, 780, 50)
# How long a held frame shows, against what the film asked: the film is unhurried, a README's picture is not.
HOLD = 0.8
# The pointer's size where the camera sees the whole scene. Closer it grows, but less than the scene does: as much, and
# it would cover the ring it points at in the sidebar's foot, and reach the caption.
POINTER = 1.35
# Where the film says the camera moves, the frames drawn on its way and how long each shows (ms).
EASE = (8, 40)
# On its way the meadow is new in every frame, and its grass is what costs. Nobody reads grass in a move: there it is
# softened by this much (px of the picture) and drawn in this few of its colours, not mixed in dots.
BLUR = 2.5
SOFT = 32
# Of the 255 colours, how many are the meadow's. The rest are the page's: the most frequent as they are.
MEADOW = 64
EXACT = 40
CLEAR = 255
# The page as the film took it, twice its size, with this much room around it (px of the film), so that a view may reach
# past the window.
PAD = 240
FRAME = "#2f2b2a"


def backdrop() -> Image.Image:
    """
    The scene without its page, twice its size: the meadow, and on it the window's place, which is its shadow, and the
    frame's colour where the page will stand.
    """
    x, y, w, h = WINDOW
    html = (
        f'<html><body style="margin:0;width:{WIDTH}px;height:{HEIGHT}px;'
        f'background:url({data_url(HERE / "meadow.jpg")}) center/cover">'
        f'<div style="position:absolute;left:{x}px;top:{y}px;width:{w}px;height:{h}px;border-radius:{RADIUS}px;'
        f'background:{FRAME};box-shadow:{LOOKS["dark"]["shadow"]}"></div></body></html>'
    )
    return render(html, WIDTH, HEIGHT, 2).convert("RGB")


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


def rounded(box: tuple[float, float, float, float], radius: float, line: float = 0) -> Image.Image:
    """
    What a rounded rectangle (its left, top, width and height, in px of the picture and parts of them) covers of the
    picture: filled, or with `line` its outline alone.
    """
    over = 4
    x, y, w, h = box
    # Pillow draws a rectangle its far edges included.
    corners = (x * over, y * over, (x + w) * over - 1, (y + h) * over - 1)
    mask = Image.new("L", (WIDTH * over, HEIGHT * over), 0)
    draw = ImageDraw.Draw(mask)
    if line:
        draw.rounded_rectangle(corners, radius=radius * over, outline=255, width=round(line * over))
    else:
        draw.rounded_rectangle(corners, radius=radius * over, fill=255)
    return mask.resize((WIDTH, HEIGHT), Image.BOX)


def touched(mask: Image.Image) -> Image.Image:
    """All a mask covers, to its edges' last touched px."""
    return mask.point(lambda v: 255 if v else 0)


# What the camera sees: the scene's px at the picture's left and top, and how many of them the picture is wide.
View = tuple[float, float, float]


class Sight:
    """What stays the same in every frame of one view: the scene without its page, and where the window stands."""

    def __init__(self, back: Image.Image, view: View):
        left, top, wide = view
        self.zoom = WIDTH / wide
        x, y, w, h = WINDOW
        self.back = back.resize((WIDTH, HEIGHT), Image.LANCZOS,
                                box=(left * 2, top * 2, (left + wide) * 2, (top + HEIGHT / self.zoom) * 2))
        self.window = ((x - left) * self.zoom, (y - top) * self.zoom, w * self.zoom, h * self.zoom)
        self.mask = rounded(self.window, RADIUS * self.zoom)
        self.edge = rounded(self.window, RADIUS * self.zoom, line=0.75 * self.zoom)
        # What a frame draws again: the window and the caption's bar.
        self.area = ImageChops.lighter(touched(self.mask), touched(rounded(CAPTION, CAPTION[3] / 2)))


class Frame:
    """One picture of the film: where in it something but the meadow is drawn, through which view, and how long."""

    def __init__(self, picture: Image.Image, area: Image.Image, view: View, ms: int, still: bool, held: bool):
        self.picture = picture
        self.area = area
        self.view = view
        self.ms = ms
        # Whether the camera stands still in it, and whether it is there to be read.
        self.still = still
        self.held = held


class Stage:
    """What every frame is drawn with."""

    def __init__(self, film: dict):
        # The scene's px per page px.
        self.scale = WINDOW[2] / film["width"]
        self.back = backdrop()
        self.sights: dict[View, Sight] = {}
        self.controls = {look: controls_over(look) for look in LOOKS}
        self.arrow = pointer()
        self.captions: dict[tuple[str, str], Image.Image] = {}

    def view(self, camera: dict) -> View:
        """
        What a camera sees. It names the page's px at the picture's left and top, which may lie before the page's own
        first one, on the meadow, and how many times closer than the whole scene it is. It never sees past the scene.
        """
        wide, high = WIDTH / camera["zoom"], HEIGHT / camera["zoom"]
        left = WINDOW[0] + camera["x"] * self.scale
        top = WINDOW[1] + camera["y"] * self.scale
        return (min(max(left, 0), WIDTH - wide), min(max(top, 0), HEIGHT - high), wide)

    def sight(self, view: View) -> Sight:
        if view not in self.sights:
            self.sights[view] = Sight(self.back, view)
        return self.sights[view]

    def draw(self, shot: dict, view: View) -> tuple[Image.Image, Image.Image]:
        """The picture of one frame of the film through a view, and where it drew over the meadow."""
        sight = self.sight(view)
        x, y, _, _ = sight.window
        page = Image.open(RAW / shot["file"]).convert("RGB")
        over = self.controls[shot["look"]]
        page.paste(over, (0, 0), over)
        # The room around the page has the colour of the page's own edge, so the window's edge takes no other in.
        room = Image.new("RGB", (page.width + 2 * PAD, page.height + 2 * PAD), page.getpixel((0, page.height // 2)))
        room.paste(page, (PAD, PAD))
        # From the film's own px straight to the picture's: at the closest they are the same size.
        per = 2 / (self.scale * sight.zoom)
        start = (PAD - x * per, PAD - y * per)
        seen = room.resize((WIDTH, HEIGHT), Image.LANCZOS,
                           box=(*start, start[0] + WIDTH * per, start[1] + HEIGHT * per))
        picture = Image.composite(seen, sight.back, sight.mask)
        picture.paste(Image.new("RGB", picture.size, LOOKS[shot["look"]]["edge"]), (0, 0), sight.edge)
        # The pointer, and a ring around its tip where it presses. It may reach over the window's edge.
        size = POINTER * sight.zoom ** 0.5
        arrow = self.arrow.resize((round(26 * size), round(32 * size)), Image.LANCZOS)
        tip = (x + shot["x"] * self.scale * sight.zoom, y + shot["y"] * self.scale * sight.zoom)
        if shot["click"]:
            ring = Image.new("L", picture.size, 0)
            reach = 13 * size
            ImageDraw.Draw(ring).ellipse(
                (tip[0] - reach, tip[1] - reach, tip[0] + reach, tip[1] + reach), fill=70, outline=200, width=round(2 * size))
            ring = ImageChops.multiply(ring, sight.mask)
            picture.paste(Image.new("RGB", picture.size, "#ffffff"), (0, 0), ring)
        place = (round(tip[0] - 2 * size), round(tip[1] - 2 * size))
        picture.paste(arrow, place, arrow)
        area = sight.area.copy()
        area.paste(255, place, touched(arrow.getchannel("A")))
        words = (shot["title"], shot["text"])
        if words not in self.captions:
            self.captions[words] = caption(*words)
        bar = self.captions[words]
        picture.paste(bar, CAPTION[:2], bar)
        return picture, area

    def film(self, shots: list[dict]) -> list[Frame]:
        """
        Every picture of the film. Where a frame says the camera moves to it, the way there is drawn first: the same
        page, seen from in between.
        """
        frames = []
        before = None
        for shot in shots:
            view = self.view(shot["camera"])
            if shot["ease"] and before is not None and before != view:
                count, ms = EASE
                for step in range(1, count + 1):
                    part = step / (count + 1)
                    part = part * part * (3 - 2 * part)
                    # Each step grows the picture by the same part of itself, as a camera on its way does, and the
                    # view's corner goes with its width, so the scene grows around one point.
                    wide = before[2] * (view[2] / before[2]) ** part
                    gone = (wide - before[2]) / (view[2] - before[2])
                    way = (before[0] + (view[0] - before[0]) * gone, before[1] + (view[1] - before[1]) * gone, wide)
                    frames.append(Frame(*self.draw(shot, way), way, ms, still=False, held=False))
            hold = shot["ms"] > 150
            shown = round(shot["ms"] * (HOLD if hold else 1) / 10) * 10
            frames.append(Frame(*self.draw(shot, view), view, shown, still=True, held=hold))
            before = view
        return frames


def indices(frame: Image.Image) -> Image.Image:
    """A palette picture's indices as greys, to compare two frames of one palette."""
    return Image.frombytes("L", frame.size, frame.tobytes())


def palette(frames: list[Frame], backs: list[tuple[Image.Image, Image.Image]]) -> Image.Image:
    """
    One palette for the film: the meadow's colours, the page's most frequent ones as they are, and for the rest of the
    page a cut of its colours in which a rare one (a red bar, a green dot) weighs nearly as much as the background.
    `backs` is the meadow in each still view, with where it is covered. The meadow's colours come last.
    """
    seen: Counter = Counter()
    for frame in frames:
        part = Image.composite(frame.picture, Image.new("RGB", frame.picture.size, FRAME), frame.area)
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
    sheet = Image.new("RGB", (WIDTH, HEIGHT * len(backs)))
    for index, (back, area) in enumerate(backs):
        sheet.paste(Image.composite(Image.new("RGB", back.size, (120, 170, 90)), back, area), (0, HEIGHT * index))
    sky = sheet.quantize(MEADOW, method=Image.Quantize.MEDIANCUT, kmeans=3).getpalette()[: MEADOW * 3]
    colours = [value for colour in exact for value in colour] + cut + sky
    colours += [0] * (768 - len(colours))
    holder = Image.new("P", (1, 1))
    holder.putpalette(colours)
    return holder


def film_of(name: str) -> dict:
    script = RAW / f"{name}.json"
    if not script.is_file():
        sys.exit(f"no {script.name} in {RAW}: run shots.e2e.ts first")
    return json.loads(script.read_text())


def cut(name: str) -> dict:
    """The frames of the picture `name`: a film of its own, or a part of the tour's."""
    if name in ("browser", "limits"):
        return film_of(name)
    tour = film_of("film")
    frames = tour["frames"]
    if name == "unread":
        part = [dict(shot) for shot in frames if shot["title"] == "Mark as unread"]
        # It starts again right after: what it shows, the dot, stays for a moment.
        part[-1]["ms"] *= 2
        return {**tour, "frames": part}
    end = next(at for at, shot in enumerate(frames) if shot["title"] == "Dark and light")
    return {**tour, "frames": frames[:end] + film_of("browser")["frames"] + frames[end:]}


def short(name: str) -> None:
    """A short one, which the README shows in place: WebP is a fifth of a GIF, and every browser that shows GitHub reads it."""
    film = cut(name)
    drawn = Stage(film).film(film["frames"])
    out = DOCS / f"{name}.webp"
    first, *rest = [frame.picture for frame in drawn]
    first.save(out, save_all=True, append_images=rest, duration=[frame.ms for frame in drawn], loop=0, quality=82, method=6)
    print(f"{out.name}: {WIDTH}x{HEIGHT}, {sum(frame.ms for frame in drawn) / 1000:.1f} s, {out.stat().st_size // 1024} KB")


def make(name: str) -> None:
    film = cut(name)
    stage = Stage(film)
    drawn = stage.film(film["frames"])
    still = {frame.view: stage.sight(frame.view) for frame in drawn if frame.still}
    # The palette looks at the held frames: between them the pointer or the camera alone moves.
    colours = palette([frame for frame in drawn if frame.held], [(sight.back, sight.area) for sight in still.values()])
    # The window and the bar of each frame are drawn in their nearest colours. The palette's last place means "as
    # before", so a px that landed on it takes the colour nearest to that place's.
    listed = colours.getpalette()
    spare = listed[CLEAR * 3:CLEAR * 3 + 3]
    nearest = min(range(CLEAR), key=lambda at: sum((a - b) ** 2 for a, b in zip(listed[at * 3:at * 3 + 3], spare)))
    solid = [nearest if index == CLEAR else index for index in range(256)]
    # The meadow once for each place the camera stands still at, its colours mixed in dots: drawn again for a frame, the
    # dots would swim. On the camera's way it is soft and in a few colours.
    backs = {view: sight.back.quantize(palette=colours, dither=Image.Dither.FLOYDSTEINBERG).point(solid)
             for view, sight in still.items()}
    few = stage.back.quantize(SOFT, method=Image.Quantize.MEDIANCUT, kmeans=3)
    frames = []
    for shot in drawn:
        if shot.still:
            frame = backs[shot.view].copy()
        else:
            soft = stage.sight(shot.view).back.filter(ImageFilter.GaussianBlur(BLUR))
            soft = soft.quantize(palette=few, dither=Image.Dither.NONE).convert("RGB")
            frame = soft.quantize(palette=colours, dither=Image.Dither.NONE).point(solid)
        frame.paste(shot.picture.quantize(palette=colours, dither=Image.Dither.NONE).point(solid), (0, 0), shot.area)
        frames.append(frame)
    asked = [shot.ms for shot in drawn]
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
    out = DOCS / f"{name}.gif"
    # Named here, the palette is written once and not with every frame.
    written[0].save(out, save_all=True, append_images=written[1:], duration=times, loop=0, disposal=1, optimize=False,
                    palette=bytes(listed))
    print(f"{out.name}: {WIDTH}x{HEIGHT}, {len(kept)} frames, {sum(times) / 1000:.1f} s, {out.stat().st_size // 1024} KB")
    # Read back, it must show what was drawn.
    with Image.open(out) as gif:
        if gif.n_frames != len(kept):
            sys.exit(f"{out.name}: {gif.n_frames} frames read back, {len(kept)} drawn")
        for index, frame in enumerate(kept):
            gif.seek(index)
            if ImageChops.difference(gif.convert("RGB"), frame.convert("RGB")).getbbox() is not None:
                sys.exit(f"{out.name}: frame {index} reads back differently")


if __name__ == "__main__":
    for each in sys.argv[1:] or ["tour", "browser", "unread", "limits"]:
        make(each) if each == "tour" else short(each)
