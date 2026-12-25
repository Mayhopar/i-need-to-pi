# Agent Graph

A live map of what every agent in [Pi Roam](https://github.com/earendil-works/pi) is doing. Projects, sessions, turns, tool calls and subagents as one graph that changes while the agents work. Glance at it instead of opening sessions one by one; click a card to see what it did.

![Agent Graph: every session, its turns, their tool calls and a subagent](../docs/graph.png)

The graph reads left to right:

```text
Agents → Project → Session → Turn → Tool call
                                  → Subagent → its tool calls
```

- A **project** is the place a session lives in. Sessions right under Pi sit under **Personal**.
- A **turn** is named by the prompt that started it. A subagent's report goes on in the turn it arrives in.
- A card's **color is its status**, nothing else: running, needs you, queued, done, error, interrupted or idle. "Needs you" is a session that answered since you last read it. Its icon says what it is, and for a tool call what it does (shell, file edit, read or search, web, script). Running work pulses, with moving lines into it.

## Where it is

**Beside a chat.** Agent Graph is one of the apps of a chat's right panel: press the panel button at the top right of the window and choose **Agent Graph** in the Apps list. It opens on the right of the chat, which stays where it is and stays usable. At the pane's top, choose **This session** (that session alone, with its last 8 turns) or **All sessions** (every session touched in the last 12 hours, plus anything at work, at most 20, each with its newest turn). The choice is kept in this browser. Double-click a subagent to open its tab; in All sessions, double-click another session's card to go to that session, with the graph beside it.

**A button in the top bar, if you pin it.** Press the pin on Agent Graph's row in the Apps list. The button reads pressed while the graph shows.

- **On a session in Coding** it opens the graph beside the chat, and closes it while it shows.
- **Anywhere else** (Home, Settings, Coding's start) there is no chat to stay beside, so it opens the graph whole. Press it again to go back to where you were. There, double-click a card, or choose **Open beside**, and that session opens next to the graph; **Open in Coding** goes to it.

The list, the pin and the button are Framelift's: without that plugin the graph is under **+** and in the command menu only. The whole graph is not in the app switcher's list; the command menu has "Agent Graph: Open or close", and its address (`/?app=local.graph.app`) still works.

On a phone a session shows one view at a time: the graph shows in the chat's place, and the panel button brings the chat back.

## Controls

| To | Do |
| --- | --- |
| See a card's details | Click it |
| Open its session | Double-click it |
| Collapse or expand | The chevron on a card, or **Expand** and **Collapse** |
| Show folded tool calls | Click "+N earlier steps" |
| Pan | Drag, or scroll |
| Zoom | ⌘/ctrl + scroll, pinch, or `+` and `-` |
| Fit to view | `0`, or **Fit** |
| Jump to running work | `J`, or **Running** (again for the next) |
| Hide finished work | **Active only** |
| Close the details | `Esc` |

Finished turns and subagents start collapsed, so the graph opens on what is happening now.

## How it works

Pi keeps a session's transcript in that session's own worker, which runs only while the session is in use. So that the graph never has to start a worker to draw a session, **the plugin runs a small part in every session's worker**, whether or not the graph is open: while a session works, it notes each turn and hands it to Pi's server, which keeps it. The graph reads only the server, live, with no timer.

**What is stored on the server**, per session: the last 8 turns of the main agent and the newest turn of each subagent not archived; per turn the newest 40 tool calls. Of each prompt, reply, error, tool call's arguments and tool call's output the first 300 characters are kept, as plain text. That text can hold secrets: a command you ran with a token in it, the start of a file an agent read. It stays in this Pi's own store, only people who may read a session's transcript can read its turns, and it is deleted when the session is permanently removed (archiving keeps it). Turn the plugin off and nothing more is stored; what was stored stays until then.

The keys (`+`, `-`, `0`, `J`) are Pi commands: change them in Pi's keys editor.

The way back is remembered when you open the whole graph with the pinned button or the command (in this tab, so a reload keeps it). If you came to the graph another way, they take you home.

## Good to know

- **A session shows its turns once it has run with the plugin on.** One that hasn't run since then shows as a card with its subagents and no turns; open it or send it a message.
- **A tool call appears when the model has finished asking for it**, not while it is still writing. Until then the turn's second line says what the agent is doing (thinking, running tools, compacting).
- **A message waiting behind a run isn't shown.** Pi's server doesn't know of it. "Queued" is used for a subagent that is about to start.
- **Pi 1.10 doesn't tell its server when an agent waits for an approval**, so "needs you" can't mean that yet. It means unread. In the pane beside a session nothing is unread: you are reading it.
- **A script's inner calls** (code mode) are counted on the script's card, not drawn.
- The app shows a turn's newest 6 tool calls; the pane beside a session shows them all.

## License

[MIT](../LICENSE), with [third-party notices](../THIRD-PARTY-NOTICES.md). The graph's layout and controls come from [Agent Graph for bb](https://github.com/nathancolgate/bb-plugin-agent-graph) by Nathan Colgate, itself inspired by GitKraken's Kepler. Icons from [Lucide](https://lucide.dev).
