// Plain's own reader without a page: whether a design opens in plain, or why not and where. It is the very code the canvas
// reads a design with (`vendor/main.js`), so the agents' `check` says what the canvas would.

import { compileFunction } from "node:vm";

/** What plain offers a page that brings no design of its own. */
type Plain = { createSession(html: string): unknown };

/** Why a design doesn't open, as plain says it: its message and place, and the stretch it is about after them. */
type Refusal = { describe?(html: string): string };

/**
 * The characters' names agents write, for the reader: plain asks the browser for any but `&amp;`, `&lt;`, `&gt;` and
 * `&quot;`, and there is none here. A name missing here is refused by the check and read by the canvas, never the other
 * way round; the rules say to write the character itself.
 */
const NAMES: ReadonlyMap<string, string> = new Map(
	Object.entries({
		apos: "'",
		bull: "•",
		check: "✓",
		copy: "©",
		deg: "°",
		euro: "€",
		hellip: "…",
		laquo: "«",
		larr: "←",
		ldquo: "“",
		lsquo: "‘",
		mdash: "—",
		middot: "·",
		nbsp: "\u00a0",
		ndash: "–",
		pound: "£",
		raquo: "»",
		rarr: "→",
		rdquo: "”",
		reg: "®",
		rsquo: "’",
		times: "×",
		trade: "™",
	}).map(([name, character]) => [`&${name};`, character]),
);

/** The page plain's reader asks: no design to start with, and a text area that reads the names above. */
const NO_PAGE = {
	getElementById: () => null,
	createElement: () => ({
		value: "",
		set innerHTML(text: string) {
			this.value = NAMES.get(text) ?? text;
		},
	}),
};

/** The reader in plain's script `source`: why a design doesn't open, `undefined` for one that does. */
export function readerOf(source: string): (html: string) => string | undefined {
	const page: { plain?: Plain } = {};
	compileFunction(source, ["window", "document"])(page, NO_PAGE);
	const { plain } = page;
	if (plain === undefined) throw new Error("plain: its script offers nothing to a page without a design");
	return (html) => {
		try {
			plain.createSession(html);
			return undefined;
		} catch (error) {
			const said = (error as Refusal).describe?.(html) ?? (error instanceof Error ? error.message : String(error));
			return said.replace(/ \[\d+, \d+\)$/, "");
		}
	};
}
