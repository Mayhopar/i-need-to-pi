// Which press on Coding's rail opens the board beside the session instead of in its place: a plain press on the row
// of the board's own thing. Nothing of Pi in it; door.tsx listens with it.

/** What of a press matters: which button, and the keys that send a link to a new tab or window. */
export type Press = {
	readonly button: number;
	readonly metaKey: boolean;
	readonly ctrlKey: boolean;
	readonly shiftKey: boolean;
	readonly altKey: boolean;
};

/**
 * Whether a press on a link to `href` is a plain press on the row of thing `thing`: the address ends with the thing
 * (`…/t/<thing>`, whatever its query), nothing after it (its Settings face is another address).
 */
export function opensBeside(href: string, thing: string, press: Press): boolean {
	if (press.button !== 0 || press.metaKey || press.ctrlKey || press.shiftKey || press.altKey) return false;
	const path = href.split(/[?#]/)[0] ?? "";
	return path.endsWith(`/t/${thing}`);
}
