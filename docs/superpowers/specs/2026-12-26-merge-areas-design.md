# Two areas into one: design

Framelift 0.17.0. The chat and what stands beside it become one area of tabs by dragging the line between them, and
two areas again by dragging a tab out.

## Intent

Give the chat or an app the whole width without losing the other. Today the line stops at a tenth of the width.

## What the person sees

```text
line dragged far left              line dragged far right
[Chat][Tasks*]                     [Chat*][Tasks]            (* the one showing)
```

- **Merge.** While the line is dragged, a side that would be under 200 px (or under a third of the two sides' room,
  where that is less) fades and the other side lights up. Let go: the faded side's tabs join the other's. Drag back
  first and it is a plain resize. Only a side being made narrower merges.
- **The chat's tab is first**, its own companions with it. The side that stays keeps showing what it showed. Several
  tabs or stacked views on the side that goes all come along; a side that stays with stacked views takes them in the
  chat's group, else in its top one. An order the person made by hand inside the group that stays is kept.
- **Three areas side by side:** only the two on either side of the line merge; the third keeps its width.
- **Opening another app while merged** adds a tab, wherever it was opened from. An app an agent opens without the
  focus does not take the place of what shows.
- **Apart again.** Drop the chat's tab on the left of the content, or another tab on the right: Pi's own. The top
  right button does it too: while everything is one area it puts everything but the chat to the right.
- **Close.** Pi's own: every tab but the chat has a ×, and ⋯ has Close all. With the chat alone its tab goes, and the
  next app opens beside it.
- Phones show one view at a time: no change. Arrow keys on the line resize, never merge.

## Approaches

1. **Wrap Pi's pane layout** (picked): the page's `Components` registry gives the built-in `PaneLayout`; Framelift's
   replacement draws it with the same props and turns the one resize that ends a merge into Pi's own `move` edits. The
   arrangement, its storage and its history stay Pi's.
2. Run Pi's own pane commands (`Move pane left`): they act on the focused pane, one at a time, and put it last. The
   chat would come after Tasks, and the focus would jump.
3. Pi's tab drag alone, with a handle on the chat: a second thing to look at, and the line would still stop.

## Limits

- Only a session's area on a desktop. Another layout on the page is left as it is.
- Opening apart is half and half, as Pi splits.
- A reload of Pi's layout plugin alone, while the page stays, keeps drawing the layout taken at load until the page
  reloads.
