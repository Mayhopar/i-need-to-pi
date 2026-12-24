# Apps beside the chat

The right side of a chat becomes the place apps live. Five changes to the frame, all in Framelift; Agent Graph and
Tasks say they are apps.

## What the person sees

```text
┌────────────────────────────────────────────────────────────────────────────┐
│ ●●● ‹ › π default  [▯▏]                                   (pins…) [▕▯]     │ title bar
├───────────────┬──────────────────────────────┬─────────────────────────────┤
│ + New         │ Chat  +                      │ Apps  +                     │
│ Search        │                              │                             │
│ chats …       │  transcript                  │   Apps                      │
│               │                              │   ▢ Tasks             pin   │
│               │                              │   ▢ Agent Graph       pin   │
│               │                              │   Views                     │
│               │                              │   ▢ Files             pin   │
│               │                              │   ▢ Changes           pin   │
│               │  [ Message Pi…            ]  │   …                         │
│ (O) Oleg ⌄  ◔ ◔ ✉ ≋ ⚙ │                      │                             │
└───────────────┴──────────────────────────────┴─────────────────────────────┘
```

1. **Apps pane.** A view of the session's side area, "Apps": first the bundle's apps (Tasks, Agent Graph), then every
   other view the "+" menu offers. A press on a row opens that view where the launcher was; the launcher closes.
2. **Right-panel toggle**, the last control of the title bar, only on a page with a session's area. Nothing open
   beside the chat: it opens Apps. Views open: it hides them and shows them again, as they were. Pressed while views
   show. On a phone, which shows one view at a time: the launcher or the last view in the chat's place, and the chat
   again.
3. **Pins.** Each launcher row has a pin. A pinned app is an icon button just before the toggle: a press opens it
   beside the chat, or closes it while it is the pane shown. On a page with no session, a pinned app with a
   full-screen form opens that (Agent Graph); one with none is not drawn. Nothing is pinned at first.
4. **The account** leaves the title bar's end for the sidebar's foot, at its start: the round initial alone (0.15.1; at first with the name and a chevron),
   the same link (the person's own settings).
5. **The sidebar's collapse** leaves the foot for the title bar's start.

## How each maps onto Pi 1.10

| Point | Pi's API | Notes |
| --- | --- | --- |
| Apps pane | `sidePart` in `SessionParts`; rows from `useRegistry(SessionParts)`, the entries with `opens: "menu"`; `useSessionTabs().open` and `.close` | The registry is the one Coding's "+" reads. The launcher itself is in "+" too. The view opens first (Pi puts it in the group that took the last view: the launcher's), then the launcher closes; on a phone the other way round. |
| An app says so | a plain field on its side entry: `bundleApp: { order, whole? }` | No registry of Framelift's own: a plugin stays loadable with Framelift off, and nobody imports across plugins. `whole: { app, open(), leave() }` is the full-screen form. |
| Toggle and pins | one `TitleBarItem` from a `pageHold`; a `TitleBarView` replacement takes it out of the items and draws it in the account's place, so it is last and never folds into ⋯ | The item reads the session's area through a part mounted inside it (below). |
| Reaching a session's area from the bar | `useSessionTabs()` (views, shown, open, close, show, `area`) read by a null-drawing `composerPart` (slot `footer`) and by the launcher; the launcher's `commands` gives an opener where there is no composer | A reader without Send has no composer: there the toggle only opens Apps until a pane of ours is mounted. |
| Hide and show again | Pi's own "Zoom pane" (`pi.layout.zoom`, keys Cmd+; Z): the focused pane's group drawn alone, the others kept mounted out of sight, kept in the stored arrangement, ended by Pi when the focus moves to another group. `useSessionTabs()` cannot edit the arrangement, so the toggle focuses the chat (`show`) and runs that command's handler as a key press would (`commandsAt(layout)`, `runCommand`, both `/v1/web/kit`). | First built as a stylesheet rule taking the other split cells out of the layout: it broke the layout's own measuring (the chat's tabs fell out of the title row), so it went. Hidden is read back from the page (`[data-pane-group][data-zoomed]` holding the chat's tab). A reload keeps it. If Pi renames the command, the toggle still opens the launcher and shows; it cannot hide. |
| Which app is shown | pane ids are `side:<part>` for a one-tab entry (Coding's `paneOfView`); the panes laid out are read from the page (`[data-pane-body][data-pane]`) | Internal to Coding and the layout; the e2e cases hold both. |
| Pins kept | `localStorage`, `local.frame.pins`, a JSON list of parts | A preference needs a server facet and `pi.preferences`; Framelift has no server part, and its sidebar order is kept the same way. |
| Account | a rail section portals a link into `[data-coding-rail-foot]` (as Limits does); the `TitleBarView` replacement passes `account={null}` while that link is mounted and shown | Collapsed sidebar: the initial alone, in the foot's column. Phone: Pi's own account stays in the bar (the drawer's foot has it too). Pages without Coding's sidebar keep it in the bar. |
| Collapse | a rail section renders Elanor's `Sidebar.Trigger` in a `TitleBarItem` (the portal keeps the sidebar's context); the bar's replacement draws it at the bar's start (`home`'s place), a region of a shared row | Pi's own in the foot is hidden by CSS. On a phone the sidebar is a drawer and Pi's ☰ stays. |

`RailFootView` and `RailView` are not replaced: a rail replaced by another plugin keeps working with these.

## Left out

- The session's things not open (the "+" menu's second group) and New… are not in the launcher.
- Tasks has no full-screen form as an app, so its pin shows only where a session does.
- No keys for the toggle; Pi's "Show sidebar", "Hide sidebar" and "Close side panel" commands stay as they are.

## After the owner's first look (Framelift 0.15.1)

- **Boxes.** The bar's three kinds of buttons are Elanor icon buttons marked `data-frame-bar-button`, and the stylesheet's one rule for the foot's buttons names them too (size, radius, the square behind a pointed-at icon). So that the sidebar's toggle is such a button and not Elanor's sidebar trigger, which has a look of its own, it runs Coding's own "Show sidebar" or "Hide sidebar" command (`commandsAt`, `runCommand`), as the right panel's toggle runs Pi's zoom. A pressed button looks as the foot's pressed one does (Settings while Pi's settings show): Elanor's own fill, no rule of ours.
- **Account.** The initial alone, in a box of that size; the name is the link's accessible name and its tooltip.
- **The toggle travels.** Its place in the bar is a box from the bar's start to the content area's left edge, the toggle at its end: `padding-inline-start: max(0px, var(--frame-content-start) - <the bar's start>)`. The bar's start is the chrome's own (`max(--bar-padding, --titlebar-area-x)`: a host's controls' room), so the clamp is the stylesheet's and the toggle stops right after those controls. `--frame-content-start` is the one thing measured: the content area's left edge, by a `ResizeObserver` on the sidebar and the content area, set on the page's root. Padding and not a margin, because a row the bar shares with the app (a browser tab) keeps its tabs out of the place's box and follows it only as it resizes.
