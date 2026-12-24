# Agent Graph

## Intent

A live map of what every agent is doing, as bb's Agent Graph was: instead of opening sessions one by one to find out
what an agent or its subagents are up to, glance at one picture. Plugin `local.graph` in `graph/`, title "Agent Graph".

## What the person sees

Left to right, one card per node, a line from each parent to its children:

```text
Agents ─┬─ webshop ───┬─ Fix login ──── "the login button does…" ─┬─ read  src/login.ts
        │             │                                            ├─ bash  npm test          (pulsing)
        │             │                                            └─ reviewer ─┬─ read  …
        │             │                                                         └─ bash  …    (pulsing)
        │             └─ Deploy ─────── "ship it"  ▸ 12
        └─ Personal ──── Notes ──────── "summarize my week"  ▸ 3
```

- **Agents → Project → Session → Turn → Tool call**, and **Turn → Subagent → its tool calls**. A project is the
  workspace a session lives in; sessions right under Pi sit under "Personal".
- A turn is labeled with the prompt that started it. A subagent's report and a hook's continuation go on in the turn
  they arrive in. A turn whose prompt lies further back than what was read is "Earlier work".
- A card: an icon for its type (and, for a tool call, for what it does: shell, edit, read, web, other), its label, a
  quieter second line, a chevron with the count of children. Its left edge and icon take the color of its **status**
  alone: running, needs you, queued, done, error, interrupted, idle. Running cards pulse and the lines into them are
  dashed and move; an error has the negative color on its border too. Nothing moves under `prefers-reduced-motion`.
- Finished turns and subagents start collapsed (a session's newest turn stays open). More than 8 tool calls under one
  parent fold into "+N earlier steps".
- Click: a details panel (status, how long, started when, input and output as far as kept): beside the canvas, over
  its end in a narrow view, over its foot in a slim one (a pane). Double-click, or the panel's button: the session
  opens.
- The first picture waits until every session's facts are read (2.5 s at most), so it is whole and its one fit frames
  all of it; the fit follows a resize of the view until the person pans or zooms, and data never moves the view.
- Toolbar: Active only, Expand, Collapse. Corner: Running N (jumps to running work, again for the next), − % + Fit.
  Keys: `+` `-` `0` `J` `Esc`. Drag or scroll pans; ⌘/ctrl + scroll or a pinch zooms. A legend with the counts.

The title bar's button decides by where the page stands (`door.ts`): on a session in Coding it opens the pane (2) on
the right of the chat, and closes it while it shows; with no session on the page it opens the app (1) and goes back
from it. The button is outside every session's area, so the area tells it what it can do: the pane's `commands` part
(a side entry's, mounted with every session's frame, also with the pane closed) gives its opener
(`useSessionSide().open` of the pane's token), and a pane that shows gives its close (`useSessionTabs().close` of its
own tab). Inside the app, a session beside the graph changes nothing: a press goes back.

Two places:

1. **The app "Agent Graph"**, opened by a button in the window's title bar on every page of Pi (`bar.tsx`: a
   `TitleBarItem` in a `pageHold`, the graph icon, tooltip "Agent Graph"). While the graph draws the button is
   pressed (`useDrawingApp`), and a press goes back to the address the person pressed it at, in place of the graph's
   history entry (`redirect`), as the gear at Coding's rail foot leaves Settings; kept in the tab's session storage,
   checked as a local path on the way out (`back.ts`), home when there is none. The app is `listed: false`, as Pi's
   own Plugins page behind its chip: not in the app switcher, still drawn at its address, and "Agent Graph: Open or
   close" in the command menu. It shows every session touched in the last 12 hours, plus any at work, at most 20,
   each with its newest turn (its newest 6 calls, the earlier ones counted on a card "+N earlier calls"). "Open
   beside" (or a double-click) puts that session, whole, in a pane to the right of the graph (`SessionFrame`): it is
   the address's focus within this app, so Back and a reload keep it; "Close chat" goes back to the graph alone,
   "Open in Coding" moves there. On a phone a session opens in Coding. The bar places the button: at the shared
   row's end in Coding on a desktop, at the bar's start elsewhere and on a phone, folded into ⋯ where the row is too
   tight, and clear of a host's window buttons (the bar's own padding by `--titlebar-area-x`).
