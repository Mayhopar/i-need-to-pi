# Framelift

[Paradev](https://github.com/paradevai/paradev)'s window look for [Pi Roam](https://github.com/earendil-works/pi): the sidebar and the title bar are one lighter frame, the content is a darker card inside it, and the open tab is a pill. In light the frame is pale, and the card and whatever is open are white with a fine edge.

The sidebar keeps Pi's own layout, with an Archive button on each chat you point at, your initial at its foot and its collapse button in the top bar. Pi's icons are redrawn as thin outlines, corners share one 4 to 8px scale with smooth curves, links are mauve, and the composer's footer stands level with the sidebar's foot.

## Apps beside the chat

The button at the top right of the window opens the right panel of a chat.

![The Apps list beside a chat, two apps pinned in the top bar](../docs/apps.png)

- **Nothing open there:** it shows **Apps**, a list of what can open beside the chat: the bundle's apps first (Tasks, Agent Graph), then every other view Pi offers under **+** (Files, Terminals, Changes and so on). Press one and it opens where the list was.
- **Views open:** it hides them, and the chat takes the room. Press again and they are back as they were, also after a reload. Opening a view while they are hidden shows them all again.
- **Pin an app** with the pin on its row. A pinned app is a button in the top bar, just before the panel button: press it to open the app beside the chat, again to close it. On a page with no chat, a pinned Agent Graph opens the whole graph, and a press goes back; apps with nothing to show there are not drawn. Nothing is pinned at first. Pins are kept in this browser or app.

A chat alone in its pane has no tab row: no "Chat" tab and no **+** beside it. The views beside it keep their tabs and their **+**, which also offers the session's own things and New…. With a second tab in the chat's pane, the chat's tab and **+** are back.

## Two areas into one

Drag the line between the chat and what stands beside it all the way to one side, and the two become one area with tabs.

- **Far left:** the chat becomes the first tab, and the view you had beside it takes the whole width.
- **Far right:** what stands beside the chat becomes tabs after it, and the chat takes the whole width.

With more than two areas side by side, only the two on either side of the line you drag become one; the others keep their place and width.

The side that is about to become tabs fades while you drag. Let go to merge, or drag back to keep both. An app you open meanwhile is one more tab.

To put them side by side again, drag the chat's tab to the left of the content, or another tab to the right. The button at the top right does it too: it puts everything but the chat back on the right. Every tab but the chat closes with its ×, or all at once with **Close all** under ⋯.

On a phone one view shows at a time: the button shows Apps, or the last view, in the chat's place, and the chat again.

Your account is your initial at the bottom left of the sidebar: it opens your settings, and pointing at it says your name. On a phone, and on pages without the sidebar (Home, the whole graph), your name stays at the top right. The sidebar's collapse button is in the top bar, over the left edge of the content: it moves with that edge as you drag the sidebar wider or narrower, and when the edge would take it under the app's own controls at the top left (a collapsed sidebar in the Mac app) it stops right after them. On a phone Pi's own ☰ opens the sidebar.

## Mark a chat as unread

Right-click a chat in the sidebar, or press its ⋯, and choose **Mark as unread**. Its dot is back until you open the chat again. A chat with a dot offers **Mark as read** instead. The marks are kept on your Pi, so your phone shows them too.

## Drag the sidebar

- **Put it in your order:** drag a chat among chats, a project among projects, a pinned chat among pinned ones. New chats still come first, new projects last. **Reset order** in a row's menu goes back to Pi's.
- **Move a chat:** drop it on a project, or between a project's chats. To take it out, drop it among the chats above the projects or on the empty space below. If the chat would lose something its project gives it, you're asked first.

The order is kept in this browser or app, for you. Moving a chat is Pi's own move, for everyone. The folder a chat works in stays the same.

The desktop app draws its own back, forward, Pi and server buttons at the top of the window. No plugin can change those.

## How it works

One stylesheet, `frame.css`, the Archive button, dragging, the apps' parts, merging, and the icons, which are swapped by the shape Pi draws. Your order is only `order` in CSS: Pi's list underneath stays its own. The stylesheet finds Pi's parts by their data attributes. If an update renames one, that part goes back to its usual look. Phones keep Pi's layout.

Merging two areas is Pi's own arrangement too. Framelift draws Pi's pane layout and changes one thing: letting the line go near an edge moves the tabs instead of resizing. If Pi changes that layout's parts, the line is a plain one again.

Hiding the views is Pi's own "Zoom pane" on the chat (Cmd+; then Z does the same), run for you; Pi keeps it with the rest of a chat's arrangement.

**For a plugin's view to be listed as an app**, add a field to the side entry it gives Pi: `{ ...sidePart({ … }), bundleApp: { order: 20 } }`. Lower `order` comes first. An app with a full-screen form adds `whole: { app, open, leave }` (the app's id, and two functions: go there, come back); its pin then also shows on pages with no chat. Pi ignores the field, and the plugin loads the same without Framelift.

## License

[MIT](../LICENSE), with [third-party notices](../THIRD-PARTY-NOTICES.md).
