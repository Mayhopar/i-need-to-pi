<p align="center"><img src="docs/logo.svg" width="200" alt="The letter P, a grinning boy in a striped shirt, relieves himself on the i"></p>

<h1 align="center">I need to Pi</h1>

<p align="center"><b>A calmer <a href="https://github.com/earendil-works/pi">Pi Roam</a>, with what you need right beside the chat.</b></p>

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/hero-light.jpg">
  <img src="docs/hero-dark.jpg" alt="Pi Roam with I need to Pi: a quiet sidebar and the chat">
</picture>

## Install

1. In Pi Roam, open **Plugins → Add plugin** and paste:

   ```text
   git:github.com/forktheseguys/i-need-to-pi
   ```

2. Press **Look up**, then **Install**.
3. Press **Cmd+R** (Ctrl+R on Windows and Linux).

Needs Pi Roam 1.10 or later. Something went wrong? [Look here](#good-to-know).

## What you get

| You want to | Use |
| --- | --- |
| See the app you're building, and click what's wrong | [Browser](#browser) |
| Come back to a chat later | [Mark as unread](#mark-as-unread) |
| Sketch a screen before any code | [Pig](#pig) |
| Talk to the people you build with | [Talk](#talk) |
| Keep track of what's next | [Tasks](#tasks) |
| Plan when to do it | [Calendar](#calendar) |
| See what all your agents are doing | [Agent Graph](#agent-graph) |
| Know how much of your Claude and Codex plans is left | [Limits](#limits) |
| Know if a `/pipeline` run is stuck | [Pipeline](#pipeline) |

One install. Each has its own switch on the **Plugins** page, so turn off what you don't want.

**Where they are:** Browser, Pig, Tasks, Calendar and Agent Graph open beside a chat, from the button at its top right. Pin the ones you use, and they stay in the top bar. Talk and Limits are in the sidebar.

![The list of apps beside a chat, two of them pinned in the top bar](docs/apps.png)

## Browser

**Click what's wrong. Say what should change. Pi fixes it.**

![A shop open beside the chat. Its grey button is clicked, "Too grey. Use the orange of the chair." is sent to Pi, and the button turns orange](docs/browser.webp)

Ask Pi: "Run this project and open it in the browser." Your real app opens beside the chat, and you can use it. Try it as a phone or a tablet, too.

[How it works, and before you sign in anywhere](browser/README.md)

## Mark as unread

**Not now? Right-click the chat, and its dot is back until you open it.**

![A chat in the sidebar is right-clicked, "Mark as unread" is chosen, and the chat has its dot again](docs/unread.webp)

More for your sidebar:

- **Archive** a chat with one click.
- **Drag** chats and projects into your own order.
- **Open project…** opens the Mac's own folder window. Pick a folder, and you're in.

[Everything about the window](framelift/README.md)

## Pig

**Mini Figma in Pi. Short for Pigma.**

![Asked for a pricing page, the agent draws it in Pig. It is opened, and its price changed by hand](pig/assets/readme/draw.gif)

Ask Pi: "Draw a pricing page in Pig." Change it by hand, then ask again. You both work on one canvas.

[What to use it for, keys](pig/README.md)

## Talk

**Private chat with the people you build with, under your agent chats.**

![A conversation with Kim in Pi: her screenshot, text and code](talk/assets/readme/conversation.webp)

Send someone a link. They open it in their browser and install nothing. Drag them onto an agent chat, and they can watch or join in. Your messages are encrypted, so your agents don't read along.

[Inviting, new devices, what it protects](talk/README.md)

## Tasks

**One board for you and your agents.**

![The task board beside a chat](docs/tasks.png)

Press play on a card, and a new chat starts on that task. Agents add and move cards themselves.

[More about Tasks](tasks/README.md)

## Calendar

**Your tasks and automations, day by day.**

![The calendar beside a chat: five days with tasks and automations, and the list of what is planned](docs/calendar.png)

Drag a task onto a time, and it's planned. Drag its edge to give it longer, and tick it off when it's done. A plan is only for you: nothing starts by itself.

Automations need Mario Zechner's [Automation plugin](https://github.com/badlogic/pi-roam-automation), which is a separate install. Everything else works without it.

[More about Calendar](calendar/README.md)

## Agent Graph

**What every agent is doing, on one map.**

![Agent Graph: every session, its turns, their tool calls and a subagent](docs/graph.png)

It changes while they work. Green is done, red went wrong. Click a card to see what it did.

[More about Agent Graph](graph/README.md)

## Limits

**How much of your Claude and Codex plans is used, before you run out.**

![The camera goes to the rings at the sidebar's foot. Pointed at, they show Claude's and Codex's limits, and it goes back to the whole window](docs/limits.webp)

A ring for each plan at the bottom of the sidebar. Amber from 70%, red from 90%. Point at it to see when it starts again.

[More about Limits](limits/README.md)

## Pipeline

**Who is working, how far they are, and whether anything is stuck.**

![The panel right of a chat that started a pipeline run](docs/pipeline.png)

For runs of our [`/pipeline` skill](https://github.com/forktheseguys/pipeline), which is a separate install. In any other chat, it shows the chat's subagents.

[More about Pipeline](pipeline/README.md)

## Good to know

<details>
<summary><b>Installing didn't work</b></summary>

**"Installing its dependencies failed":** Pi needs [Node.js](https://nodejs.org) to install from GitHub. Install it, restart Pi and try again.

**Without Node.js:** [download the ZIP](https://github.com/forktheseguys/i-need-to-pi/archive/refs/heads/main.zip) and unzip it somewhere it can stay. Paste that folder's path in step 1 instead.

**Had one of these before?** Remove it first, it's part of this: [pi-roam-facelift](https://github.com/Mayhopar/pi-roam-facelift), [Pig](https://github.com/forktheseguys/pig), [Talk](https://github.com/forktheseguys/talk) or `npm:pi-roam-browser`.

</details>

<details>
<summary><b>Updating</b></summary>

When there is a newer version, a card at the bottom of the sidebar says what changed. Press **Update**.

**Installed from the ZIP?** The card says **Download**. Put the new files in place of the old ones and restart Pi.

**No card, and your version is 1.0.0 to 1.8.0?** Those are older than 0.0.3. Open any of these plugins on the **Plugins** page and press **Update to …** once.

</details>

<details>
<summary><b>What it sends, downloads and keeps</b></summary>

- **Limits** asks Anthropic and OpenAI how much you've used, with the accounts you connected to Pi. Your sign-in goes only to its own company and is never stored.
- **Browser** downloads nothing until you press **Install**: then Playwright (3 MB, from npm) and Chromium (about 200 MB, from Playwright's servers). Sites you sign in to stay signed in for all chats of a project, and agents can act there. Use test accounts.
- **Talk** encrypts messages on your device. [What that protects, and what not](talk/README.md#what-it-protects-and-what-not).
- **Version** looks at this repository's [changelog](version/CHANGELOG.md) once a day. It sends nothing about you.
- **Pipeline** only reads. It never stops, merges or cleans up anything.

</details>

<details>
<summary><b>All twelve plugins</b></summary>

[Facelift](facelift/README.md) (the colors), [Framelift](framelift/README.md) (the window, the sidebar, the icons), [Limits](limits/README.md), [Tasks](tasks/README.md), [Calendar](calendar/README.md), [Browser](browser/README.md), [Agent Graph](graph/README.md), [Pig](pig/README.md), [Talk](talk/README.md), [Pipeline](pipeline/README.md), [Open project](open-project/README.md) (the Mac's folder window) and [Version](version/README.md) (the update card).

Tested on Pi Roam 1.10 and 1.12, on macOS. The folder window is for the Mac your Pi runs on.

</details>

**Questions, ideas?** [Talk to us on Discord](https://discord.com/channels/1456806362351669492/1585415875241054210). **Rather watch?** [The whole tour, in under a minute](docs/tour.gif).

## Credits

The dark look comes from [Paradev](https://github.com/paradevai/paradev). Browser is a fork of [Pi Roam Browser](https://github.com/rolandkakonyi/pi-roam-browser) by [Roland Kákonyi](https://github.com/rolandkakonyi). Pig is made with [plain](https://github.com/forktheseguys/plain). Calendar shows automations through the contract of [Automation](https://github.com/badlogic/pi-roam-automation) by [Mario Zechner](https://github.com/badlogic). Most icons are from [Lucide](https://lucide.dev).

[MIT](LICENSE), with [third-party notices](THIRD-PARTY-NOTICES.md). Not affiliated with Earendil, Anthropic or OpenAI. The pictures show a staged demo.
