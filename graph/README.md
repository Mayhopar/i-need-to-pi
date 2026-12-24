# Agent Graph

A live map of what every agent in [Pi Roam](https://github.com/earendil-works/pi) is doing. Projects, sessions, turns, tool calls and subagents as one graph that changes while the agents work. Glance at it instead of opening sessions one by one; click a card to see what it did.

The graph reads left to right:

```text
Agents → Project → Session → Turn → Tool call
                                  → Subagent → its tool calls
```

- A **project** is the place a session lives in. Sessions right under Pi sit under **Personal**.
- A **turn** is named by the prompt that started it. A subagent's report goes on in the turn it arrives in.
- A card's **color is its status**, nothing else: running, needs input, queued, done, error, interrupted or idle. Its icon says what it is, and for a tool call what it does (shell, file edit, read or search, web, script). Running work pulses, with moving lines into it.

## Where it is

- **The app.** Pick **Agent Graph** in the app switcher. It shows every session touched in the last 12 hours, plus anything at work or waiting for you, at most 20, each with its newest turn. Double-click a card, or choose **Open beside** in its details, and that session opens whole next to the graph, so you can answer an agent while you watch the others. **Open in Coding** goes there instead.
- **Beside a session.** In Coding, press **+** in a session's area and pick **Agent Graph**: that session alone, with its last 8 turns. Double-click a subagent to open its tab.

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

Pi keeps a session's transcript in that session's own worker, which runs only while the session is in use. So that the graph never has to start a worker to draw a session, the plugin adds a small part to each worker: while a session works, it notes each turn (its prompt, its tool calls, how each ended) and hands that to Pi's server, which keeps it. The graph reads only the server, live, with no timer.

What is kept per session: the last 8 turns of the main agent and the newest turn of each subagent; per turn the newest 40 tool calls, each with at most 300 characters of what went in and what came out. It stays in this Pi, only people who may read a session see its turns, and it goes when the session is deleted.

## Good to know

- **A session shows its turns once it has run with the plugin on.** One that hasn't run since then shows as a card with its subagents and no turns; open it or send it a message.
- **A tool call appears when the model has finished asking for it**, not while it is still writing. Until then the turn's second line says what the agent is doing (thinking, running tools, compacting).
- **A message waiting behind a run isn't shown.** Pi's server doesn't know of it. "Queued" is used for a subagent that is about to start.
- **A script's inner calls** (code mode) are counted on the script's card, not drawn.
- The app shows a turn's newest 6 tool calls; the pane beside a session shows them all.

## License

[MIT](../LICENSE), with [third-party notices](../THIRD-PARTY-NOTICES.md). The graph's layout and controls come from [Agent Graph for bb](https://github.com/nathancolgate/bb-plugin-agent-graph) by Nathan Colgate, itself inspired by GitKraken's Kepler. Icons from [Lucide](https://lucide.dev).
