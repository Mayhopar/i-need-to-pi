// How the pane is split between the list and the calendar: the list beside the calendar, as wide as its line was dragged,
// or below it, as tall; and folded away at the edge. After `useResizablePanel.ts` of the owner's Calendar app, whose list
// is only ever beside. Nothing of Pi or React in it.

/** `width` beside the calendar in px, `share` of the height below it (none chosen yet: what it needs, up to 40%). */
export type Split = { readonly width: number; readonly share: number | null; readonly folded: boolean };
export type Side = "beside" | "below";

export const SPLIT: Split = { width: 260, share: null, folded: false };

/** The list's share of the height until one is chosen; calendar.module.css and menu.module.css go by it too. */
const SHARE = 0.4;
/** The least the list has, and the least it leaves the calendar (px); under half its least it folds. */
const LEAST = { beside: 180, below: 96 } as const;
const REST = { beside: 320, below: 200 } as const;
/** How far an arrow key moves the line (px). */
const STEP = 16;

/** Where the list is in a pane `width` px wide, as the container queries of the stylesheets have it. */
export function sideOf(width: number): Side {
	return width < 720 ? "below" : "beside";
}

/** `split` with the list dragged to `size` px of `room`. Folded, it keeps the size it had, for its button. */
export function draggedTo(split: Split, side: Side, size: number, room: number): Split {
	if (size < LEAST[side] / 2) return { ...split, folded: true };
	const fits = Math.max(LEAST[side], Math.min(size, room - REST[side]));
	return side === "beside"
		? { ...split, width: Math.round(fits), folded: false }
		: { ...split, share: fits / room, folded: false };
}

/** `split` a step larger (`by` 1) or smaller (-1), never folded by it; a folded one opens as it was. */
export function stepped(split: Split, side: Side, by: 1 | -1, room: number): Split {
	if (split.folded) return { ...split, folded: false };
	const size = side === "beside" ? split.width : (split.share ?? SHARE) * room;
	return draggedTo(split, side, Math.max(LEAST[side], size + by * STEP), room);
}

/** How much of the pane the list has, in whole percent. */
export function shareOf({ width, share, folded }: Split, side: Side, room: number): number {
	if (folded) return 0;
	return Math.round((side === "beside" ? width / Math.max(room, 1) : (share ?? SHARE)) * 100);
}
