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
   show.
3. **Pins.** Each launcher row has a pin. A pinned app is an icon button just before the toggle: a press opens it
   beside the chat, or closes it while it is the pane shown. On a page with no session, a pinned app with a
   full-screen form opens that (Agent Graph); one with none is not drawn. Nothing is pinned at first.
4. **The account** leaves the title bar's end for the sidebar's foot, at its start: round initial, name, chevron,
   the same link (the person's own settings).
5. **The sidebar's collapse** leaves the foot for the title bar's start.

## How each maps onto Pi 1.10

| Point | Pi's API | Notes |
| --- | --- | --- |
| Apps pane | `sidePart` in `SessionParts`; rows from `useRegistry(SessionParts)`, the entries with `opens: "menu"`; `useSessionTabs().open` and `.close` | The registry is the one Coding's "+" reads. The launcher itself is in "+" too. |
| An app says so | a plain field on its side entry: `bundleApp: { order, whole? }` | No registry of Framelift's own: a plugin stays loadable with Framelift off, and nobody imports across plugins. `whole: { app, open(), leave() }` is the full-screen form. |
| Toggle and pins | one `TitleBarItem` from a `pageHold`; a `TitleBarView` replacement takes it out of the items and draws it in the account's place, so it is last and never folds into ⋯ | The item reads the session's area through a part mounted inside it (below). |
| Reaching a session's area from the bar | `useSessionTabs()` (views, shown, open, close, show, `area`) read by a null-drawing `composerPart` (slot `footer`) and by the launcher; the launcher's `commands` gives an opener where there is no composer | A reader without Send has no composer: there the toggle only opens Apps until a pane of ours is mounted. |
| Hide and show again | Pi has no "hide": a view is open or closed, and closing loses its place, its size and its piece. So the area's element (`useSessionTabs().area`) gets `data-frame-side="hidden"` and the stylesheet takes every split cell without the chat out of the layout. The views stay mounted and stored. | Kept for the page's life, per area; a reload shows them. A view opened or focused while hidden shows the area again. Depends on the layout's `data-share`, `data-pane-divider` and `data-pane-tab`: if Pi renames them, hide does nothing and the button says so by staying pressed. |
| Which app is shown | pane ids are `side:<part>` for a one-tab entry (Coding's `paneOfView`) | Internal to Coding; an e2e case holds it. |
| Pins kept | `localStorage`, `local.frame.pins`, a JSON list of parts | A preference needs a server facet and `pi.preferences`; Framelift has no server part, and its sidebar order is kept the same way. |
| Account | a rail section portals a link into `[data-coding-rail-foot]` (as Limits does); the `TitleBarView` replacement passes `account={null}` while that link is mounted and shown | Collapsed sidebar: the initial alone, in the foot's column. Phone: Pi's own account stays in the bar (the drawer's foot has it too). Pages without Coding's sidebar keep it in the bar. |
| Collapse | a rail section renders Elanor's `Sidebar.Trigger` in a `TitleBarItem` (the portal keeps the sidebar's context); the bar's replacement draws it at the bar's start (`home`'s place), a region of a shared row | Pi's own in the foot is hidden by CSS. On a phone the sidebar is a drawer and Pi's ☰ stays. |

`RailFootView` and `RailView` are not replaced: a rail replaced by another plugin keeps working with these.

## Left out

- The session's things not open (the "+" menu's second group) and New… are not in the launcher.
- Tasks has no full-screen form as an app, so its pin shows only where a session does.
- Hiding is per page, not stored.
- No keys for the toggle; Pi's "Show sidebar", "Hide sidebar" and "Close side panel" commands stay as they are.
