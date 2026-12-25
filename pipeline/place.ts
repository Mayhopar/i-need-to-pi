// Where the panel stands: in the free space right of the chat's column, in the chat's own pane. Pure: the panel
// measures the page and asks here. It never changes the chat's layout: where the margin leaves it too little, or
// anything shows right of the chat, it is gone.

/** From the column to the panel, from the panel to the pane's right edge, and from the pane's top to the panel (px). */
export const GAP = 8;
export const INSET = 16;
export const TOP = 16;
/** The panel's most and least width, and under which it takes its tight form (px). */
export const WIDTH_MAX = 260;
export const WIDTH_MIN = 150;
export const TIGHT_UNDER = 200;

/**
 * What the page measured: the left and right edges of the chat's pane and its column's right edge (px), and whether
 * any other view of the session's area shows right of the chat's pane.
 */
export type Measured = {
	readonly paneLeft: number;
	readonly paneRight: number;
	readonly columnRight: number;
	readonly beside: boolean;
};

/** Where the panel stands in its pane: its left edge from the pane's, its width, and whether that is tight. */
export type Place = { readonly left: number; readonly width: number; readonly tight: boolean };

/** The panel's place for what was `measured`; null: no room, or a view shows right of the chat. */
export function placeOf({ paneLeft, paneRight, columnRight, beside }: Measured): Place | null {
	if (beside) return null;
	const left = columnRight + GAP;
	const width = Math.min(WIDTH_MAX, Math.floor(paneRight - INSET - left));
	if (width < WIDTH_MIN) return null;
	return { left: Math.round(left - paneLeft), width, tight: width < TIGHT_UNDER };
}
