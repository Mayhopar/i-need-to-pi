# Calendar: design

An eleventh plugin in this bundle, `local.calendar` in `calendar/`, title "Calendar", version 0.1.0, with its own
switch: the board's tasks and the Automation plugin's automations in one calendar beside the chat. Tasks 0.5.0 learns
to keep a plan for it.

"His app" is the owner's own Calendar app. It is the model: its parts are ported, not redrawn.

## Intent

The owner's words: "This automations must be calendar", "tasks must be able to be dragged to this calendar", "a menu
with all the stuff that is planned ... tasks, automations", "when you hover this menu ... highlighted also in calendar
and vice versa", "it must be based on Projects → Calendar", "this fact that user has to run something sucks".

## Goals

- The Automations app (`local.automations`) becomes a calendar, and nothing it did is lost.
- Tasks are planned by drag, from the calendar's menu and from the Tasks board, and by their form without a mouse.
- What is planned is one menu and one calendar, and an item pointed at on one side is lit on both.
- It looks and handles like his app.
- Whoever installs the bundle runs nothing for it.

## Must never happen

- Something starts because its time came. A plan moves no card and starts no session.
- An agent plans, changes or clears a plan.
- An update loses or changes a task made before it.
- A repeating automation runs because it was dropped on a past time.
- The page breaks because Tasks or the Automation plugin is missing.

## What the person sees

```text
narrow (under 720 px)
┌────────────────────────────────────┐
│ December 2026   3 Days▾ Today ‹ ›  │
│         TUE     WED     THU        │
│  09:00  ▇▇▇▇▇                      │
│  10:00          ▎▒▒▒▒              │
├────────────────────────────────────┤
│ ▾ Today 2                          │
│    09:00 Plan the week             │
│ + New automation                   │
└────────────────────────────────────┘

wide
┌────────────────┬────────────────────────────────────────┐
│ ▾ Today 2      │ December 2026    Week▾ Today « ‹ › »   │
│    09:00 Plan… │         MON   TUE   WED   THU  …       │
│ ▾ To plan 3    │  09:00  ▇▇▇▇                           │
│    …           │  10:00        ▎▒▒▒                     │
│ ▾ Paused 1     │  ─now──────────────────────────────    │
│    …           │                                        │
│ + New autom…   │                                        │
└────────────────┴────────────────────────────────────────┘

▇ a task   ▎▒ an automation
```

- **Layout** goes by the pane's width, never the window's. Narrow, the menu takes at most 40% of the height and each
  half scrolls by itself. Wide, the menu is 260 px at the left. The line between them is dragged (at least 180 px or 96 px
  for the menu, 320 px or 200 px for the calendar) or moved with the arrow keys; at the edge, or by the button beside the
  title, the menu folds. The menu's bar and the calendar's title are handles: once the middle of the panel dragged passes
  the pane's, the two change places (left and right, or top and bottom), and the menu's grip does it with a press. The
  side in either arrangement, a width, a share of the height and the fold are kept in this browser (`split.ts`,
  `split.tsx`).
- **Menu:** planned items under their days (all before today under Earlier), To plan, then Paused and done
  (automations). A done task is nowhere in it. A press on a row opens the item, on a day's heading shows that day.
- **Calendar:** Day, 3 Days (yesterday, the shown day, tomorrow), Week, 2 to 9 days, Month. View, number of days,
  weekends and week numbers are kept in this browser; until a view is chosen the pane's width decides: under 420 px a
  day, under 900 px 3 days, else a week.
- **A task** is a solid block as long as its plan, with a checkbox; a done one stays, struck through at 70%. **An
  automation** that waits is a tinted block 30 minutes tall; its later runs are at 60%. More than 4 runs a day become
  its next run and one entry a day in the strip at the top.
- **Pressing:** once selects a block, a press elsewhere or Escape clears that; a double press, Enter or a tap on touch
  opens it; Delete or Backspace takes a selected task off the calendar.
- **Open item:** in the same tab, a task's own form from the board or an automation's own settings, with the way back.
  The tab is then "Calendar · name".

## Dragging

One rule (`drop.ts`) answers both the preview and the drop. The block's top snaps to 15 minutes, not the pointer.

| Dragged | Onto the hour grid | Onto a day of a month | Onto the menu |
| --- | --- | --- | --- |
| a task without a plan | planned there, 30 minutes | planned at 09:00 | nothing |
| a planned task | moved, its length kept | moved, its time kept | from the calendar anywhere, from the menu onto To plan: taken off |
| an automation's next run | moved | moved, its time kept | nothing |

A task's edges resize it, 15 minutes at least. A later run is not draggable. The calendar itself refuses a next run
less than a minute ahead, since the Automation plugin runs a repeating one at once when given a past time; more than a
year ahead is refused by that plugin, in its own words.

## Where things are kept

