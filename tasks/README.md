# Tasks

A task board for [Pi Roam](https://github.com/earendil-works/pi): one board for this Pi, with five columns (Backlog, In progress, Blocked, Review, Done), for you and for your agents.

![The task board](../docs/tasks.png)

Open it from the sidebar: **Tasks**, among Global's things. While a session shows, the board opens beside its chat, in a pane on the right, and the chat stays where it is; press the row again to come back to it. It is also first in the **Apps** list of a chat's right panel (the button at the top right of the window), where its pin keeps a Tasks button in the top bar, and under **+** in the tab row of any view open beside the chat (Add a view → Tasks). With no session showing, the row opens the board in the main area. On a phone the board is a tab beside Chat. The row shows while the sidebar's things switch (the layers button at its foot) shows content or all things; the **+** entry is always there.

- **New task** takes a title, a plain-text description, a priority and the column it starts in. Cmd/Ctrl+Enter adds it.
- **Move** a card by dragging it onto a column, or with the column picker on the card (the way on a phone and with a keyboard).
- **Press a card's title** to change it or delete it. Cmd/Ctrl+Enter saves, and only what you changed: what someone else changed meanwhile stays. Deleting a card leaves its session alone.
- **Filter by title** with the field above the board.
- **Start session** (the play button on a card) makes a new session in Global, named by the task, with the task's title, description and id as its first message, and moves the card to In progress. The card then says how its session stands (Started, Working, Needs you, Idle, Failed); press that to open the session. Idle means the session's turn ended, not that the task is done.
- If the message could not be sent, the card says **Not sent** and the play button sends it again. A card whose session was archived says so and keeps it; one whose session was removed can start a new one.

Every change shows at once on every page that has the board open, whoever made it.

## Agents

Agents get five tools: `local__tasks__tools__list`, `__add`, `__move`, `__update` and `__remove`. They are told to list before adding, to touch only the tasks of their own work, and that a turn ending does not make a task done. Agents can't start a session from a task; a listed task names the session it started, and a started session is told its task's id. Each tool has its own switch per place under Settings → Agent tools → Tasks.

## How it works

The tasks are kept in Pi's own store on the server, at most 500 of them. A started session gets the model and the folder of Global's Session defaults; where the defaults name no model, the first one a provider offers, as Pi's own start screen picks. How a session stands is read from Pi's list of sessions, never from the session's agent, so looking at the board starts nothing. The row in the sidebar is a thing Pi makes once, at Global. Nobody can move or delete it, and New… offers no second one. It holds nothing: the tasks are in the store, so hiding the row, or turning the plugin off and on, loses none. Pi's owners see the board; other people of the Pi don't get the row, except an Admin of Pi who is no owner (or someone the row is shared with), who gets the row and "Not available" behind it. **Every agent of every session in this Pi can read and change the whole board**, whoever started the session, unless its place switches the tools off: the board is built for a Pi with one owner.

## License

[MIT](../LICENSE), with [third-party notices](../THIRD-PARTY-NOTICES.md). Icons from [Lucide](https://lucide.dev).
