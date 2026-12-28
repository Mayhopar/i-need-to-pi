// Plain in its frame: the panel hands it a design and hears of the person's changes. The frame is a page of Pi's own
// address (`page.ts`), so its window is worked directly.

import type { SyncDeps } from "./sync.ts";

/** What plain offers a page that brings no design of its own (the end of `vendor/main.js`), as far as it is used here. */
type Plain = {
	createSession(html: string): Session;
	mountEditor(
		root: Element,
		session: Session,
		host: {
			onSave(html: string): Promise<void>;
			onDone(): void;
			/** Source holds text that is not applied, or the design can't be read; `null`: neither. */
			onDraft(raw: string | null): void;
		},
	): () => void;
};

type Session = {
	read(): string;
	apply(
		before: string,
		edits: readonly { readonly start: number; readonly end: number; readonly text: string }[],
	): void;
	onChange(listener: () => void): () => void;
};

type PlainWindow = Window & typeof globalThis & { readonly plain?: Plain };

/** Whether the frame's page is loaded, with plain in it. */
export function loaded(page: Window | null): page is PlainWindow {
	return (page as PlainWindow | null)?.plain !== undefined;
}

/**
 * The editor in `page`, which opens at the first design it takes. `changed`: the design changed, by the person or by what
 * was taken; `settled`: the person let go of something (`busy` may be over); `done`: they pressed Done.
 */
export function editorIn(
	page: PlainWindow,
	on: { changed(): void; settled(): void; done(): void },
): SyncDeps["editor"] {
	const plain = page.plain!;
	const { document } = page;
	let session: Session | undefined;
	let draft = false;
	let down = false;

	// After plain's own listeners had their turn: what they do with the event is part of what the person did.
	const settled = () => page.setTimeout(on.settled);
	/** Follows a press and the end of one in `within`: the page, or a board, which is a document of its own. */
	const follow = (within: Document) => {
		within.addEventListener(
			"pointerdown",
			() => {
				down = true;
			},
			true,
		);
		const up = () => {
			down = false;
			settled();
		};
		within.addEventListener("pointerup", up, true);
		within.addEventListener("pointercancel", up, true);
		// A release outside the window says nothing; the next move without a button does.
		within.addEventListener(
			"pointermove",
			(event) => {
				if (down && event.buttons === 0) up();
			},
			true,
		);
		for (const type of ["focusout", "keyup", "close"]) within.addEventListener(type, settled, true);
	};
	follow(document);

	const boards = () => document.querySelectorAll<HTMLIFrameElement>(".surface iframe");
	const followed = new WeakSet<Document>();
	new page.MutationObserver(() => {
		for (const { contentDocument } of boards()) {
			if (contentDocument === null || followed.has(contentDocument)) continue;
			followed.add(contentDocument);
			follow(contentDocument);
		}
	}).observe(document.body, { childList: true, subtree: true });

	/** Whether a text layer is being edited on a board. */
	const typing = () =>
		[...boards()].some((board) => board.contentDocument?.querySelector("[contenteditable]") != null);

	return {
		read: () => session?.read(),
		take: (text) => {
			try {
				if (session === undefined) {
					const opened = plain.createSession(text);
					plain.mountEditor(document.querySelector("main")!, opened, {
						onSave: async () => {},
						onDone: on.done,
						onDraft: (raw) => {
							const over = draft && raw === null;
							draft = raw !== null;
							if (over) settled();
						},
					});
					session = opened;
					opened.onChange(on.changed);
					// Plain fits several boards by itself, and shows one at its full size, which a panel may be too narrow for.
					document.querySelector<HTMLElement>("[data-action=fit]")?.click();
				} else {
					const before = session.read();
					session.apply(before, [{ start: 0, end: before.length, text }]);
				}
				return undefined;
			} catch (error) {
				const said = error as { readonly message?: string; describe?(html: string): string };
				return (said.describe?.(text) ?? said.message ?? String(error)).replace(/ \[\d+, \d+\)$/, "");
			}
		},
		busy: () => down || draft || typing() || document.querySelector("dialog[open]") !== null,
	};
}