- **A plan is the board's.** `Plan { start, minutes }`: epoch ms and 15 to 1440 minutes. It lies in a third table of
  the board's store, beside the tasks, which stay as they are: a store written before opens unchanged, and the old code
  ignores the table. A plan goes with its task. The server refuses one from anybody who is not a person.
- **The calendar keeps no items.** `tasks/contract.ts` is what the board offers it. Each write shows at once, goes back
  when refused, and the refusal is shown in words.
- **A ticked task** goes to Done; unticked, to the column this page saw it ticked from, else to Backlog.

## The Automation plugin without an install step

A dependency would have to be fetched, and the bundle must also work from a ZIP without Node.js. So
`calendar/vendor/automation/` holds the plugin's contract, byte for byte, with its license and commit (`FROM`); a test
holds the files to their SHA-256. `package.json` names no dependency. Without that plugin its data reads as
unavailable: the tasks show, and a line says what is missing. The same goes for the Tasks plugin the other way round.

Its section in the left sidebar is hidden while Calendar is on. The calendar takes the place of `local.automations`;
the person turns that off.

## Approaches

1. **Port his app onto Pi's data** (picked): the plain rules and measures are his, the items Pi's.
2. A calendar library: a dependency, and not his calendar.
3. An app of its own beside the Automations app: two places for one thing.

## What his app's files became

| His | Here |
| --- | --- |
| `CalendarHeader.tsx`, `WeekdayHeaders.tsx` | `header.tsx`, `weekdays.tsx` |
| `useCalendarNavigation.ts`, `useCalendarView.ts`, `useCalendarSettings.ts`, `calendarNavigation.ts` | `navigation.ts`, `views.ts` |
| `TaskCalendar.tsx`, `DesktopLayout.tsx` | `calendar.tsx`, `pane.tsx` |
| `TimeGrid.tsx`, `TimeAxis.tsx`, `DayColumn.tsx`, `lib/eventLayout.ts` | `grid.tsx`, `axis.tsx`, `column.tsx`, `lanes.ts` |
| `EventBlock.tsx`, `GoogleEventBlock.tsx`, `EventCheckbox.tsx` | `block.tsx`, `checkbox.tsx` |
| `AllDayRow.tsx`, `CurrentTimeIndicator.tsx`, `useNow.ts` | `allday.tsx`, `nowline.tsx`, `now.ts` |
| `MonthGrid.tsx` | `month.tsx` |
| `useDragController.ts`, `lib/dragResolve.ts`, `lib/dragGesture.ts`, `DragGhost.tsx`, `useCalendarResize.ts` | `drag.tsx`, `drop.ts`, `gesture.ts`, `ghost.tsx`, `resize.ts` |
| `TaskLine.tsx`, `GroupSection.tsx` | `menu.tsx` |
| `lib/contrast.ts`, `lib/date.ts` | `contrast.ts`, `dates.ts` |

## Every difference from his app, with its reason

Whoever adds one adds it here, with its reason.

1. **CSS modules, Pi's colours, Pi's font, drawn icons.** Pi's theme and rules.
2. **No Google account, button and legend, weather, annotations, tags, colours per task or calendar, palette or
   vault.** The owner's request names them out.
3. **No year, all-day tasks or dropping on their strip, several selected at once, marquee, zoom, drag to create, or
   Option to copy.** Not in the approved scope; a plan always has a time, and the board has no copy.
4. **A title is changed in the task's form, not in the block: a press on it selects, as anywhere on the block.** The
   form alone keeps what someone else changed meanwhile.
5. **Automations look like his Google events.** They are the second kind here, as those are there. The time under a
   title at over 28 px is on task blocks too: the request asks for it.
6. **In a month ‹ › go a month (his own `stepDate`) and « » are not shown.** In a narrow pane his header drops « »,
   and a month would then move by days only.
7. **Under 480 px the header stays, without « ».** His calendar hides its header there and shows one day, but not on
   phones, where it is always that narrow. Pi's pane usually is too, so it stays here as on his phone.
8. **The first view goes by the pane's width.** His is always the week, which a narrow pane has no room for.
9. **In a narrow pane the menu lies under the calendar, not in a drawer.** Both must be in view for the hover link and
   the drag. Its rows have the kind's icon, not a checkbox: the menu shows two kinds.
10. **Delete takes a task off the calendar, and does nothing on an automation.** His deletes either. Both are deleted
    in what opens for them: there it is for good, and not one key away.
11. **The view keys work inside the calendar's pane only.** The chat and other panes share the window.
12. **A plan over midnight is drawn on both days, and a drop never starts at 24:00.** Pi's tasks may be up to a day
    long.
13. **The month's entries and the automations light up too, on both sides.** In his app only tasks do, and not in the
    month. The owner's hover link is for everything planned.
14. **For a card from the board the calendar hides the browser's drag picture and draws his card itself.** The board's
    cards drag natively.
