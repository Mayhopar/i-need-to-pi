// The session areas on the page, as the title bar's buttons reach them. A session's area keeps its tabs in a context
// only what it draws can read, so the parts that live inside it tell this store (area.tsx): each links the area's tabs
// (`T`: Coding's `SessionTabs`) and the panes that show, and the launcher's commands part, mounted with every
// session's frame, gives an opener for an area nothing of ours shows in yet. The store also keeps which areas the
// person hid (`hide`): an area is an object of Coding's for its life (its element's ref), the key here. Pure, and free
// of React; one snapshot object per change, for `useSyncExternalStore`.

/** Whether an area's views are hidden: `hiding` until the chat is the view shown, then `hidden`. */
export type Hidden = "hiding" | "hidden";

/** An area on the page: its key, its tabs, and the panes it shows now (each group's own, by pane id). */
export type Link<T> = { readonly key: object; readonly tabs: T; readonly visible: readonly string[] };

/** What the bar reads: the area linked last and whether it is hidden, else the opener of a session's frame. */
export type AreasNow<T> = {
	readonly link: Link<T> | undefined;
	readonly hidden: Hidden | undefined;
	readonly opener: (() => void) | undefined;
};

/** The store (see the file's head). */
export class Areas<T> {
	readonly #links: Link<T>[] = [];
	readonly #openers: (() => void)[] = [];
	readonly #hidden = new WeakMap<object, Hidden>();
	readonly #listeners = new Set<() => void>();
	#now: AreasNow<T> = { link: undefined, hidden: undefined, opener: undefined };

	readonly subscribe = (changed: () => void): (() => void) => {
		this.#listeners.add(changed);
		return () => this.#listeners.delete(changed);
	};

	readonly now = (): AreasNow<T> => this.#now;

	/** Area `key` shows `tabs`, the panes `visible`; the answer takes the link back. */
	link(key: object, tabs: T, visible: readonly string[]): () => void {
		const link = { key, tabs, visible };
		this.#links.push(link);
		this.#changed();
		return () => {
			const at = this.#links.indexOf(link);
			if (at === -1) return;
			this.#links.splice(at, 1);
			this.#changed();
		};
	}

	/** Whether anything links area `key`. */
	linked(key: object): boolean {
		return this.#links.some((link) => link.key === key);
	}

	/** A session's frame is on the page, `open` opening the launcher in its area; the answer takes it back. */
	opener(open: () => void): () => void {
		this.#openers.push(open);
		this.#changed();
		return () => {
			const at = this.#openers.indexOf(open);
			if (at === -1) return;
			this.#openers.splice(at, 1);
			this.#changed();
		};
	}

	/** Whether area `key` is hidden. */
	hiddenOf(key: object): Hidden | undefined {
		return this.#hidden.get(key);
	}

	/** Hides area `key`'s views (`hiding`, then `hidden`), or shows them again (`undefined`). */
	hide(key: object, hidden: Hidden | undefined): void {
		if (this.#hidden.get(key) === hidden) return;
		if (hidden === undefined) this.#hidden.delete(key);
		else this.#hidden.set(key, hidden);
		this.#changed();
	}

	#changed(): void {
		const link = this.#links.at(-1);
		const hidden = link === undefined ? undefined : this.#hidden.get(link.key);
		this.#now = { link, hidden, opener: this.#openers.at(-1) };
		for (const changed of [...this.#listeners]) changed();
	}
}
