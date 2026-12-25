# I need to Pi

A calm, clean look for [Pi Roam](https://github.com/earendil-works/pi). Soft colors, thin icons, a tidy sidebar, and rings that show how much of your Claude and Codex plans you've used.

| Dark | Light |
| --- | --- |
| ![Pi Roam in dark](docs/dark.png) | ![Pi Roam in light](docs/light.png) |

## Install

1. In Pi Roam, open **Plugins → Add plugin**.
2. Paste this:

```text
git:github.com/Mayhopar/i-need-to-pi
```

3. Press **Cmd+R** (Ctrl+R on Windows and Linux).

That's it. Needs Pi Roam 1.10 or later.

**Says "installing its dependencies failed"?** Pi needs [Node.js](https://nodejs.org) to install from GitHub. Install it, restart Pi and try again. Or skip Node.js: [download the ZIP](https://github.com/Mayhopar/i-need-to-pi/archive/refs/heads/main.zip), unzip it somewhere it can stay, and paste that folder's path in step 2 instead.

Don't like it? Turn it off on the **Plugins** page and you have the usual Pi back.

## What's inside

Seven plugins, each with its own switch:

- **[Facelift](facelift/README.md)**: the colors, light and dark
- **[Framelift](framelift/README.md)**: the sidebar, tabs and icons, and the apps beside a chat
- **[Limits](limits/README.md)**: the Claude and Codex rings
- **[Status](status/README.md)**: what's going on, above the chat input
- **[Tasks](tasks/README.md)**: a five-column board for you and your agents
- **[Agent Graph](graph/README.md)**: a live map of what every agent is doing
- **[Pipeline](pipeline/README.md)**: what a pipeline run is doing, right of the chat

Point at a ring to see every limit and when it resets:

| Dark | Light |
| --- | --- |
| ![Claude's limits in dark](docs/limits-dark.png) | ![Claude's limits in light](docs/limits-light.png) |

## Good to know

- **Limits uses the Claude and Codex accounts you connected to Pi**, only to ask Anthropic and OpenAI how much you've used. Your sign-in goes only to its own company and is never stored. The numbers come from addresses neither company documents, so they may stop working one day.
- The Mac app draws the buttons at the top left and the window's corners. No plugin can change those.
- Had [pi-roam-facelift](https://github.com/Mayhopar/pi-roam-facelift) installed? Remove it first; it's included here.
- Tested on Pi Roam 1.10.0 on macOS.

## Credits

The dark look comes from [Paradev](https://github.com/paradevai/paradev), most icons from [Lucide](https://lucide.dev). [MIT](LICENSE), with [third-party notices](THIRD-PARTY-NOTICES.md). Not affiliated with Earendil, Anthropic or OpenAI.
