# Browser

The app you are building, beside the chat. Use it, point at what is wrong, and send that to Pi.

![A shop open beside the chat, a comment on its button](../docs/browser.png)

## Open it

It lives in a chat's right panel. Open it from the **Apps** list (the button at the top right of the window), where its pin keeps a Browser button in the top bar. Without Framelift it is under **+** above the chat.

The first time it asks for Chromium: press **Install** and wait for the download. You can keep chatting. [What it downloads](#what-it-downloads).

Then ask Pi:

> Run this project and open it in the browser.

Or type an address yourself and press Enter. `localhost:5173` is enough. `localhost` is the computer Pi runs on.

## Use it

It is a real page: click, type and scroll in it as in any browser. Above it are Back, Forward, Reload, the address and New tab. Tabs show once there are two. In a narrow panel Forward and New tab are under **More** (⋯).

**You or Pi.** You share the page, and the line below it says who has it. Once you press, type, scroll or paste in the page, open an address, or use a button that changes the page, you're in control and Pi waits. Looking, or reading the address, takes nothing from Pi.

Press **Hand back to Pi** when it may go on. Closing the panel or sending a comment doesn't hand back.

## Comment

1. Press **Comment**, the speech bubble above the page.
2. Click what you mean, or drag around it.
3. Write what should change. **Send to Pi**, or Cmd/Ctrl+Enter.

It goes to the chat as your message. **Add another** keeps a comment and waits for your next click. The number below the page then lists them all, to change or remove, with room for a message for all.

Unsent comments stay when you scroll, open another tab or stop commenting. They are gone when you reload Pi.

**Each comment takes a picture of the whole visible page with it,** not only of what you clicked, and the page's address, the element, its text and its styles. Look at what is in view before you send.

## Sizes

**Size** gives the page a phone's, a tablet's or a desktop's size, or your own from 100 to 4096 pixels a side. **Turn** swaps width and height. A page larger than the panel is drawn smaller. **Fits the panel** goes back: the page is then as wide as the panel, so drag the panel's edge to try widths.

It is a size, not a device: the page doesn't get a phone's touch or its browser.

## Developer tools and files

Both are under **More** and open below the page.

- **Developer tools:** what the page logged, what it loaded, its errors, and, under Element, what you click on. Refresh reads the lists again. Network shows addresses and results, not contents.
- **Files:** put a file of the project into a file field on the page, or save a download into the project. You name the field or the link as CSS does, `input[type=file]` or `a[download]`, and the file by its path in the project. Saving needs a folder that exists, and never replaces a file.

## Agents

The chat's agents get 22 tools, `forktheseguys__browser__tools__*`: open and read pages, click, type, scroll, take screenshots, run JavaScript in the page, read the developer tools, move files. The panel opens when they use one.

Each tool has its own switch per place under Settings → Agent tools → **Browser tools**.

Each chat has its own tabs, and so has each subagent; a picker above the panel changes between them.

## Before you sign in

**Use test accounts.** An agent can do on a page whatever you can do there, signed in as you, and run JavaScript in it. What a page says could try to talk an agent into something.

- **All chats of a project share its sign-ins.** Another project has its own. A chat outside a project has its own too.
- They are kept on the computer Pi runs on, in `forktheseguys.browser/` in Pi's data directory. Your own browser's sign-ins are not used.
- Handing back gives Pi the page as you leave it. Close what it shouldn't see first.

## What it protects

- **Only you, in a chat that is yours alone.** Pi's server checks that at every step. Once you share a chat, neither you nor its agents can use Browser there.
- **While you're in control,** the browser tools of every agent in the project are refused, and what they had under way gives them nothing. What the developer tools noted meanwhile is thrown away when you hand back.
- **Pages run in Chromium's sandbox.** Only `http` and `https` addresses open.
- **Files** go only between the page and the chat's folder. A link that leads out of it is refused.

And what not:

- Control is over the browser tools only. Scripts of the page keep running, and an agent's other tools, such as its shell, too.
- Browser reaches what Pi's computer reaches, your local servers and network included.
- What you sent stays in the chat. Share the chat later, and others see the pictures.

## What it downloads

Nothing before you press **Install**. Then:

| What | From | Size | Where to |
| --- | --- | --- | --- |
| [Playwright](https://playwright.dev) 1.66.1, which drives Chromium | The npm registry | 3 MB | `forktheseguys.browser/` in Pi's data directory |
| Chromium, with a small video tool Playwright adds | Playwright's servers | About 200 MB | Playwright's own folder: `~/Library/Caches/ms-playwright` on a Mac |

Playwright is checked against a fixed checksum before it is unpacked. If Chromium's right version is there already, it is used and not downloaded again. Your own browser is left alone. If a download fails, the panel says why, and **Try again** starts over.

Removing the plugin leaves both folders. Delete them yourself if you want the room; the first holds the sign-ins too.

## Limits

- **A page needs a server.** Files can't be opened directly: ask Pi to start one.
- Only in a chat that is yours alone, in a folder on the computer Pi runs on.
- After 30 minutes in which neither you nor an agent used it, the browser closes. It closes after a crash too. **Open it again** brings back the last address, not the other tabs. Sign-ins are kept.

## Coming from Pi Roam Browser

Remove `npm:pi-roam-browser` first: with both, you have two panels and your agents two sets of tools. Its sign-ins are not taken over, so sign in again.

## License

[MIT](../LICENSE), with [third-party notices](../THIRD-PARTY-NOTICES.md). A fork of [Pi Roam Browser](https://github.com/rolandkakonyi/pi-roam-browser) by Roland Kákonyi: its engine, its agents' tools and its protections began there. Not affiliated with Microsoft or Google.
