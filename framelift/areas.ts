// The session areas on the page, as the title bar's buttons reach them. A session's area keeps its tabs in a context
// only what it draws can read, so the parts that live inside it tell this store (area.tsx): each links the area's tabs
// (`T`: Coding's `SessionTabs`), the panes that show and whether its views are hidden, and the launcher's commands
// part, mounted with every session's frame, gives an opener for an area nothing of ours shows in yet. An area is an
// object of Coding's for its life (its element's ref), the key here. The store also keeps a hide the bar asked for
// until the chat has the focus (`want`), for a moment only. Pure, and free of React; one snapshot object per change,
// for `useSyncExternalStore`.

/** How long a hide asked for waits for the chat to take the focus (ms): past it, it is forgotten. */
export const WANT_MS = 2000;

/**
 * An area on the page: its key, its tabs, the panes it shows now (each group's own, by pane id), the views that are
 * tabs of the chat's own group (`merged`), and whether those beside the chat are hidden (the chat's group zoomed, Pi's
 * own way of showing one group alone).
 */
export type Link<T> = {
	readonly key: object;
	readonly tabs: T;
	readonly visible: readonly string[];
	readonly merged: readonly string[];
	readonly hidden: boolean;
};

/** What the bar reads: the area linked last, else the opener of a session's frame. */
export type AreasNow<T> = { readonly link: Link<T> | undefined; readonly opener: (() => void) | undefined };

/** The store (see the file's head). */
export class Areas<T> {
	readonly #links: Link<T>[] = [];
	readonly #openers: (() => void)[] = [];
	readonly #wanted = new WeakMap<object, number>();
	readonly #listeners = new Set<() => void>();
	#now: AreasNow<T> = { link: undefined, opener: undefined };

	readonly subscribe = (changed: () => void): (() => void) => {
		this.#listeners.add(changed);
		return () => this.#listeners.delete(changed);
	};

	readonly now = (): AreasNow<T> => this.#now;

	/** Area `key` shows `tabs`, as `at` says; the answer takes the link back. */
	link(key: object, tabs: T, at: Pick<Link<T>, "visible" | "merged" | "hidden">): () => void {
		const link = { key, tabs, ...at };
		this.#links.push(link);
		this.#changed();
		return () => {
			const index = this.#links.indexOf(link);
			if (index === -1) return;
			this.#links.splice(index, 1);
			this.#changed();
		};
	}

	/** A session's frame is on the page, `open` opening the launcher in its area; the answer takes it back. */
	opener(open: () => void): () => void {
		this.#openers.push(open);
		this.#changed();
		return () => {
			const index = this.#openers.indexOf(open);
			if (index === -1) return;
			this.#openers.splice(index, 1);
			this.#changed();
		};
	}

	/** A hide of area `key`'s views is asked for at time `now`, to do once its chat has the focus; `null` takes it back. */
	want(key: object, now: number | null): void {
		if (now === null) this.#wanted.delete(key);
		else this.#wanted.set(key, now);
	}

	/** Whether a hide of area `key` is still asked for at time `now`; asked once, it is taken. */
	take(key: object, now: number): boolean {
		const asked = this.#wanted.get(key);
		if (asked === undefined) return false;
		this.#wanted.delete(key);
		return now - asked >= 0 && now - asked <= WANT_MS;
	}

	/** Whether a hide of area `key` is asked for, taking nothing. */
	wanted(key: object): boolean {
		return this.#wanted.has(key);
	}

	#changed(): void {
		this.#now = { link: this.#links.at(-1), opener: this.#openers.at(-1) };
		for (const changed of [...this.#listeners]) changed();
	}
}
