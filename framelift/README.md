# Framelift

[Paradev](https://github.com/paradevai/paradev)'s window look for [Pi Roam](https://github.com/earendil-works/pi): the sidebar and the title bar are one lighter frame, the content is a darker card inside it, and the open tab is a pill. In light the frame is pale, and the card and whatever is open are white with a fine edge.

The sidebar keeps Pi's own layout, with an Archive button on each chat you point at. Pi's icons are redrawn as thin outlines, corners share one 4 to 8px scale with smooth curves, links are mauve, and the composer's footer stands level with the sidebar's foot.

## Drag the sidebar

- **Put it in your order:** drag a chat among chats, a project among projects, a pinned chat among pinned ones. New chats still come first, new projects last. **Reset order** in a row's menu goes back to Pi's.
- **Move a chat:** drop it on a project, or between a project's chats. To take it out, drop it among the chats above the projects or on the empty space below. If the chat would lose something its project gives it, you're asked first.

The order is kept in this browser or app, for you. Moving a chat is Pi's own move, for everyone. The folder a chat works in stays the same.

The desktop app draws its own back, forward, Pi and server buttons at the top of the window. No plugin can change those.

## How it works

One stylesheet, `frame.css`, the Archive button, dragging, and the icons, which are swapped by the shape Pi draws. Your order is only `order` in CSS: Pi's list underneath stays its own. The stylesheet finds Pi's parts by their data attributes. If an update renames one, that part goes back to its usual look. Phones keep Pi's layout.

## License

[MIT](../LICENSE), with [third-party notices](../THIRD-PARTY-NOTICES.md).
