# Open project: design

A seventh plugin in this bundle, `local.open-project` in `open-project/`, title "Open project", with its
own switch.

## Intent

Opening a project means typing a name, pressing Choose and finding the folder in a search field. On a Mac you pick a
folder and you're in. The plugin does that with the Mac's own folder window.

## What the person sees

- **New project…** reads **Open project…** in the ⋯ beside New, in Cmd+K and in the start screen's list of projects.
- It opens the Mac's folder window at once, in front, with New Folder and an Open button. No form before it.
- **Open** makes the project, named after the folder, with the nearest session defaults' model and not Private, and
  goes into it (on the start screen: picks it there).
- A folder that already has a project the person sees goes to that project. No second one is made.
- **Cancel** does nothing. There is one window at a time: asked for from another place, it opens anew and the first goes.
- A refusal (no right to make one there, a folder Pi can't use) is said in a small sheet.

Since 0.2.0 the start screen's folders use the window too, which is the line the owner had meant all along (Change
project › Choose a folder…): that entry, Change folder beside a project, and the name of a folder picked there. The
folder goes where Pi's list would have put it: the chat starts in it, and no project is made. Where the chat works on
another machine, and where no window opens, Pi's list comes up. Change location… in Cmd+K is always Pi's list, the way
to other machines and scratch folders.

## Where Pi's own form stays

The window opens on the Mac Pi runs on, so it is offered only on a page that Mac shows itself: a loopback address in a
Mac's browser or app, signed in as an owner. Everywhere else (a phone, another computer) Pi's form and its words are as before, and
when the window can't be opened the form comes up in its place. In another language the entry keeps Pi's words. A folder on another machine
is picked from Pi's form there, or by turning the plugin off.

## Approaches

1. **Wrap the add sheet** (picked): every way to a new project draws Pi's `AddThing` started on a project. The plugin
   replaces that component, answers this one case and hands everything else to the one it replaced.
2. Replace the folder field alone: keeps the form, so it stays two steps. The owner chose to go straight in.
3. A button of its own beside New: leaves the old way next to the new one.

The page can't ask the Mac app for the window (the app's bridge has no such message), so Pi's server runs it with
macOS's `osascript`. The server also finds the existing project and makes the new one, as the person.

## Not in it

Moving a chat that is under way, and the other folder pickers (session defaults, backups). Windows and Linux.
