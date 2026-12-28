// A message's words: its code, its links, and what goes with one sent on to Pi. No Pi here, no page.

/** The longest text of a message, in characters. */
export const TEXT_MAX = 20_000;

/** A piece of a message, in its order. */
export type Part =
	| { readonly kind: "text"; readonly text: string }
	/** `block`: fenced, on lines of its own; else inline. */
	| { readonly kind: "code"; readonly text: string; readonly block: boolean }
	/** An address of this Pi that names a workspace, an agent chat for one. */
	| { readonly kind: "place"; readonly href: string; readonly workspace: string }
	| { readonly kind: "link"; readonly href: string };

// A fence closes on a line of its own; one never closed is text, as its writer sees it.
const FENCE = /^```[^\n`]*\n([\s\S]*?)\n?^```[ \t]*$\n?/m;
const INLINE = /`([^`\n]+)`/;
const LINK = /https?:\/\/[^\s<>"']+/;
const ID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
/**
 * A place's address: its path of ids, the last one the place; what follows is the app's. A thing's in it (`/t/`: a
 * document, a board) is no place, and stays a link.
 */
const PLACE = new RegExp(`/w((?:/${ID})+)(?:/?$|/-/|[?#])`);

/** The workspace an address of this Pi names, if it does; `ours`: how this Pi's addresses start. */
export function placeOf(href: string, ours: readonly string[]): string | undefined {
	if (!ours.some((base) => href === base || href.startsWith(base.endsWith("/") ? base : `${base}/`))) return undefined;
	return PLACE.exec(href)?.[1]?.split("/").at(-1);
}

/** `text` in parts, all of it in its order. */
export function partsOf(text: string, ours: readonly string[]): Part[] {
	return split(
		text,
		FENCE,
		(found) => ({ kind: "code", text: found[1]!, block: true }),
		(between) =>
			split(
				between,
				INLINE,
				(found) => ({ kind: "code", text: found[1]!, block: false }),
				(words) =>
					split(
						words,
						LINK,
						(found) => linkOf(found[0], ours),
						(rest) => [{ kind: "text", text: rest }],
					),
			),
	);
}

/** A link without the full stop or the bracket its sentence ends with. */
function linkOf(found: string, ours: readonly string[]): Part & { readonly taken: number } {
	let href = found.replace(/[.,;:!?]+$/, "");
	while (href.endsWith(")") && !href.includes("(")) href = href.slice(0, -1).replace(/[.,;:!?]+$/, "");
	const workspace = placeOf(href, ours);
	const link: Part = workspace === undefined ? { kind: "link", href } : { kind: "place", href, workspace };
	return { ...link, taken: href.length };
}

function split(
	text: string,
	pattern: RegExp,
	part: (found: RegExpExecArray) => Part & { readonly taken?: number },
	rest: (between: string) => Part[],
): Part[] {
	const parts: Part[] = [];
	let left = text;
	for (let found = pattern.exec(left); found !== null; found = pattern.exec(left)) {
		const { taken = found[0].length, ...made } = part(found);
		if (found.index > 0) parts.push(...rest(left.slice(0, found.index)));
		parts.push(made as Part);
		left = left.slice(found.index + taken);
	}
	if (left !== "") parts.push(...rest(left));
	return parts;
}

/** What `name` wrote, as a message to Pi starts with it: quoted, a line for the sender's own words below. */
export function forPi(name: string, text: string): string {
	return `${name} wrote:\n\n${text
		.split("\n")
		.map((line) => (line === "" ? ">" : `> ${line}`))
		.join("\n")}\n\n`;
}
