// What goes which way between the canvas and a design's file when the person, the agent or both change it. Plain functions
// without Pi: the panel gives it the canvas and the calls (`design.tsx`), the tests a made-up file.
//
// One thing is under way at a time: a load or a save. A save names the version it was made from, so one made while someone
// else wrote answers `changed` and writes nothing: their version is then taken on top of the person's, whose own is one
// Undo behind it, and Undo saves like any change. Nothing is taken from the file while the person is at it.

import { type Edit, editOf } from "./edit.ts";

/** What the file holds at version `at` (a number that only rises). */
export type Content =
	| { readonly kind: "text"; readonly at: number; readonly text: string }
	| { readonly kind: "gone" | "too-large"; readonly at: number };

/** What became of a save: written as version `at`, refused as the file changed meanwhile, or as it would be too large. */
export type Saved = { readonly kind: "saved"; readonly at: number } | { readonly kind: "changed" | "too-large" };

/**
 * How the design stands: `broken`, `gone` and `too-large` say what is wrong with its file (the canvas keeps the last good
 * version, and nothing is written until `restore`); `full`: the canvas holds more than a file may; `unsaved`: Pi can't
 * be reached.
 */
export type Shown =
	| { readonly kind: "loading" | "fine" | "unsaved" | "full" | "gone" | "too-large" }
	| { readonly kind: "broken"; readonly why: string };

export type Sync = {
	/** The file changed: it is at version `at` now. */
	announced(at: number): void;
	/** The canvas changed. */
	changed(): void;
	/** The person let go: what waited for them can be taken. */
	settled(): void;
	/** Puts the canvas's version in the place of a broken, gone or too large file. */
	restore(): void;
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
	/** Calls `run` after a while; the answer takes that back. */
	later(run: () => void): () => void;
};

export function syncOf({ editor, load, save, show, later }: SyncDeps): Sync {
	/** The file as last loaded or saved: its version, and its text where it is one. */
	let known: { readonly at: number; readonly text: string | undefined } | undefined;
	/** The newest version heard of. */
	let heard = 0;
	/** What is wrong with the file, which keeps the canvas from being written over it. */
	let wrong: Shown | undefined;
	let running = false;
	/** Whether something happened while a round ran, which it may not have seen. */
	let more = false;
	let stopped = false;
	let again: (() => void) | undefined;

	const behind = () => heard > (known?.at ?? 0);

	const taken = (content: Content) => {
		if (content.kind !== "text") {
			known = { at: content.at, text: undefined };
			wrong = { kind: content.kind };
			return;
		}
		// The text it was, under another number (Pi started anew): no one's change.
		const same = known !== undefined && content.text === known.text;
		known = content;
		if (same) return;
		const why = content.text === editor.read() ? undefined : editor.take(content.text);
		wrong = why === undefined ? undefined : { kind: "broken", why };
	};

	/** Loads and saves until the canvas and the file agree, or something is in the way: how they stand then. */
	const agree = async (): Promise<Shown | undefined> => {
		while (!stopped) {
			if (behind()) {
				if (editor.busy()) return undefined;
				const asked = heard;
				const content = await load();
				// Left, or taken up again meanwhile: `settled` loads anew.
				if (stopped || editor.busy()) return undefined;
				// The load's own version is the newest there is, unless another was heard of since.
				if (heard === asked) heard = content.at;
				taken(content);
				continue;
			}
			if (known === undefined) return { kind: "loading" };
			if (wrong !== undefined) return wrong;
			const text = editor.read();
			if (text === undefined || text === known.text) return { kind: "fine" };
			const answer = await save(known.at, editOf(known.text ?? "", text));
			if (answer.kind === "too-large") return { kind: "full" };
			if (answer.kind === "saved") known = { at: answer.at, text };
			else heard = Math.max(heard, known.at + 1);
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
				if (state !== undefined && !stopped && !more) show(state);
			}
		} catch {
			if (!stopped) {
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
		changed: () => void go(),
		settled: () => void go(),
		restore: () => {
			if (editor.read() === undefined) return;
			wrong = undefined;
			void go();
		},
		stop: () => {
			stopped = true;
			again?.();
		},
	};
}
