# Tasks: design

Part 2 of 3 of moving the bb setup to Pi Roam (Status, then Tasks, then Agent Graph). A plugin inside `i-need-to-pi`, with its own switch. The design was agreed with the owner; this document says how it maps onto Pi Roam 1.10.

## Intent

In bb the owner kept a task board (`bb-plugin-thread-kanban`): standalone tasks in five columns, which he and his agents both moved. Pi Roam has no such board. Tasks brings it back as an app of Pi, with the same behavior and I need to Pi's look.

## What the person sees

An app named Tasks, beside Pi's other apps (⌘K's Switch app; an owner's Home shows only Pi's own two tiles):

```
 Tasks                                    [ Filter by title…      ]   [ + New task ]
 ◌ Backlog 3        ◉ In progress 1    ⚠ Blocked 0     ◎ Review 1      ✓ Done 4
 ┌───────────────┐  ┌───────────────┐                  ┌─────────────┐ ┌───────────┐
 │ Search in app │  │ Tasks plugin  │   No tasks       │ Status fix  │ │ …         │
 │ Backlog ▾ ⚑ H │  │ In progress ▾ │                  │ Review ▾    │ │           │
 └───────────────┘  └───────────────┘                  └─────────────┘ └───────────┘
```

- **Five fixed columns:** Backlog, In progress, Blocked, Review, Done, each with its count. On a narrow screen the columns scroll sideways.
- **A card:** its title, the column selector (which moves it: the way for a keyboard and a phone), and its priority where it has one. A press on the title opens the task.
- **Drag** a card onto another column to move it.
- **New task:** a sheet with title, description (plain text), priority and the column it starts in. Cmd/Ctrl+Enter saves.
- **A task opened:** the same fields, Save (Cmd/Ctrl+Enter), and Delete, which asks first.
- **Filter by title:** a field above the board; the columns show only cards whose title contains it.
- **Live:** one board for this Pi. A change by a person or an agent shows at once on every page that has the board open.

## Goals

- bb's board behavior, for people and for agents.
- Stored in Pi on the server; nothing in the browser.
- Looks like it came with Pi: Elanor's controls, the design tokens Facelift sets, thin icons, no card inside a card.

## Non-goals

Assignees, attachments, due dates, several boards, custom columns, settings, an order of the owner's own within a column (cards stay in the order they were made, as in bb), bb's All / Active / Done switch.

## How it maps onto Pi Roam

Folder `tasks/`, plugin `local.tasks`, version 0.1.0, requires `pi.harness` (and `pi.sessions`, for the second slice).

| Part | Pi Roam's API |
| --- | --- |
| The board's data | A table `tasksPlugin.table("tasks", …)`, one row per task, keyed by the task's id (`uuidv7()`), behind a store `tasksPlugin.local("store", …)` (as `limits/server.ts`). The stored cell has a schema of its own (`own.server.ts`: plain strings, no bounds, no lists), read through `taskOf`, so the wire's schema can change without the stored data changing; taking a column or a priority away is still a stored-data change. At most 500 tasks. |
| What pages and agents hold | `Board = tasksPlugin.remote("board", { params: {}, hostAddress: () => Server(), admission: obj({}), state: { cards: arr(Card) }, methods: { list, add, move, update, remove } })` in `own.ts`. `cards` is a followed state: every holder sees a change when it commits. |
| Who may hold it | The Pi's owners (`admitOwner`, `/v1/server`) and any session's worker (`principal.kind === "worker"`), which is how agents reach it. So every agent of every session in the Pi reads and changes the whole board, whoever started the session: right for a Pi with one owner, and to be narrowed before a Pi is shared. |
| The app | `appView(self, { id: tasksPlugin.app("app"), title, icon, component })` (`/v1/web`): listed with Pi's apps, drawn at `/?app=local.tasks.app`. It shows the board wherever it is asked to draw: the board is the Pi's, not a place's. |
| Reading and calling on the page | `useHeld(Board, {}, ["cards"])`, calls through `useAction(held)`; a move shows at once by React's `useOptimistic`, as Pi's docs say to. |
| Sheets | `SheetFrame` with `useSheet()` (`/v1/web`): a modal on a desktop, a full sheet on a phone, closed by Back. |
| Agent tools | An agent tools kind, `tasksPlugin.thing("tools", toolSwitches(["list", "add", "move", "update", "remove"], "Tasks"))` (`/v1/harness`), seeded in Pi, served by `serveToolSwitches` (`/v1/server/harness`), its tools given by `switchedTools` and `switchesTools` (`/v1/worker/harness`), its Settings by `switchesPage` (`/v1/web/harness`): exactly as Pi's docs plugin gives `pi__docs__tools__*`. Agents get `local__tasks__tools__list`, `__add`, `__move`, `__update`, `__remove`, each calling `Board` for one call (`chord`). A place can switch each off under Settings → Agent tools. |

