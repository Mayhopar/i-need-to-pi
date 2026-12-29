# Pig

**Mini Figma in Pi. Short for Pigma.** You and your agent, one canvas. For ideas, before code.

<p align="center"><img src="assets/readme/pig.webp" width="128" alt="A pig's face in the dark, its eyes light up"></p>

![Asked for a pricing page, the agent draws it in Pig. It is opened, and its price changed by hand](assets/readme/draw.gif)

## Install

Needs [Pi Roam](https://github.com/earendil-works/pi) 1.10 or later.

1. **Plugins → Add plugin.** Paste `git:github.com/forktheseguys/pig`
2. **Look up**, then **Install**. Press **Cmd+R** (Ctrl+R on Windows and Linux).
3. Open a chat in a project. Press **+** above it, pick **Pig**.

Also part of [I need to Pi](https://github.com/forktheseguys/i-need-to-pi), from 0.0.4. Install one, not both.

## Use it to

### Sketch an app

> Draw three phone screens in Pig: home, one order, settings.

![Three phone screens of a shop's app in Pig, beside the chat](assets/readme/screens.webp)

### Plan a page

> And the dashboard, for the desktop.

![A dashboard in Pig: sales, seven days as bars, last orders](assets/readme/dashboard.webp)

### Go back and forth

> Make Pro stand out.

You change the price. Agent changes the card. Both stay.

![The agent's change lands on the open canvas, Undo takes it back, Redo brings it again](assets/readme/together.gif)

### Compare at real size

> Show me the icon at real sizes in Pig, dark and white.

![An icon before and after, from 16 to 64 pixels, on dark and on white](assets/readme/icons.webp)

### Review words

> Assemble the copy in Pig for me to review.

Change text on the canvas. Agent reads what you left.

![Two headlines and a line on one board, one of them being changed](assets/readme/words.webp)

### Then build

> Build `designs/Pricing.html`.

Agent reads the file: same boxes, same colors, same words.

## How it works

- **A design is a file.** HTML, in your project's `designs/` folder. Git sees it.
- **No Save button.** Changes save themselves.
- **Agent's changes land while you watch.** Undo takes them back, as long as the design is open.
- **Both at the same moment?** Pig says so. Agent's version shows, yours is in Undo.
- **Agent has the rules** ([one page](docs/format.md)) and a checker.
- **Nothing runs in a design.** No scripts, no links, nothing loaded from outside.
- **Pi's colors.** Dark or light, your theme.

## Draw

Boards, boxes, text, auto layout, components, variables, shadows, blurs, guides.

| Key | Does |
| --- | --- |
| V, H | Select, move around |
| F, R, T | Frame, box, text |
| Pinch, two fingers | Zoom, move around |
| Cmd+click | Pick the layer under the pointer |
| Enter | Edit the picked text |
| Shift+A | Auto layout |
| Shift+1, Shift+0 | See everything, real size |
| Cmd+Z | Undo, the agent's changes too |

## Not yet

- Ordinary web pages don't open. Ask the agent to redraw one.
- No gradients, no SVG.
- No export to a picture.
- No rename or delete in the list. Finder or the agent does it.
- Not made for a phone.
- Agent saves in the very millisecond you do: its save can be lost.

Only the beginning.

## When something is wrong

| Pig says | Do |
| --- | --- |
| This file has a mistake | Ask the agent to fix it. Or **Use this version**, if offered: your last good one |
| This design's file is gone | **Put it back**, if offered |
| Your last changes aren't saved yet | Wait. Pi is away. Keep the page open |
| Larger than 8 MB | Fewer or smaller pictures |
| You can't open designs here | Read the line under it. Mostly: ask the owner for **Use** of the machine |

## Small

The editor is [plain](https://github.com/forktheseguys/plain): two files, 405 KB, 114 KB zipped. No packages, no build. `vendor/` holds it, `look.css` gives it Pi's colors.

## License

[MIT](LICENSE). plain is [MIT](vendor/LICENSE) too. Not affiliated with Figma or Earendil.

The pictures show the real plugin on a test Pi, in I need to Pi's look, with a scripted model.
