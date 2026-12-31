#!/usr/bin/env python3
"""Draws the README's pictures from the raw ones `shots.e2e.ts` took.

Around each page it draws the Mac app's window: its corners, its edge and shadow, and the app's own controls at the
title bar's start (the page keeps their room free). The two pictures of the whole look stand on the meadow; the
others are the window alone, on nothing. The pipeline's panel in its states becomes one strip.

Reads `SHOTS_OUT` (else /tmp/i-need-to-pi-shots/raw), writes into `docs/`. Needs Pillow and a headless Chromium
(`CHROME_SHELL`, else Playwright's headless shell, else Google Chrome).
"""

import base64
import glob
import os
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image

HERE = Path(__file__).resolve().parent
DOCS = HERE.parent
RAW = Path(os.environ.get("SHOTS_OUT", "/tmp/i-need-to-pi-shots/raw"))

# The app's controls, as the Mac app draws them: measured from a real window.
LOOKS = {
    "dark": dict(pill="#22201f", line="#423e3a", ink="#e8e8e8", dim="#6d6a68", div="#363433", edge="#595655",
                 shadow="0 18px 44px rgba(0,0,0,.45),0 4px 12px rgba(0,0,0,.25)", pill_shadow="0 4px 14px rgba(0,0,0,.18)",
                 card="#151110", text="#a8a5a3"),
    "light": dict(pill="#ffffff", line="#e4e2de", ink="#262422", dim="#b9b6b2", div="#eceae7", edge="#cfccc8",
                  shadow="0 18px 44px rgba(0,0,0,.22),0 4px 12px rgba(0,0,0,.1)", pill_shadow="0 2px 10px rgba(0,0,0,.07)",
                  card="#ffffff", text="#676360"),
}
RADIUS = 26


def chrome_binary() -> list[str]:
    asked = os.environ.get("CHROME_SHELL")
    shells = glob.glob(os.path.expanduser(
        "~/Library/Caches/ms-playwright/chromium_headless_shell-*/chrome-headless-shell-*/chrome-headless-shell"))
    if asked:
        return [asked]
    if shells:
        return [sorted(shells)[-1]]
    return ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "--headless=new"]


def data_url(path: Path) -> str:
    kind = "jpeg" if path.suffix in (".jpg", ".jpeg") else "png"
    return f"data:image/{kind};base64,{base64.b64encode(path.read_bytes()).decode()}"


def render(html: str, width: int, height: int, scale: int) -> Image.Image:
    """The page `html` as a picture `width` by `height` px of the page, at `scale`, its background kept clear."""
    with tempfile.TemporaryDirectory() as folder:
        page = Path(folder) / "page.html"
        out = Path(folder) / "out.png"
        page.write_text(html, encoding="utf-8")
        # Some headless windows are shorter than asked: ask for more and cut.
        subprocess.run(
            [*chrome_binary(), "--disable-gpu", "--hide-scrollbars", f"--force-device-scale-factor={scale}",
             "--default-background-color=00000000", f"--window-size={width},{height + 160}",
             f"--screenshot={out}", page.as_uri()],
            check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=120,
        )
        picture = Image.open(out).convert("RGBA")
        return picture.crop((0, 0, width * scale, height * scale))


def at(x, y, w, h, css, inner=""):
    return (f'<div style="position:absolute;box-sizing:border-box;left:{x}px;top:{y}px;width:{w}px;height:{h}px;'
            f'{css}">{inner}</div>')


def controls(look: str) -> str:
    """The Mac app's own controls at the title bar's start: the markup, to stand over a page's top left corner."""
    c = LOOKS[look]

    def light(cx, fill, edge):
        return at(cx - 7, 19, 14, 14, f"border-radius:50%;background:{fill};border:.5px solid {edge}")

    def chevron(cx, d, colour):
        return (f'<svg style="position:absolute;left:{cx - 8}px;top:18px" width="16" height="16" fill="none" '
                f'stroke="{colour}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">'
                f'<path d="{d}"/></svg>')

    def pill(x, w):
        return at(x, 8, w, 36, f"border-radius:18px;background:{c['pill']};border:1px solid {c['line']};"
                               f"box-shadow:{c['pill_shadow']}")

    mark = (f'<svg style="position:absolute;left:189px;top:18px" width="16" height="16" viewBox="0 0 4 4" '
            f'shape-rendering="crispEdges" fill="{c["ink"]}"><path d="M0 0h3v2h-1v-1h-1v1h1v1h-1v1h-1zM3 2h1v2h-1z"/></svg>')
    return (
        light(26, "#ec6765", "#de302c") + light(49, "#f2ca44", "#e6b102") + light(72, "#65c466", "#2caa2e")
        + pill(96, 73) + at(132, 18, 1, 16, f"background:{c['div']}")
        + chevron(114.5, "M10 3 5.5 8 10 13", c["ink"]) + chevron(150.5, "M6 3 10.5 8 6 13", c["dim"])
        + pill(179, 108) + mark + at(222, 20.25, 11.5, 11.5, "border-radius:50%;background:#5fcf56")
        + at(237, 18, 48, 16, f"color:{c['ink']}", "default")
    )


