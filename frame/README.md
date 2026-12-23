# Paradev Frame

[Paradev](https://github.com/paradevai/paradev)'s window look for [Pi Roam](https://github.com/earendil-works/pi): the sidebar and the title bar are one lighter frame, the content is a darker card inside it, and the open tab is a pill. In light the frame is pale, and the card and whatever is open are white with a fine edge.

The sidebar keeps Pi's own layout, with an Archive button on each chat you point at. Pi's icons are redrawn as thin outlines, corners share one 4 to 8px scale with smooth curves, links are mauve, and the composer's footer stands level with the sidebar's foot.

The desktop app draws its own back, forward, Pi and server buttons at the top of the window. No plugin can change those.

## How it works

One stylesheet, `frame.css`, the Archive button, and the icons, which are swapped by the shape Pi draws. The stylesheet finds Pi's parts by their data attributes. If an update renames one, that part goes back to its usual look. Phones keep Pi's layout.

## License

[MIT](../LICENSE), with [third-party notices](../THIRD-PARTY-NOTICES.md).
