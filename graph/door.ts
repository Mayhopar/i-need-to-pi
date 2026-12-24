// What the title bar's button does and reads, and what it knows of the page to decide: whether a session's area is on
// the page to open the graph's pane in, and whether that pane shows. Pure, and free of React: bar.tsx, pane.tsx and
// the pane's commands part (side.tsx) meet here, each in its own place of the page.

/** Where the page stands: in the full-screen graph, on a session whose area can open the pane, the pane showing. */
export type Standing = { readonly inGraph: boolean; readonly session: boolean; readonly pane: boolean };

/**
 * What a press does: `back` out of the full-screen graph (also with a session beside it there); on a session in
 * Coding `open` its graph pane beside the chat, or `close` it while it shows; anywhere else the full-screen `app`.
 */
export function doorDoes(at: Standing): "back" | "close" | "open" | "app" {
	if (at.inGraph) return "back";
	if (at.pane) return "close";
	return at.session ? "open" : "app";
}

/** Whether the button reads pressed: while the graph shows, as a pane or whole. */
export function doorPressed(at: Standing): boolean {
	return at.inGraph || at.pane;
}

/** What the pane draws: the session it is beside, or every recent session. */
export type PaneScope = "session" | "all";

/** The scope kept in storage as `stored`; this session unless all was chosen. */
export function scopeOf(stored: string | null): PaneScope {
	return stored === "all" ? "all" : "session";
}

/**
 * What the session's area on the page can do for the button, told by the parts that live inside it: the pane's
 * commands part, mounted with every session's frame, gives its opener; a pane that shows gives its close. One object
 * per change (`now`), for `useSyncExternalStore`.
 */
export class Sides {
	readonly #openers: (() => void)[] = [];
	readonly #closers: (() => void)[] = [];
	readonly #listeners = new Set<() => void>();
	#now: Pick<Standing, "session" | "pane"> = { session: false, pane: false };

	readonly subscribe = (changed: () => void): (() => void) => {
		this.#listeners.add(changed);
		return () => this.#listeners.delete(changed);
	};

	readonly now = (): Pick<Standing, "session" | "pane"> => this.#now;

	/** A session's area is on the page, `open` opening the pane in it; the answer takes it back. */
	opener(open: () => void): () => void {
		return this.#add(this.#openers, open);
	}

	/** A pane shows, `close` closing it; the answer takes it back. */
	shown(close: () => void): () => void {
		return this.#add(this.#closers, close);
	}

	/** Opens the pane in the area mounted last. */
	open(): void {
		this.#openers.at(-1)?.();
	}

	/** Closes the pane that showed last. */
	close(): void {
		this.#closers.at(-1)?.();
	}

	#add(list: (() => void)[], entry: () => void): () => void {
		list.push(entry);
		this.#changed();
		return () => {
			const at = list.indexOf(entry);
			if (at === -1) return;
			list.splice(at, 1);
			this.#changed();
		};
	}

	#changed(): void {
		const session = this.#openers.length > 0;
		const pane = this.#closers.length > 0;
		if (session === this.#now.session && pane === this.#now.pane) return;
		this.#now = { session, pane };
		for (const changed of this.#listeners) changed();
	}
}

/** The page's one. */
export const sides = new Sides();
