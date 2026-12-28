// What goes which way between the canvas and a design's file when the person, the agent or both change it. Plain functions
// without Pi: the panel gives it the canvas and the calls (`design.tsx`), the tests a made-up file.
//
// One thing is under way at a time: a load or a save. A save names the version it was made from, so one made while someone
// else wrote answers `changed` and writes nothing: their version is then taken on top of the person's, whose own is one
// Undo behind it (`both`), and Undo saves like any change. Nothing is taken from the file while the person is at it.
//
// A change that is not in the file yet is kept as a draft, which outlives the panel: opened again, the design has it.

import { type Edit, editOf } from "./edit.ts";

/** What the file holds at version `at` (a number that only rises). */
export type Content =
	| { readonly kind: "text"; readonly at: number; readonly text: string }
	| { readonly kind: "gone" | "too-large"; readonly at: number };

/** What became of a save: written as version `at`, refused as the file changed meanwhile, or as it would be too large. */
export type Saved = { readonly kind: "saved"; readonly at: number } | { readonly kind: "changed" | "too-large" };

/**
 * How the design stands: `broken`, `gone` and `too-large` say what is wrong with its file (the canvas keeps the last good
 * version, and nothing is written until `restore`); `both`: the agent's version went on top of a change of the person's
 * that was not saved; `full`: the canvas holds more than a file may; `unsaved`: Pi can't be reached.
 */
export type Shown =
	| { readonly kind: "loading" | "fine" | "both" | "unsaved" | "full" | "gone" | "too-large" }
	| { readonly kind: "broken"; readonly why: string };

/** A change that is not in the file: what the canvas holds, and the file's text it was made on. */
export type Draft = { readonly base: string | undefined; readonly text: string };

export type Sync = {
	/** The file changed: it is at version `at` now. */
	announced(at: number): void;
	/** The canvas changed. */
	changed(): void;
	/** The person let go: what waited for them can be taken. */
	settled(): void;
	/** Puts the canvas's version in the place of a broken, gone or too large file. */
	restore(): void;
	/**
	 * Calls `go` once the last change is in the file. Not where that can't be, and not where the person's change just went
	 * behind the agent's: leaving would take it from Undo, so they are told first and may ask again.
	 */
	leave(go: () => void): void;
	stop(): void;
};

export type SyncDeps = {
	readonly editor: {
		/** What the canvas holds; `undefined` before it opened a first good version. */
		read(): string | undefined;
		/** Shows `text` as a step that Undo takes back, or says why it can't be shown. */
		take(text: string): string | undefined;
		/** Whether the person is in the middle of something that a new version would cut short. */
		busy(): boolean;
	};
	load(): Promise<Content>;
	/** Writes `edit` of the text at version `at`. */
	save(at: number, edit: Edit): Promise<Saved>;
	show(state: Shown): void;
	/** The agent's version just went on the canvas, over one that was there. */
	landed(): void;
	/** Calls `run` after a while; the answer takes that back. */
	later(run: () => void): () => void;
	/** Keeps the draft of this design beyond the panel; `undefined`: none is left. */
	readonly drafts: { get(): Draft | undefined; set(draft: Draft | undefined): void };
};

