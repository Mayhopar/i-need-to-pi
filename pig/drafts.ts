// Changes that are not in their file yet, kept beyond the panel they were made in: in the page, and after a second in the
// browser's storage too, for a page that is closed while Pi is away. Mostly there is none: a save takes milliseconds.

import type { Draft, SyncDeps } from "./sync.ts";

/** How long a change waits for its save before it goes to the browser's storage. */
const STORE_AFTER_MS = 1000;

type Kept = { readonly draft: Draft; readonly owner: object };

/** The page's drafts, by design. On the page itself, not in this module, which an update of the plugin loads anew. */
const PAGE = Symbol.for("forktheseguys.pig.drafts");
function kept(): Map<string, Kept> {
	const page = globalThis as { [PAGE]?: Map<string, Kept> };
	page[PAGE] ??= new Map();
	return page[PAGE];
}

const keyOf = (design: string) => `forktheseguys.pig.draft\n${design}`;

/** The browser's storage, or nothing where there is none or it is full: the draft is on the page then. */
function stored(work: (storage: Storage) => string | null | undefined): string | null | undefined {
	try {
		return work(localStorage);
	} catch {
		return undefined;
	}
}

function parsed(json: string | null | undefined): Draft | undefined {
	if (json == null) return undefined;
	try {
		const { base, text } = JSON.parse(json) as Partial<Draft>;
		return typeof text === "string" ? { base: typeof base === "string" ? base : undefined, text } : undefined;
	} catch {
		return undefined;
	}
}

/** The draft of `design` (its machine, folder and file) as one panel keeps it; the last panel to read or set it owns it. */
export function draftsOf(design: string): SyncDeps["drafts"] {
	const owner = {};
	let timer: ReturnType<typeof setTimeout> | undefined;
	return {
		get: () => {
			const draft = kept().get(design)?.draft ?? parsed(stored((storage) => storage.getItem(keyOf(design))));
			if (draft !== undefined) kept().set(design, { draft, owner });
			return draft;
		},
		set: (draft) => {
			clearTimeout(timer);
			if (draft !== undefined) {
				kept().set(design, { draft, owner });
				timer = setTimeout(() => {
					stored((storage) => {
						storage.setItem(keyOf(design), JSON.stringify(draft));
						return null;
					});
				}, STORE_AFTER_MS);
				return;
			}
			// Another panel's change to the same design is not this one's to forget.
			if (kept().get(design)?.owner !== owner) return;
			kept().delete(design);
			stored((storage) => {
				storage.removeItem(keyOf(design));
				return null;
			});
		},
	};
}