Pure logic (the columns and priorities, checking an input, filtering, grouping by column, what a change to a card is) lives in `cards.ts`, tested with `node --test tasks/test/`.

### Differences from bb, on purpose

- `update` takes only the fields to change (Pi's rule: a method changes what it names), so an agent can set a priority without resending the text. bb's CLI had no update; its RPC did.
- `add` by an agent takes description, priority and column too (bb's CLI took a title only).
- No 15 s poll and no Refresh button: the state is followed.

## Second slice: a card starts a session

Only after the first slice is complete and checked, in commits of its own. A card gets "Start session": a new Coding session whose first message is the card's title and description, the card linked to it and moved to In progress; the card then shows the session's state and a press opens it.

Verified against Pi Roam 1.10 and built, each part the way a built-in plugin does it:

| Part | Pi Roam's API |
| --- | --- |
| Making the session | `Board.start({ task })`, for a person only. `makeWorkspace(things, SessionWorkspace, { workspace: pi, name, input, by: person })` (`/v1/server`, `/v1/sessions`), as the onboarding plugin makes its session. It is made in Global. |
| Its model and folder | Left to the session defaults (`nearestDefaults`, `/v1/server/sessions`); where they name no model, the first one a provider offers (`SessionModels.list`, `/v1/providers`, read as the server), as Coding's start screen picks. With no model at all the start is refused, and nothing is made. |
| The first message | `SessionControl.send({ text, author: person, requestId })` (`/v1/sessions`) through the server's host, as a widget's send is delivered. The text is the title, a blank line, the description. |
| The link | A second table, `tasksPlugin.table("sessions", …)`, a row per task that started one; written with the move to In progress in one transaction. The task's stored row is unchanged, so the first slice's data needs no migration; the board's and the store's contracts are version 2, as a member change asks, so the slices can also be applied one after the other. A task starts one session, once. |
| The state on the card | `useWorkspace(session, ["activity"])` (`/v1/web`): the session's row facts in Pi, followed, kept by the server (`attention`: none, working, needs-you, failed; with none, its summary's `answeredAt` says done or only started). No worker is asked or woken. |
| Opening it | A link, `useLinks().href({ kind: "workspace", workspace }, { kind: "default" })`: where the session itself opens, which is Coding. |

After review:

- A start is taken up where it stopped. The link remembers whether the session got its message (`sent`); a card whose session did not says "Not sent", and Start sends it again with the same request id, so it is taken once. A session made for a task that could not be linked is archived.
- `Things.archivedOf` (as the onboarding plugin asks) tells an archived session (kept: it can be restored) from a removed one (Start makes a new one). A read of the session that failed says "Session unavailable" and nothing more.
- A session whose turn ended reads "Idle", not "Done": the column says whether the task is done.
- The form saves, in one call, what the person changed since it opened.

Left out: starting in a project of the person's choice (it is Global, always), unlinking a card from its session, and a tool for agents to start one.

## What is left out, and why

- **People who are not owners** don't see the board: a plain remote has no roles, and `admitOwner` is the one admission Pi gives for it. Sharing per person would mean a thing kind with ticks, which is more than one Pi-wide board needs.
- **The owner's own Pi** is not touched by any check: the plugin is tried on Pi Roam's test server and a headless Chromium (`tasks/test/e2e.test.ts`, `tasks/test/page.test.ts`), which skip where Pi Roam is not installed.

## 0.2.0: from an app to a row under Global

The owner saw the app in Switch app and asked for it "just in the left sidebar under Global". So:

- **No app.** `appView` is gone: no entry in Switch app, no `?app=local.tasks.app`.
- **A door.** A thing kind, `tasksPlugin.thing("tasks", { state: {}, methods: {}, ticks: { read }, seed: { name: "Tasks", input: {} } })`, served by `thingServer` with nothing in it, and `thingPage` with one view in the main area (`area: "main"`), the board. Pi seeds one at its root, so Coding's rail lists it among Global's things by itself (it is content: a kind with a view of its own), with the kind's icon, and a press opens it in Coding's main area. No rail section of the plugin's own was needed.
- **Still one board.** The thing holds nothing; `Board` and the store are as they were, and no stored schema or contract changed (the new kind is at version 1; the plugin is 0.2.0).
- **Move, remove, archive.** A seeded thing is fixed: Pi refuses to remove or move it, and things are not archived. A place can hide it; hiding, or turning the plugin off, removes the row and no task.
- **A second one.** A seeded kind has no make: New… does not offer it.
- **Who sees the row.** The kind's one tick has no rung named, which makes it Admin's: an Editor or a guest of Pi gets no row. An Admin of Pi who is no owner, or someone the thing is shared with, gets the row and "Not available" behind it, as the board still admits owners alone.
- **The phone.** The row is in the rail's drawer (☰); the title bar names the board, so the board draws no title of its own.
- **The look.** Coding insets a thing's view, so the board has no padding of its own, and a column's least width went from 13rem to 10.5rem so five fit beside the rail at 1280.
- **Sessions.** A card's session link is a plain link in Coding now (`useLinks().href(target)`), which stays in Coding.

## 0.3.0: beside the chat

The owner: "apps must open in the right side". He means what the Claude desktop app does: the chat stays on the left and a panel on its right shows what is opened. In Pi that is a session's side area in Coding.

- **A side entry.** `sidePart({ token: plugin("local.tasks").sidePart<undefined>("pane"), title, icon, component, commands })` contributed to `SessionParts` (`/v1/web/transcript`): the board is a view of every session's area, in its "+" menu ("Tasks"), one tab, at the address `…/<session>/-/~side/local.tasks.pane`. It is the same board component in a wrapper that insets it (a pane insets nothing).
- **The rail's row.** Pi's rail links a thing of Global to its own screen, which takes the session's place, and gives a plugin no say in what a row's press does (`CodingRailRows` has a look, a menu and `prehold`, no press; `RailRowView` can be replaced only whole). So the side entry's `commands` part, which Coding mounts (drawing nothing) exactly while a session with a side area shows and hands the area's opener, listens for a plain press on the row of the board's own thing and opens the pane instead (`door.tsx`; `door.ts` says which press, tested). A press with a modifier key or the middle button goes through as a link. With no session showing nothing listens, so the row opens the thing's main view, as in 0.2.0. This is the one part that leans on Pi's markup (`a[data-coding-thing]` and the thing's address ending `/t/<thing>`): if an update changes either, the row opens the board in the main area again and the "+" entry still works.
- **Narrow.** The board sizes by its own width (a CSS container), not the window's: under 34rem a column takes 72% of it and the rest scroll sideways; the filter and New task share one row down to about 20rem.
- **A card's session** is a plain link, as before: it opens that session in Coding (the pane belongs to the session it was opened in and stays there).
- **Phone.** A session's side area is a strip of tabs there: the row (in the drawer) and "+" open the board as a tab beside Chat; the drawer closes.
- **Nothing stored changed**: no table, no contract. The plugin is 0.3.0.