export function syncOf({ editor, load, save, show, landed, later, drafts }: SyncDeps): Sync {
	/** The file as last loaded or saved: its version, and its text where it is one. */
	let known: { readonly at: number; readonly text: string | undefined } | undefined;
	/** The newest version heard of. */
	let heard = 0;
	/** The text the canvas and the file last had in common: another one on the canvas is not saved. */
	let common: string | undefined;
	/** The text of a save whose answer never came: it may be in the file. */
	let sent: string | undefined;
	/** What is wrong with the file, which keeps the canvas from being written over it. */
	let wrong: Shown | undefined;
	/** Whether the agent's version went on top of an unsaved change, until the person's next one is saved. */
	let both = false;
	let leaving: (() => void) | undefined;
	let running = false;
	/** Whether something happened while a round ran, which it may not have seen. */
	let more = false;
	let stopped = false;
	let again: (() => void) | undefined;

	const behind = () => heard > (known?.at ?? 0);
	const unsaved = () => editor.read() !== undefined && editor.read() !== common;

	/** Puts the draft on the canvas at the first load: over the file's text it was made on, else under the file's. */
	const drafted = (text: string | undefined): boolean => {
		const draft = drafts.get();
		if (draft === undefined || draft.text === text) return false;
		if (draft.base === text && text !== undefined && editor.take(text) === undefined) {
			common = text;
			editor.take(draft.text);
			return true;
		}
		editor.take(draft.text);
		return false;
	};

	const taken = (content: Content) => {
		const before = known;
		const text = content.kind === "text" ? content.text : undefined;
		known = { at: content.at, text };
		if (before !== undefined && text !== undefined) {
			// The text it was, under another number (Pi started anew): no one's change.
			if (text === before.text) return;
			if (text === sent) {
				common = text;
				return;
			}
		}
		if (before === undefined && drafted(text)) return;
		if (content.kind !== "text") {
			wrong = { kind: content.kind };
			return;
		}
		const over = unsaved();
		const shown = editor.read();
		const other = content.text !== shown;
		const why = other ? editor.take(content.text) : undefined;
		if (why !== undefined) {
			wrong = { kind: "broken", why };
			return;
		}
		if (other && shown !== undefined) landed();
		if (over && other) {
			both = true;
			leaving = undefined;
		}
		wrong = undefined;
		common = content.text;
	};

	/** `call`'s answer; one that takes long says that the person's change isn't saved. */
	const patiently = async <T>(call: Promise<T>): Promise<T> => {
		const enough = later(() => {
			if (!stopped && unsaved()) show({ kind: "unsaved" });
		});
		try {
			return await call;
		} finally {
			enough();
		}
	};

	/** Loads and saves until the canvas and the file agree, or something is in the way: how they stand then. */
	const agree = async (): Promise<Shown | undefined> => {
		while (!stopped) {
			if (behind()) {
				if (editor.busy()) return undefined;
				const asked = heard;
				const content = await patiently(load());
				// Left, or taken up again meanwhile: `settled` loads anew.
				if (stopped || editor.busy()) return undefined;
				// The load's own version is the newest there is, unless another was heard of since.
				if (heard === asked) heard = content.at;
				taken(content);
				sent = undefined;
				continue;
			}
			if (known === undefined) return { kind: "loading" };
			if (wrong !== undefined) return wrong;
			const text = editor.read();
			if (text === undefined || text === known.text) {
				common = text;
				drafts.set(undefined);
				return { kind: both ? "both" : "fine" };
			}
			sent = text;
			const answer = await patiently(save(known.at, editOf(known.text ?? "", text)));
			sent = undefined;
			if (answer.kind === "too-large") return { kind: "full" };
			if (answer.kind === "saved") {
				known = { at: answer.at, text };
				common = text;
				both = false;
			} else heard = Math.max(heard, known.at + 1);
		}
		return undefined;
	};

	const go = async () => {
		more = true;
		if (running || stopped) return;
		running = true;
		again?.();
		again = undefined;
		try {
			while (more && !stopped) {
				more = false;
				const state = await agree();
				if (state === undefined || stopped || more) continue;
				show(state);
				const leave = leaving;
				leaving = undefined;
				if (state.kind === "fine" || state.kind === "both") leave?.();
			}
		} catch {
			leaving = undefined;
			if (!stopped) {
				// The save may be in the file, its answer lost: what the file holds says so.
				if (known !== undefined) heard = Math.max(heard, known.at + 1);
				show({ kind: "unsaved" });
				again = later(() => {
					again = undefined;
					void go();
				});
			}
		} finally {
			running = false;
		}
	};

	return {
		announced: (at) => {
			heard = Math.max(heard, at);
			void go();
		},
		changed: () => {
			const text = editor.read();
			if (text !== undefined && known !== undefined && text !== known.text) drafts.set({ base: known.text, text });
			void go();
		},
		settled: () => void go(),
		restore: () => {
			if (editor.read() === undefined) return;
			wrong = undefined;
			void go();
		},
		leave: (then) => {
			leaving = then;
			void go();
		},
		stop: () => {
			stopped = true;
			again?.();
		},
	};
}
