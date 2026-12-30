# Tasks

A task board for [Pi Roam](https://github.com/earendil-works/pi): one board for this Pi, with five columns (Backlog, In progress, Blocked, Review, Done), for you and for your agents.

![The task board beside a chat](../docs/tasks.png)

The board lives beside a chat, in its right panel, and the chat stays where it is. Open it from the **Apps** list (the button at the top right of the window), where its pin keeps a Tasks button in the top bar. Without Framelift it is under **+** above the chat (Add a view → Tasks). On a phone the board is a tab beside Chat. It has no row in the sidebar and no screen of its own.

- **New task** takes a title, a plain-text description, a priority, the column it starts in and, if you like, when it is planned. Cmd/Ctrl+Enter adds it.
- **Move** a card by dragging it onto a column, or with the column picker on the card (the way on a phone and with a keyboard).
- **Press a card's title** to change it or delete it. Cmd/Ctrl+Enter saves, and only what you changed: what someone else changed meanwhile stays. Deleting a card leaves its session alone.
- **Plan** a task in its form: under Planned, a date and time (in your own time zone) and a length, from 15 minutes to 8 hours. Clear takes the plan off. It works with a keyboard and on a phone. Nothing starts by itself: a plan only says when you mean to do the task. It moves no card and starts no session.
- **Filter by title** with the field above the board.
- **Start session** (the play button on a card) makes a new session in Global, named by the task, with the task's title, description and id as its first message, and moves the card to In progress. The card then says how its session stands (Started, Working, Needs you, Idle, Failed); press that to open the session. Idle means the session's turn ended, not that the task is done.
- If the message could not be sent, the card says **Not sent** and the play button sends it again. A card whose session was archived says so and keeps it; one whose session was removed can start a new one.

Every change shows at once on every page that has the board open, whoever made it.

## Agents

Agents get five tools: `local__tasks__tools__list`, `__add`, `__move`, `__update` and `__remove`. They are told to list before adding, to touch only the tasks of their own work, and that a turn ending does not make a task done. Agents can't start a session from a task; a listed task names the session it started and says when it is planned (only a person plans a task: an agent can't set, change or clear a plan), and a started session is told its task's id. Each tool has its own switch per place under Settings → Agent tools → Tasks.

## How it works

The tasks are kept in Pi's own store on the server, at most 500 of them. A started session gets the model and the folder of Global's Session defaults; where the defaults name no model, the first one a provider offers, as Pi's own start screen picks. How a session stands is read from Pi's list of sessions, never from the session's agent, so looking at the board starts nothing. Turning the plugin off and on loses no task. Pi's owners see the board; anyone else gets "Not available" in its pane. **Every agent of every session in this Pi can read and change the whole board**, whoever started the session, unless its place switches the tools off: the board is built for a Pi with one owner.

## Coming from 0.3

The **Tasks** row in the sidebar is gone, and your tasks are all still on the board. Pi keeps the row's thing in its store: if you show all things (the layers button at the sidebar's foot), Pi lists it as an unavailable "Tasks". It holds nothing.

## License

[MIT](../LICENSE), with [third-party notices](../THIRD-PARTY-NOTICES.md). Icons from [Lucide](https://lucide.dev).