def window(raw: Path, look: str, width: int, height: int) -> str:
    """The page `raw` (`width` by `height`) as the Mac app's window: the markup of the window alone."""
    c = LOOKS[look]
    return (
        f'<div style="position:relative;width:{width}px;height:{height}px;border-radius:{RADIUS}px;'
        f'box-shadow:{c["shadow"]};font:400 13px/16px system-ui;-webkit-font-smoothing:antialiased">'
        f'<img src="{data_url(raw)}" style="display:block;width:{width}px;height:{height}px;border-radius:{RADIUS}px">'
        + at(0, 0, width, height, f"border-radius:{RADIUS}px;box-shadow:inset 0 0 0 .75px {c['edge']}")
        + controls(look)
        + "</div>"
    )


def page_size(raw: Path) -> tuple[int, int]:
    width, height = Image.open(raw).size
    return width // 2, height // 2


def save(picture: Image.Image, name: str, **options) -> None:
    path = DOCS / name
    if path.suffix == ".jpg":
        picture.convert("RGB").save(path, quality=90, optimize=True, progressive=True, **options)
    else:
        picture.save(path, optimize=True, **options)
    print(f"{name}: {picture.size[0]}x{picture.size[1]}, {path.stat().st_size // 1024} KB")


def hero(look: str) -> None:
    """The whole look on the meadow: the window with room around it, at the size a README shows it twice over."""
    raw = RAW / f"hero-{look}.png"
    width, height = page_size(raw)
    side, top, bottom = 150, 104, 124
    html = (
        f'<html><body style="margin:0;width:{width + 2 * side}px;height:{height + top + bottom}px;'
        f'background:url({data_url(HERE / "meadow.jpg")}) center/cover;padding:{top}px {side}px {bottom}px;box-sizing:border-box">'
        + window(raw, look, width, height) + "</body></html>"
    )
    save(render(html, width + 2 * side, height + top + bottom, 1), f"hero-{look}.jpg")


def alone(name: str, look: str, out: str, most: int = 2400) -> None:
    """A window alone, its shadow's room around it, on nothing."""
    raw = RAW / f"{name}.png"
    width, height = page_size(raw)
    pad_x, pad_top, pad_bottom = 56, 36, 72
    html = (
        f'<html style="background:transparent"><body style="margin:0;padding:{pad_top}px {pad_x}px {pad_bottom}px;'
        f'width:{width}px">' + window(raw, look, width, height) + "</body></html>"
    )
    picture = render(html, width + 2 * pad_x, height + pad_top + pad_bottom, 2)
    if picture.size[0] > most:
        picture = picture.resize((most, round(picture.size[1] * most / picture.size[0])), Image.LANCZOS)
    save(picture, out)


def strip(parts: list[tuple[str, str]], out: str) -> None:
    """The panel in its states, side by side on the card's colour, each over its name."""
    c = LOOKS["dark"]
    cells = []
    width = 0
    height = 0
    named = any(caption for _, caption in parts)
    for name, caption in parts:
        raw = RAW / f"{name}.png"
        w, h = page_size(raw)
        width += w + 24
        height = max(height, h)
        label = (f'<div style="padding:10px 20px 0;color:{c["text"]};font:500 12px/16px system-ui;'
                 f'letter-spacing:.02em">{caption}</div>') if named else ""
        cells.append(
            f'<div style="flex:none;width:{w}px"><img src="{data_url(raw)}" style="display:block;width:{w}px;height:{h}px">'
            f'{label}</div>'
        )
    width += 24
    height += 16 + (44 if named else 8)
    html = (
        f'<html style="background:transparent"><body style="margin:0;width:{width}px;-webkit-font-smoothing:antialiased">'
        f'<div style="display:flex;gap:24px;align-items:flex-start;box-sizing:border-box;width:{width}px;height:{height}px;'
        f'padding:16px 24px 0;background:{c["card"]};border-radius:20px;box-shadow:inset 0 0 0 1px #2a2827">'
        + "".join(cells) + "</div></body></html>"
    )
    save(render(html, width, height, 2), out)


def crop(name: str, out: str, radius: int = 0) -> None:
    """A part of the page as it was taken."""
    save(Image.open(RAW / f"{name}.png").convert("RGB"), out)


def main() -> None:
    if not RAW.is_dir():
        sys.exit(f"no raw pictures in {RAW}: run shots.e2e.ts first")
    hero("dark")
    hero("light")
    alone("apps-dark", "dark", "apps.png")
    alone("tasks-dark", "dark", "tasks.png")
    alone("calendar-dark", "dark", "calendar.png")
    alone("browser-dark", "dark", "browser.png")
    alone("graph-dark", "dark", "graph.png")
    alone("pipeline-dark", "dark", "pipeline.png")
    strip(
        [
            ("panel-running", "Running"),
            ("panel-stuck", "Stuck"),
            ("panel-blocked", "Blocked"),
            ("panel-done", "Done, with leftovers"),
        ],
        "pipeline-states.png",
    )
    strip([("panel-worktrees", "")], "pipeline-list.png")
    crop("limits-dark", "limits-dark.png")
    crop("limits-light", "limits-light.png")
    crop("sidebar-dark", "sidebar.png")


if __name__ == "__main__":
    main()
