# Open project

Pick folders in the Mac's own window. No form, no search field.

## A project

**New project…** in [Pi Roam](https://github.com/earendil-works/pi) becomes **Open project…**, in the ⋯ beside New, in Cmd+K and in the start screen's list of projects. Press it and the folder window opens.

- **Open** makes a project named after the folder and takes you there. It starts with your default model and isn't Private. Change either, or the name, in the project's settings.
- **A folder that already has a project** takes you to that project. You never get a second one.
- **New Folder** in the window makes one on the spot.
- **Cancel** leaves everything as it was.

## A chat's folder

On the start screen, these open the window too:

- **Choose a folder…** in the list of projects. The chat starts in that folder and no project is made. To make one, take **Open project…** in the same list.
- **Change folder** beside a project.
- **The name of a folder** you picked beside a project.

## Where you still get Pi's own

The window opens on the Mac Pi runs on, so you get it when you use Pi on that Mac, as its owner. On your phone, on another computer, on Windows and Linux, you get Pi's New project form and its list of folders.

The window has this Mac's folders alone. To start a chat in a folder on another machine (over SSH) or in a new scratch folder, press Cmd+K and take **Change location…**: it is Pi's own list, as before. For a project on another machine, turn this plugin off while you make it.

A chat that is under way keeps Pi's list for moving it to another folder.

With Pi in another language, the entry keeps its usual name and opens the window all the same.

## How it works

Pi draws its New project form and its list of folders as parts a plugin can stand in for. This one answers the cases above and hands the rest to Pi's own. The window is macOS's own, run by your Pi with `osascript`. It closes if you reload or leave the page.

The plugin asks for nothing else and keeps nothing.

## License

[MIT](../LICENSE), with [third-party notices](../THIRD-PARTY-NOTICES.md).