2. **A side pane** in a session's "+" menu in Coding, "Agent Graph": that session alone, its last 8 turns. The session
   itself is the root (no Agents and Project columns in a narrow pane). A double-click on a subagent opens its tab.
   A switch at its top (bb's): "This session", or "All sessions", which draws what the app draws; kept in the
   browser's storage. In All sessions a double-click on another session's card moves to that session in Coding at
   the pane's piece (`~side/local.graph.pane`), so the graph goes along. The bars wrap inside a narrow pane, and a
   fit leaves room for them as tall as they are. On a phone a session shows one view at a time: the pane takes the
   chat's place and the button brings the chat back.

## Goals

- bb's graph, controls and layout, on Pi's sessions.
- Live while agents work, with no timer and without starting the worker of a session that rests.
- Status colors only, from Pi's tokens; light and dark.

## Non-goals

bb's CLI and any agent tool; settings (the numbers above are constants); workflows and child threads (Pi has
neither); a color-mode switch; a transcript of its own (the session's is one double-click away).

## How it maps onto Pi

What Pi keeps where decides the design:

| Fact | Where it is | Cost of reading |
| --- | --- | --- |
| Sessions, their place, name, last touch, attention, run summary | the World (server) | free, live: a Selection |
| A session's conversations and subagents: name, run (busy with its step and tool names, failed, stopped, idle), last activity | the agent thing `pi.sessions.agent` (server) | free, live |
| Entries: prompts, tool calls, results | Durable, in the session's **worker** | `AgentConversation` starts the worker and streams every token |

So turns and tool calls can't be read from the page without waking each session. The plugin therefore has a **worker
facet** that, in every session's worker while it is open anyway, folds committed entries into a small digest and
reports it to a **server facet**, which stores it; the page reads only the server. This is how Pi's own search plugin
indexes transcripts (`plugins/search/worker.ts`), and how this bundle's Limits reports.

```text
session worker (open while the agent works)            server                              page
  Durable.observeCommits ─ fold ─▶ GraphFeed.report ─▶ table local.graph.turns ─▶ SessionGraph{session} ─▶ graph
                                                       World ──────────────────▶ RecentSessions (Selection)
                                                       agent thing ────────────▶ useSessionAgent
```

### Contracts used (Pi Roam 1.10)

- `/v1`: `plugin`, `defineFacet`, `contribute`, schema makers, `Server`, `SessionId`, `PI_WORKSPACE`,
  `touchedWithin`, `attention`, `anyOf`, `withAbortSignal`.
- `/v1/server`: `serveSelections`, `SessionAccess`, `callerKey`; `/v1/server/sessions`: `SessionRemoved` (the digest of
  a removed session is deleted).
- `/v1/sessions`: `SessionWorkspace` (the Selection's kind), `AgentKind`, `SessionSummary`, `RunState`.
- `/v1/harness`: `ConversationKey`, `conversationKey`, `INPUT_ENTRY`, `inputAuthor`, `saidParts`.
- `/v1/worker`: `WorkerRuntime`, Durable's `EntryRecord`, `ConversationRecord`; `/v1/worker/harness`: `SessionHarness`
  (`durable.observeCommits`, `durable.commit(tx.scanConversations)`, `durable.conversation(id).entries`),
  `SessionSettings` (main, the subagents, archived).
- `/v1/web`: `appView`, `useSelection`, `useTargetNames`, `useHeld`, `useLinks`, `useWorkspace`, `useNarrowViewport`,
  `plugin` (the side entry's token); `/v1/web/sessions`: `useSessionAgent`; `/v1/web/transcript`: `SessionParts`,
  `sidePart`, `useOpenConversation`, `WorkingMark`; `/v1/web/coding`: `SessionFrame`; `/v1/coding`: `CodingApp`;
  `/v1/web/chrome`: `TitleBarTitle`. Elanor: `Button`, `IconButton`.

### Own names (`local.graph.*`)

- `recent-sessions`: a Selection of `SessionWorkspace`, `depth: "below"`, `where: anyOf(touchedWithin(12h),
  attention("working", "needs-you"))`, newest touch first. The page takes its first 20 rows under Pi.
- `feed`: a remote on the server for a session's worker alone (`report`).
- `session`: a remote on the server per session, `SessionGraph { session }`, for whoever has Read on that session's
  agent thing (`SessionAccess`, live) and the server; state `latest` (each conversation's newest turn, its newest 6
  tool calls: the app) and `turns` (everything kept: the pane).
- `turns`: a table, one row per kept turn: session, conversation, turn (its first entry's id), `began` (the
  conversation's first entry's time) and `owner` (the conversation that spawned it), `data` (the turn, JSON).
  `conversations`: a table, one row per reported conversation: the newest entry folded (`through`). What is stored and
  the store's own contract use schemas without bounds (`StoredTurn`); only the wire's are bounded, since Chord
  fingerprints bounds and a tuned one must not stop the store.
- `zoom-in`, `zoom-out`, `fit`, `jump`: commands (`command`, `useCommand`), their default keys `=`/`+`, `-`, `0`, `J`.
- `app`, `pane`: the app's id and the side entry's token.

### The digest

Per conversation the worker keeps the newest 8 turns of the main conversation and the newest 1 of each subagent not
archived; per turn the newest 40 tool calls (older ones counted), each with its tool, a one-line summary of its
arguments, when it started and ended, whether it failed, and at most 300 characters of input and of output. At a
worker's start it tells the server which conversations it follows (what is kept of any other is dropped) and gets
back what the server kept of them; of each it reads only the entries after the newest one folded, and of a subagent
whose turn is over nothing until its next commit. With nothing kept, or more missed than the budget, it reads back at
most 160 entries of the main conversation and 96 of a subagent (in pages of 32, stopping once the turns are whole).
After that it reads nothing: each commit hands it the entry. A report carries only the turns that changed.

### Status

- Session: its summary's run: busy → running, failed → error, stopped → interrupted; at rest "needs you" when it
  answered since its viewer's read mark (`markOf`'s unread: Pi 1.10 sets the attention `needs-you` on no session, so
  unread is the one "waiting for you" its server knows; the attention is honored where a later Pi sets it); else done
  once it answered, idle before. In the pane nothing is unread: its reader reads it.
- Turn: the newest turn of a conversation takes the conversation's run; older ones are done, or as they ended
  (failed, stopped). A turn stays running while a subagent hanging under it works, also once the main agent rests
  ("Waiting for 1 subagent").
- Tool call: with a result, done or error; without one, running while its turn runs, else interrupted. A turn at rest
  with such a call is interrupted too, and a Stop or a failure ends a turn also while the model asked for tools.
- Subagent: its run; idle with no activity yet → queued (it is starting).
- A conversation at work whose digest has no turn yet (the plugin was installed while it ran) shows a turn "Current
  run" with the tools the agent thing names: live, from the server alone.

A subagent hangs under the main conversation's shown turn that began last before the subagent did; one older than the
shown turns shows under the session only while it works.

## Checked

- `node --test graph/test/`: the fold of entries into turns, the nodes built from a session's facts, the layout and
  the view's arithmetic.
- `graph/e2e/feed.e2e.ts`, on Pi Roam's own test server (a real server, a real worker process, a scripted model): a
  worker's turns reach a reader through the server; a worker started anew reads its history back to the same turns;
  an archived subagent's turns are dropped; someone with no role in the session is refused.
- `graph/e2e/page.e2e.ts`, the same server with headless Chromium: the app and the pane drawn from real sessions (a
  running call, a long turn, a subagent), the details, the session beside, the controls, a turn arriving live, and no
  error in the page's console. Its screenshots are what the look was judged from, with and without the bundle's other
  plugins, light and dark.

## Left out, and why

- **Queued inputs** (a message waiting behind a run): Durable keeps them in the worker (`pi.inbox`), the server knows
  none. "Queued" is used for a starting subagent only.
- **Tokens while a model answers**: an entry is committed when a model response or a tool result is whole, so a tool
  call appears when the model finished asking for it and settles at its result. Between commits the turn's second line
  says what the agent thing reports (thinking, the tools running, compacting).
- **Sessions that have not run since the plugin was installed** have no digest: they show as a session card with their
  subagents and no turns until their worker next opens (open the session, or send it a message).
- **Nested calls of a code mode script** are counted on the script's card, not drawn as nodes.
- **Arrow-key navigation, virtualized rendering**: bb's open ideas, not in bb either.
