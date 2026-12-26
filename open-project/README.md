# Open project

Pick a folder in the Mac's own window and you're in its project. No form, no search field.

**New project…** in [Pi Roam](https://github.com/earendil-works/pi) becomes **Open project…**, in the ⋯ beside New, in Cmd+K and in the start screen's list of projects. Press it and the folder window opens.

- **Open** makes a project named after the folder and takes you there. It starts with your default model and isn't Private. Change either, or the name, in the project's settings.
- **A folder that already has a project** takes you to that project. You never get a second one.
- **New Folder** in the window makes one on the spot.
- **Cancel** leaves everything as it was.

## Where you still get Pi's form

The window opens on the Mac Pi runs on, so you get it when you use Pi on that Mac, as its owner. On your phone, on another computer, on Windows and Linux, you get Pi's own New project form. For a folder on another machine (over SSH), use Pi's form there or turn this plugin off.

With Pi in another language, the entry keeps its usual name and opens the window all the same.

## How it works

Every way to a new project draws one part of Pi's. The plugin stands in for that part, answers this one case and hands the rest to Pi's own. The window is macOS's own, run by your Pi with `osascript`. It closes if you reload or leave the page.

The plugin asks for nothing else and keeps nothing.

## License

[MIT](../LICENSE), with [third-party notices](../THIRD-PARTY-NOTICES.md).
