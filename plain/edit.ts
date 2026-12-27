// A change of a design as it goes to Pi: only the stretch that differs, and in pieces where that is long. A message above
// 1 MiB would cut the page's connection, and a pasted picture can be larger.

/** One stretch replaced: from `start` to `end` of the text before, by `text`. */
export type Edit = { readonly start: number; readonly end: number; readonly text: string };

/** The one stretch where `after` differs from `before`. */
export function editOf(before: string, after: string): Edit {
	const shorter = Math.min(before.length, after.length);
	let start = 0;
	while (start < shorter && before.charCodeAt(start) === after.charCodeAt(start)) start++;
	let same = 0;
	while (
		same < shorter - start &&
		before.charCodeAt(before.length - 1 - same) === after.charCodeAt(after.length - 1 - same)
	)
		same++;
	return { start, end: before.length - same, text: after.slice(start, after.length - same) };
}

/** `before` with `edit` made. */
export function applied(before: string, { start, end, text }: Edit): string {
	return before.slice(0, start) + text + before.slice(end);
}

/** `text` in pieces of at most `max` (2 or more) UTF-16 units, one at least, no character cut in two. */
export function piecesOf(text: string, max: number): readonly string[] {
	const pieces: string[] = [];
	let from = 0;
	do {
		let to = Math.min(from + max, text.length);
		if (to < text.length && /[\ud800-\udbff]/.test(text.charAt(to - 1))) to--;
		pieces.push(text.slice(from, to));
		from = to;
	} while (from < text.length);
	return pieces;
}
