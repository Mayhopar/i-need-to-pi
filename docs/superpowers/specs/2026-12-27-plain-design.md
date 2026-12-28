# Plain: design

A plugin in this bundle, `local.plain` in `plain/`, title "Plain", with its own switch: the design tool
[plain](https://github.com/forktheseguys/plain) in a panel beside a chat, on files the agent edits too.

## Intent

The owner wants a design tool in Pi, "as lean as possible, but also must be functional", and wants the agent to use it.
A person and their agent work on the same design: either one starts it, both change it. (Our reading; the owner did not
object to it.)

## Must never happen

- A change of the person's or of the agent's is lost. Every version that was on the canvas can be reached with Undo.
- A broken file from the agent empties the canvas, or is overwritten without the person saying so.
- Something in a design runs: plain refuses scripts and links, and its boards run none.

## What the person sees

```text
┌ Chat ────────────────┬ Plain ────────────────────────┐   ┌ Plain · pricing ──────────────┐
│ You: draw a pricing  │ Designs            [ + New ]  │   │ Layers │ ┌──────┐ ┌──────┐    │
│ page in Plain        │                               │ → │  Free  │ │ Free │ │ Pro  │    │
│ Agent: done, it's    │ pricing          just now     │   │  Pro   │ │ €0   │ │ €12  │    │
│ designs/pricing.html │ checkout         yesterday    │   │        │ └──────┘ └──────┘    │
└──────────────────────┴───────────────────────────────┘   └───────────────────── [Done] ──┘
```

- **Plain stands in the Apps menu** right of the chat, after Tasks and Agent Graph, and can be pinned to the top bar.
- **It opens on the list of designs:** the `.html` files in the folder `designs/` of the chat's folder, the last changed
  first. The list follows the folder, so a design the agent just made appears by itself.
- **New** asks for a name and opens an empty board, `designs/<name>.html`. The folder is made with the first design.
- **A press opens a design** in plain, with all of plain's tools. **Done** goes back to the list.
- **There is no Save.** Every change is in the file at once. plain's Save button is hidden, and its Open already is.
- **The agent's changes appear on the canvas** when the file changes. Each is one step of Undo, and undoing it puts the
  file back too.
- **A file plain can't read** keeps the last good version on the canvas, not editable, under a line that says what is
  wrong and where, and a button **Use this version**, which writes it back. It clears by itself once the file is fixed.
  With no good version yet, the line stands alone.
- **No right to change files on that machine:** a sentence instead of the list, as in Starquix.

## Both at the same moment

Before the panel writes, it checks that the file still holds what it last read. If the agent wrote meanwhile, the agent's
version goes on the canvas and the person's change is one Undo behind it. No question is asked and neither is lost. The
agent's own edit tool replaces exact words in the file as it is now, so it works on the person's latest version.

A line over the canvas says when that happened, and Done doesn't leave before it did: leaving takes the Undo steps with it.

A change that is not in the file yet is kept as a draft beyond the panel, in the page and after a second in the browser's
storage. The design has it when it is opened again.

Undo history lives while the design is open. After a reload the file is there and the history is not.

## The agent

- It reads and writes designs with the file tools it has.
- **It gets the rules:** `plain/docs/format.md`, one page, read through Pi's docs tool. What agents usually write is
  mostly refused (`<button>`, classes, grid, gradients, `rgba()`, `rem`), so the page says what to write instead.
- **It gets one tool, `check`:** it says whether a design opens in plain or what is wrong, with line and column. The
  tools' one line in each request names the folder; its instructions say to read the rules first and to check after
  each write.
- An ordinary web page does not open. The agent can redraw one as a design.

## Approaches

1. **A panel of its own beside the chat, designs as files in the project** (picked by the owner: "we build it in a panel
   app. it's on the right menu with tasks and stuff"). The agent needs no drawing tools and git has the history.
2. Inside Pi's own file pane: the least code, but that pane only shows files and gives a plugin no way to save one.
3. Designs kept in Pi, as its Canvas boards: live for several people, but it needs drawing tools for the agent and the
   designs are not in the project. The most work.

**plain, not Artboard Editor.** They are one tool: plain has every drawing, layout, component and variable part. It is
three files without a build, and MIT as this bundle is; Artboard Editor needs its build and its source is closed.

## How it is made

Tried in Chrome on 2026-12-27 with a throwaway copy, under headers like Pi's:

- **plain runs in a frame of its own,** a page the plugin serves with its own rules for styles. Drawn straight into Pi's
  page it breaks (Pi's page refuses inline styles), and in the frame of an agent's widget it does too.
- **plain changes in one place,** its last lines: with no example design in the page it doesn't start itself, but offers
  `mountEditor` and `createSession` to whoever loaded it. Its own page and its four tests work as before. The change is
  made in plain's repository first; `plain/vendor/` holds its `main.js` and `style.css` unchanged, with the commit they
  are from.
- **The panel drives the frame directly** (same origin, no messages): the design goes in through plain's session, changes
  come out of it. Save, the agent's change, Undo of it, the same moment and the broken file all worked this way.
- **`check` runs plain's own reader on the server.** It needs no page, so the tool and the canvas can't disagree.
- **Reading, writing and following files** go through Pi's machine connection, admitted as Starquix does it: the
  person's right to use the machine is asked at each use, and only `.html` files directly in the chat's `designs/` are
  touched. No link is gone through, neither a file's nor the folder's.
- **A file is written whole,** into a hidden one beside it that takes its place, by one panel at a time. The agent keeps no
  such order: the file is looked at once more right before. An agent that writes in the instant between loses that write.
- **A message above 1 MiB cuts a page's connection to Pi,** so a save sends only what changed, a large picture in pieces.

## Not in it

- A button that builds the design in the project: one asks for it in the chat.
- Rename, delete and subfolders: the agent or Finder does that.
- A press on the file's name in the chat still opens Pi's own page view, not Plain.
- A phone.
- Artboard Editor's later improvements, until someone carries them over to plain.

## Done when

- On Pi Roam's test server, in a browser: make a design, draw on it and find it in the file; change the file and see it
  on the canvas; Undo it; both at once; a broken file and its button; Done; a person without the right.
- `check` and the canvas agree on the same set of good and bad files, and every example in `format.md` passes `check`.
- The bundle's README, changelog and third-party notices name it, and turning it off leaves nothing behind but the files.

## 0.2.0: Pi's colors

The owner, with a picture of Tasks: "we need to make colors of everything same to colors of this pi roam's theme".

- **plain names its colors in one place,** on `.artboard`. `look.css` gives each of them one of Pi's, and a test holds that none
  is left out, so a newer plain with a new color is noticed. plain's own files stay as they are.
- **The frame has none of Pi's colors:** it is a document of its own. The panel hands over the values Pi's page has (`look.ts`),
  again when the theme changes. So it is light or dark with Pi, and any theme's.
- **Controls are neutral,** as in Tasks: Done is the main button, the tool in use looks as the open tab.
- **The marks on the canvas keep an accent,** Pi's, taken towards the middle: as it is it stood out 1.9 to 1 from a white design in
  the dark look. Now it is above 3 to 1 on white and on black, in both looks.
- Found on the way: Pi's file watcher now and then tells nothing at all. The panel looks for itself every other second too.

## Pig

The owner: "create a plugin called Pig … short from Pigma, make it a part of I need to Pi. Repository must be published in the
forktheseguys." So Plain is Pig: the same editor with a name, a face and motion.

- **Named `forktheseguys.pig`,** in `pig/`. "plain" stays the name of the editor inside. Nothing under the old name was published.
- **One source.** `pig/` is it; `docs/shots/pig/repository/make.sh` makes the repository of its own from it, which adds a
  `package.json` and no more. Installed with the bundle too, Pi loads one of the two.
- **The face is the owner's painting.** Below about 40 px its light is developed: snout and ears dodged, bridge and cheeks
  burned, the eyes a little larger. Astra redrew it bolder first: "too cartooney".
- **What moves:** the pig's eyes light up on the empty screen; designs come into the list one after the other; a new one lights up
  once; a light goes round the canvas as the agent's version lands. Nothing moves for whoever asked for less motion.
- **The README is short:** product pictures and use cases from real work, no scenes ("caveman like explanation short and extremely
  to the point"). They are filmed with the real plugin (`docs/shots/pig/`), the screens drawn by an agent from the rules.

The icon in menus and tabs is an outline, the pig's nose, as every icon beside it is one; the painting is where there is room for it. Pi's Mac app is
WebKit, which treats a sandboxed board and a pinch in ways Chrome doesn't: `pig/e2e/webkit.e2e.ts` works the canvas there.
