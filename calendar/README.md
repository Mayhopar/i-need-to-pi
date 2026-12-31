# Calendar

What is planned on this Pi, beside the chat: the tasks of the [task board](../tasks/README.md) and your automations, in one calendar for [Pi Roam](https://github.com/earendil-works/pi). It is a port of the bundle owner's own Calendar app.

![The calendar beside a chat: five days with tasks and automations, and the list of what is planned](../docs/calendar.png)

It lives beside a chat, in its right panel. Open it from the **Apps** list (the button at the top right of the window), where its pin keeps a Calendar button in the top bar. Without Framelift it is under **+** above the chat (Add a view → Calendar). On a phone it is a tab beside Chat.

**Nothing starts by itself.** A plan only says when you mean to do a task: when its time comes, no session starts and no card moves. Automations run at their times, as they do without the calendar.

## What it shows

- **The calendar.** A day, 3 days, a week, 2 to 9 days or a month. Tasks are solid blocks as long as their plan. An automation's next run is a tinted block with an edge at its left; its later runs are paler. One that runs more than 4 times a day has its next run and one entry a day at the top.
- **The menu.** Everything planned under its day, then **To plan** (tasks without a date), then **Paused and done** (automations that wait for nothing). It lies under the calendar in a narrow pane and at its left in a wide one. Drag it by its bar, or the calendar by its title, to put it on the other side: left or right, in a narrow pane and on a phone top or bottom. Drag the line between them to give it more or less room; the button beside the title, or the line dragged to the edge, folds it away. Where and how large it is, is kept in this browser.
- **Point at an item** on either side and it lights up on the other.
- **A finished task** stays on the calendar, struck through, and leaves the menu.

Times are in your own time zone. How you look at it (view, number of days, weekends, week numbers) is kept in this browser.

## What you can do

- **Plan a task:** drag it from To plan onto a time. A card dragged from the Tasks board in another pane works too. It gets 30 minutes on a step of 15; a dashed frame shows where it will land. On a month it lands at 09:00 of that day, and a task that has a time keeps it.
- **Move it** by dragging its block, and **make it longer or shorter** by its upper or lower edge, 15 minutes at least. Escape ends a drag and changes nothing.
- **Take it off the calendar:** drag its block onto the menu, press the button on its row, or select it and press Delete. The task stays on the board.
- **Tick it** with the checkbox on its block: it goes to Done. Untick it and it goes back to the column it came from. A task ticked before this page was opened goes back to Backlog.
- **Open it** with a double press on its block, or a press on its row: its form from the board, in the same tab.
- **Move an automation's next run** by dragging it. Its later runs follow and can't be dragged themselves. A time that is past, less than a minute ahead or more than a year ahead is refused.
- **Open an automation** for its task, how often it repeats, Paused, Run now and Delete. **New automation** makes one in the chat you are in.

With the focus in the calendar, **1** or **D** shows a day, **0** or **W** a week, **M** a month and **2** to **9** that many days.

## Without a mouse

A task's form plans it as well: under **Planned**, a date and time and a length; **Clear** takes the plan off. It works with a keyboard and for a new task too.

**On a phone** the calendar is above and the menu below, both in view. A tap opens an item, and its form plans it. To drag, hold the item for half a second first; a finger that moves sooner scrolls.

## Automations

They are kept and run by Mario Zechner's [Automation plugin](https://github.com/badlogic/pi-roam-automation), a plugin of its own that needs Pi Roam 1.11 or later. To have them here, add it in Pi under **Plugins → Add plugin**. These parts need it:

- automations in the menu and on the calendar, and moving their next run
- **New automation**, and an automation's settings

Everything else works without it, and a line in the menu says what is missing. Only this Pi's owners see automations.

While Calendar is on, the Automations section in the left sidebar is hidden. Turn Calendar off to get it back.

**Had the Automations app (`local.automations`)?** Calendar takes its place and does all it did. Turn that one off on the **Plugins** page. Your automations stay.

## Agents

An agent sees in the board's list when a task is planned. Only a person plans, changes or clears a plan.

## How it works

It comes with the bundle, and there is nothing more to install or run for it. The calendar keeps no items of its own: a task's plan is kept with the board, an automation's next run by the Automation plugin. A change shows at once; if Pi refuses it, it goes back and a line says why.

`vendor/automation/` is what the calendar needs to talk to the Automation plugin: the plugin's own contract, copied unchanged, with its license and the commit it is from (`FROM`). The plugin itself is not in there.

## For developers

Only the tests want the Automation plugin's package. This gets it without a change to `package.json`; without it, the tests that need it are skipped and say so:

```sh
npm install --no-save --no-package-lock --ignore-scripts github:badlogic/pi-roam-automation#c67028500948c8c5cafb14057df8142e53a0e43c
```

[The design](../docs/superpowers/specs/2026-12-30-calendar-design.md) lists every difference from the Calendar app this is a port of.

## License

[MIT](../LICENSE), with [third-party notices](../THIRD-PARTY-NOTICES.md). The files in `vendor/automation/` are Mario Zechner's, [MIT](vendor/automation/LICENSE) too. Icons from [Lucide](https://lucide.dev).
