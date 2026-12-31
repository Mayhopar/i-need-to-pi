<p align="center"><img src="docs/logo.svg" width="220" alt="The letter P, a grinning boy in a striped shirt, relieves himself on the i"></p>

# I need to Pi

A calm, clean look for [Pi Roam](https://github.com/earendil-works/pi), and what you want beside a chat: your plan limits, a task board, a browser for the app you are building, a live map of your agents, a design tool, private chat with the people you build with and a panel that watches pipeline runs. Projects open from the Mac's own folder window. One install.

![A tour of I need to Pi: the look, a chat marked as unread, the limits, the apps beside a chat, the task board, two areas made one, the agent graph and the pipeline's panel](docs/tour.gif)

| Dark | Light |
| --- | --- |
| ![Pi Roam with I need to Pi, in dark](docs/hero-dark.jpg) | ![Pi Roam with I need to Pi, in light](docs/hero-light.jpg) |

## Install

1. In Pi Roam, open **Plugins → Add plugin**.
2. Paste this:

```text
git:github.com/forktheseguys/i-need-to-pi
```

3. Press **Cmd+R** (Ctrl+R on Windows and Linux).

That's it. Needs Pi Roam 1.10 or later.

**Says "installing its dependencies failed"?** Pi needs [Node.js](https://nodejs.org) to install from GitHub. Install it, restart Pi and try again. Or skip Node.js: [download the ZIP](https://github.com/forktheseguys/i-need-to-pi/archive/refs/heads/main.zip), unzip it somewhere it can stay, and paste that folder's path in step 2 instead.

Don't like it? Turn it off on the **Plugins** page and you have the usual Pi back.

## Update

When a newer version is out, a card at the bottom of the sidebar says what changed: press **Update**.

**Installed from the ZIP or another folder?** The card says **Download** instead. Put the new files in place of the old ones, in the same folder, and restart Pi.

Installed it before 0.0.3 (the numbers were 1.0.0 to 1.8.0 then)? There is no card yet. Update once on the **Plugins** page: open any plugin of the bundle there and press **Update to …**.

## What's inside

Eleven plugins, each with its own switch:

| Plugin | What it does |
| --- | --- |
| **[Facelift](facelift/README.md)** | The colors, light and dark |
| **[Framelift](framelift/README.md)** | The window's frame, the sidebar, the icons, and the apps beside a chat |
| **[Limits](limits/README.md)** | How much of your Claude and Codex plans is used |
| **[Tasks](tasks/README.md)** | A five-column board for you and your agents, beside a chat |
| **[Browser](browser/README.md)** | The app you are building, beside the chat. Point at what is wrong and send it to Pi |
| **[Agent Graph](graph/README.md)** | A live map of what every agent is doing |
| **[Pig](pig/README.md)** | Mini Figma in Pi, for you and your agent. Short for Pigma |
| **[Talk](talk/README.md)** | Private chat with the people you build with, under your agent chats |
| **[Pipeline](pipeline/README.md)** | What a pipeline run and a chat's subagents are doing, right of the chat |
| **[Open project](open-project/README.md)** | The Mac's own folder window for a project or a new chat |
| **[Version](version/README.md)** | A card in the sidebar when a newer version is out |

## A calmer window

**Facelift** gives Pi softer greys, the system font and neutral buttons, in dark and in light. It follows your System, Light or Dark setting.

**Framelift** makes the sidebar and the title bar one lighter frame, with the chat a darker card inside it.

<img src="docs/sidebar.png" width="328" align="right" alt="The sidebar, with the Archive button on a chat pointed at">

- **Thin icons** all over, and one scale of rounded corners.
- **A chat alone has no tab row.** No "Chat" tab and no + above it: the chat starts at the top of the card.
- **Archive on every chat** you point at in the sidebar.
- **Mark as unread:** right-click a chat you want to come back to, and its dot is back until you open it.
- **Drag the sidebar into your order:** chats among chats, projects among projects. Drop a chat on a project to move it there.
- **Your account** is your initial at the sidebar's foot, next to the limits.

<br clear="right">

## Apps beside the chat

The button at the top right of the window opens the right panel of a chat. With nothing open it lists what can stand there: the bundle's apps first, then Pi's own views. With views open it hides them, and shows them again as they were.

Pin an app in that list and its button stays in the top bar.

**Need the whole width?** Drag the line between the chat and an app to the edge, and the two become one area with tabs. Drag a tab out to have them side by side again.

![The Apps list beside a chat, two apps pinned in the top bar](docs/apps.png)

## Limits

A ring at the sidebar's foot for each Claude and Codex subscription signed in to Pi: how much of its tightest limit is used. Amber from 70%, red from 90%. Point at a ring for every limit and when it starts again.

| Dark | Light |
| --- | --- |
| ![Claude's limits in dark](docs/limits-dark.png) | ![Claude's limits in light](docs/limits-light.png) |

## Tasks

One board for this Pi: Backlog, In progress, Blocked, Review, Done.

- **For you:** add a task, drag it between columns, filter by title.
- **For your agents:** they list, add, move and update tasks with tools of their own.
- **Start a session from a card:** the play button makes a new chat with the task as its first message, and the card then says how that chat stands.

It lives beside a chat: open it from the Apps list, or pin it and use its button in the top bar.

![The task board beside a chat](docs/tasks.png)

## Browser

The app you are building, open beside the chat. It runs there, and you can use it.

- **Ask:** "Run this project and open it in the browser."
- **Use it.** Click, type, scroll. Pi waits until you press **Hand back to Pi**.
- **Point at what is wrong.** Press Comment, click the thing, write, send. Pi gets your words, a picture and which element you meant.
- **Try it as a phone,** a tablet or any other size.

The first time you press **Install**, and it gets a browser of its own. [Sign-ins, what it protects, limits](browser/README.md).

![A shop open beside the chat that built it, a comment on its button: "Too grey. Use the orange of the chair."](docs/browser.png)

## Agent Graph

Projects, sessions, turns, tool calls and subagents as one graph that changes while the agents work. A card's color is its status: running, needs you, done, error, idle. Click a card for what it did; double-click to open its session.

It opens beside a chat for that session alone, or whole for every recent session.

![Agent Graph: every session, its turns, their tool calls and a subagent](docs/graph.png)

## Pig

Mini Figma in Pi. Short for Pigma. You and your agent, one canvas. For ideas, before code. Only the beginning.

- **Ask:** "Draw a pricing page in Pig." It appears in the list.
- **Change it** by hand. Everything saves itself.
- **Ask again.** The agent's change lands while you watch. Undo takes it back.

Designs are files in your project's `designs/` folder. [Use cases, keys, limits](pig/README.md). Pig also has [a repository of its own](https://github.com/forktheseguys/pig); with this bundle you have it already.

![Asked for a pricing page, the agent draws it in Pig. It is opened, and its price changed by hand](pig/assets/readme/draw.gif)

## Talk

Private chat with the people you build with, in the sidebar under your chats.

- **Invite someone** with a link. They open it in a browser and install nothing.
- **Write** text, code, links and screenshots.
- **Bring them into an agent chat:** drag them onto it, and say whether they watch, take part or work on it.
- **Send to Pi** passes a message on to an agent.
- **Your agents don't read along.** Messages are encrypted on your device and opened on theirs. [What that protects, and what not](talk/README.md#what-it-protects-and-what-not).

[New devices, limits](talk/README.md). Talk also has [a repository of its own](https://github.com/forktheseguys/talk); with this bundle you have it already.

![A conversation with Kim in Pi: her screenshot, text and code, the contacts in the sidebar under the agent chats](talk/assets/readme/conversation.webp)

## Pipeline

A quiet panel right of the chat, in the free space next to it. It takes no room from the chat, and it is gone when you open the right panel or the window is too narrow.

![The panel right of a chat that started a pipeline run](docs/pipeline.png)

<img src="docs/pipeline-list.png" width="339" align="right" alt="The Worktrees row unfolded: every worktree, by run">

It is for runs of [our `/pipeline` skill](https://github.com/forktheseguys/pipeline): agents plan a change, build it in git worktrees and review it. The skill is [a separate install](https://github.com/forktheseguys/pipeline#install); its runs are in the checkout's `.pipeline/runs/`. After you start one, the chat goes quiet for a long time. The panel answers what you'd otherwise have to dig for:

- **How many agents are at work,** by role, and for how long.
- **Whether anything is stuck:** a run nobody ticks, a worker gone quiet, a worker that is gone.
- **How far it is:** the tasks, in a bar.
- **What it made and left:** the worktrees, and the commits your branch doesn't have yet.

Press Tasks, Worktrees or Unmerged and its list unfolds below. The panel stays after a run ends for as long as the run left something behind.

In any chat, pipeline or not, it lists the chat's own subagents while they work.

<br clear="right">

![The panel while a run goes, when it is stuck, blocked, and done with leftovers](docs/pipeline-states.png)

## Open project

**New project…** becomes **Open project…** and opens the Mac's own folder window. Pick a folder and you're in its project: the one it already has, or a new one named after it. No form in between. **Choose a folder…** and **Change folder** on the start screen open the same window.

You get it on the Mac your Pi runs on. On your phone, another computer, Windows or Linux it stays Pi's own.

## Questions and ideas

Talk about it in the [thread on Discord](https://discord.com/channels/1456806362351669492/1585415875241054210). **Discuss** on the card for a new version opens it too.

## Good to know

- **Limits uses the Claude and Codex accounts you connected to Pi**, only to ask Anthropic and OpenAI how much you've used. Your sign-in goes only to its own company and is never stored. The numbers come from addresses neither company documents, so they may stop working one day.
- **Version asks GitHub once a day** for this repository's [changelog](version/CHANGELOG.md). It sends nothing about you or your Pi. Turn it off on the Plugins page and it asks no more.
- **Browser downloads nothing until you press Install.** Then it gets Playwright (3 MB, from the npm registry) and Chromium (about 200 MB, from Playwright's servers). Chromium goes to Playwright's own folder, `~/Library/Caches/ms-playwright` on a Mac. It's separate from your own browser.
- **Browser keeps sites' sign-ins** on the computer Pi runs on, in `forktheseguys.browser/` in Pi's data directory. All chats of a project share them, and agents can act on pages you are signed in to. Use test accounts.
- **Pipeline only reads.** It reads the run's files and asks git, on the machine the chat works on. It never stops, merges or cleans up anything.
- The Mac app draws the buttons at the top left and the window's corners. No plugin can change those.
- Had [pi-roam-facelift](https://github.com/Mayhopar/pi-roam-facelift) installed? Remove it first; it's included here.
- Had `npm:pi-roam-browser` installed? Remove it first; Browser is made from it. Its sign-ins don't come along.
- Tested on Pi Roam 1.10.0 on macOS.

## Credits

The dark look comes from [Paradev](https://github.com/paradevai/paradev), the design tool is [plain](https://github.com/forktheseguys/plain), Browser is a fork of [Pi Roam Browser](https://github.com/rolandkakonyi/pi-roam-browser) by [Roland Kákonyi](https://github.com/rolandkakonyi), most icons are from [Lucide](https://lucide.dev); Pipeline's icons were drawn for it. [MIT](LICENSE), with [third-party notices](THIRD-PARTY-NOTICES.md). Not affiliated with Earendil, Anthropic or OpenAI.

The pictures and the tour show a staged demo, not real work: `docs/shots/` works the bundle on Pi Roam's own test server, takes them there and draws the window around them.