15. **A drag near the grid's edge scrolls it, and Escape ends a drag.** A pane shows six hours at a time.
16. **An automation's later runs are at 60% and stay put; very frequent ones are one chip in the strip; runs that are
    over are not drawn.** His repeated events look alike, those of the past too, and each can be dragged. Only the
    next run can be moved, hundreds of blocks would hide the rest, and the calendar is for what is planned.
17. **The ink on a block is black or white, whichever has more contrast.** His limit would put white on Facelift's
    blue in dark, which is lighter than his, at 2.6 to 1.
18. **Hour labels are his; the dates and the time on the time line are in the reader's language.** His are always
    English.
19. **On a window without room beside the view menu, its two submenus open under their rows.** His always open at the
    left, which on a phone is outside the window.
20. **The menu groups by day, and a press on a row opens the item, on a day's heading shows that day.** In his list a
    title is edited in place, with keys of its own (arrows, Tab, / and #), a row unfolds and is selected by its grip,
    and rows are nested and put in order by hand; the board has no nesting, and a title is the form's (4). Done tasks
    are not in it: it is the menu of what is planned. An automation's row also says its chat and how it repeats, as
    the Automations app did.
21. **The menu folds, goes to the other side, and its line is dragged up and down too.** His list is always at the left
    and its divider goes left and right only, and a wide list
    becomes columns side by side. Here the menu also lies below the calendar, a pane beside a chat has no room to spare,
    and the board has the columns. The button beside the title is this app's own. His theme
    button and his phone's title bar are not there: Pi has its own.
22. **Nine days in a narrow pane shrink today's mark to its column.** His 36 px would cover the days beside it.
23. **No menu on a right click.** His has Expand, Delete and the tags. A double press opens, Delete takes off (10),
    and there are no tags (2): nothing would be left for it.
24. **No undo and redo.** His ⌘/Ctrl+Z and ⇧⌘/Ctrl+Shift+Z step through one person's own file. Here the board and the
    Automation plugin keep the items, other people change them too, and neither keeps what was before.
25. **No New task in the menu, and no ⌘/Ctrl+N.** His list has both. A new task is made on the board, whose form plans
    it as well. New automation is there in its place: the Automations app had it, and Calendar takes that app's place.
26. **No title, saved views, filter, group, sort, shown fields or hiding a group over the menu, and a folded group is
    open again when the menu is.** His list is a table to arrange. This menu has one order, by time, so that it reads
    like the calendar beside it.
27. **An opened item takes the calendar's place in the tab, with a way back.** His task and event open in a popup over
    the calendar. A pane beside a chat is too narrow for one, and in the tab the item has an address that a reload
    keeps. What opens is the board's own form, saved with Save (his saves each letter), and the automation's own
    settings: one form for a thing, wherever it is opened. So his subtasks, places and event notes are not there.
28. **An automation has no length: its block is always 30 minutes tall and can't be resized.** His Google events have
    an end, and edges to drag. An automation has only the moment it starts.
29. **A tap on touch opens an item; only a mouse's press selects it.** His selects whatever the pointer, and a second
    press opens. A selection is for Delete and the ring, and a finger has neither key nor hover to use them with.
30. **Every drag starts and ends by the same rules, in the month too.** There a task from the menu or the board can be
    dropped on a day, and an entry on the menu; his month takes only its own entries, from day to day. And his month
    and Google events start to drag after 4 px at once, here all do as his tasks do: 5 px and 150 ms, or a held
    finger. Planning has to work in every view.
31. **A menu row is dragged by any part of it.** His has a grip for the mouse, since a press in his title edits it;
    here no title is edited in the row (20).
32. **A planned row has a button that takes the task off.** In his list a date is cleared in the unfolded row. Rows
    don't unfold here (20), and dragging alone would leave out the keyboard and a phone.
33. **Ticking and planning follow the board's columns.** Unticked, a task goes back to the column it was ticked from,
    else to Backlog; planning it moves no card. In his app the date decides: with one a task is Planned, without one
    in the Inbox. The board's columns say how far the work is, and people and agents set them.
34. **An automation's next run can't be dropped on a time that is over, or less than a minute ahead.** His events go
    anywhere. The Automation plugin would run a repeating one at once.
35. **Enter opens the item that has the focus, and the focus lights an item as the pointer does.** His blocks are
    opened and lit by the pointer alone. What can be done here must be possible without one.
36. **The menu says in words what is missing and what was refused.** His app has its data to itself; here two other
    plugins hold it, either can be off, and either can say no.
37. **A block too narrow for one letter and the dots shows no words.** His cuts the first letter in half. A week in a
    pane beside a chat leaves overlapping blocks under 40 px; their words are in the hint and in the menu.

## Limits

- Lengths are 15 minutes to 24 hours, starts from 2000 to 2100. By the form the longest length offered is 8 hours.
- Only this Pi's owners see automations. The Automation plugin needs Pi Roam 1.11; the calendar 1.10.
- Not part of this: reminders, starting a task at its time, repeating tasks, agents planning tasks.
