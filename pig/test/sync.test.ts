// What the panel does when the person, the agent or both change a design, against a made-up file and canvas.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applied } from "../edit.ts";
import { type Content, type Draft, type Shown, type Sync, syncOf } from "../sync.ts";

/** Lets everything under way go on until nothing moves. */
const settle = async () => {
	for (let turn = 0; turn < 20; turn++) await Promise.resolve();
};

/** A file, a canvas with an undo history (as plain's: what is taken is a step) and the sync between them. */
function world(start: string | undefined) {
	let file = start;
	let at = 1;
	let steps: string[] = [];
	let busy = false;
	let down = false;
	let losing = false;
	let draft: Draft | undefined;
	let landings = 0;
	let shown: Shown[] = [];
	let sync: Sync;
	const saves: string[] = [];
	const waiting: (() => void)[] = [];
	const gate: { hold?: Promise<void> | undefined } = {};
	const content = (): Content =>
		file === undefined
			? { kind: "gone", at }
			: file.length > 100
				? { kind: "too-large", at }
				: { kind: "text", at, text: file };
	/** A canvas and its sync, over the file as it is: at first, and after the panel was closed. */
	const mount = () => {
		steps = [];
		shown = [];
		const own = steps;
		const said = shown;
		const mine: Sync = syncOf({
			editor: {
				read: () => own.at(-1),
				take: (text) => {
					if (text.includes("BROKEN")) return "Unsupported element · line 1, column 1";
					own.push(text);
					mine.changed();
					return undefined;
				},
				busy: () => busy,
			},
			load: async () => {
				if (down) throw new Error("no connection");
				return content();
			},
			save: async (from, edit) => {
				await gate.hold;
				if (down) throw new Error("no connection");
				if (from !== at) return { kind: "changed" };
				const text = applied(file ?? "", edit);
				if (text.length > 100) return { kind: "too-large" };
				file = text;
				at += 1;
				saves.push(text);
				if (losing) throw new Error("the answer got lost");
				// The server announces the file's change to every panel, this one too.
				queueMicrotask(() => mine.announced(at));
				return { kind: "saved", at };
			},
			show: (state) => said.push(state),
			landed: () => {
				landings += 1;
			},
			later: (run) => {
				waiting.push(run);
				return () => {
					const place = waiting.indexOf(run);
					if (place >= 0) waiting.splice(place, 1);
				};
			},
			drafts: {
				get: () => draft,
				set: (next) => {
					draft = next;
				},
			},
		});
		sync = mine;
	};
	mount();
	return {
		get sync() {
			return sync;
		},
		saves,
		gate,
		file: () => file,
		draft: () => draft,
		landings: () => landings,
		canvas: () => steps.at(-1),
		steps: () => steps,
		state: () => shown.at(-1),
		/** The person changes the canvas. */
		draw: (text: string) => {
			steps.push(text);
			sync.changed();
		},
		undo: () => {
			steps.pop();
			sync.changed();
		},
		/** Someone else writes the file, or takes it away; `quiet`: the panel has not heard yet. */
		write: (text: string | undefined, quiet = false) => {
			file = text;
			at += 1;
			if (!quiet) sync.announced(at);
		},
		/** The file stays, its version is another: what a restart of Pi does. */
		renumber: () => {
			at += 5;
		},
		setBusy: (now: boolean) => {
			busy = now;
			if (!now) sync.settled();
		},
		setDown: (now: boolean) => {
			down = now;
		},
		/** Saves are written, and their answers don't arrive. */
		loseAnswers: (now: boolean) => {
			losing = now;
		},
		wait: () => {
			for (const run of waiting.splice(0)) run();
		},
		waiting,
		open: async () => {
			sync.announced(at);
			await settle();
		},
		/** The panel is closed, or moved: another canvas over the same file. */
		reopen: async () => {
			sync.stop();
			waiting.length = 0;
			busy = false;
			mount();
			sync.announced(at);
			await settle();
		},
	};
}

describe("a design between the canvas and its file", () => {
	it("shows the file, and saves nothing by itself", async () => {
		const w = world("a");
		await w.open();
		assert.equal(w.canvas(), "a");
		assert.deepEqual(w.state(), { kind: "fine" });
		assert.deepEqual(w.saves, []);
	});

	it("saves the person's change once", async () => {
		const w = world("a");
		await w.open();
		w.draw("ab");
		await settle();
		assert.deepEqual(w.saves, ["ab"]);
		assert.equal(w.file(), "ab");
	});

	it("saves what was drawn while a save was out in the next one", async () => {
		const w = world("a");
		await w.open();
		let release = () => {};
		w.gate.hold = new Promise((done) => {
			release = done;
		});
		w.draw("ab");
		w.draw("abc");
		w.draw("abcd");
		await settle();
		release();
		w.gate.hold = undefined;
		await settle();
		assert.deepEqual(w.saves, ["ab", "abcd"]);
		assert.equal(w.file(), "abcd");
		assert.equal(w.canvas(), "abcd");
	});

	it("shows the agent's change as a step, and Undo puts the file back", async () => {
		const w = world("a");
		await w.open();
		w.write("agent");
		await settle();
		assert.equal(w.canvas(), "agent");
		assert.deepEqual(w.saves, []);
		w.undo();
		await settle();
		assert.equal(w.file(), "a");
	});

	it("puts the agent's version on top of mine when both change at once, mine one Undo away", async () => {
		const w = world("a");
		await w.open();
		w.write("agent", true);
		w.draw("mine");
		await settle();
		assert.equal(w.file(), "agent");
		assert.equal(w.canvas(), "agent");
		assert.deepEqual(w.state(), { kind: "both" });
		w.undo();
		await settle();
		assert.equal(w.file(), "mine");
		assert.deepEqual(w.state(), { kind: "fine" });
	});

	it("tells of the agent's change as it lands, and of nothing else", async () => {
		const w = world("a");
		await w.open();
		w.draw("mine");
		await settle();
		w.renumber();
		await w.open();
		assert.equal(w.landings(), 0);
		w.write("agent");
		await settle();
		assert.equal(w.landings(), 1);
		w.undo();
		await settle();
		w.write("BROKEN");
		await settle();
		assert.equal(w.landings(), 1);
	});

	it("tells of no landing where there was nothing on the canvas before", async () => {
		for (const first of ["BROKEN", undefined, "a".repeat(200)]) {
			const w = world(first);
			await w.open();
			w.write("good");
			await settle();
			assert.equal(w.canvas(), "good");
			assert.equal(w.landings(), 0);
		}
	});

	it("speaks of no conflict where both made the very same change", async () => {
		const w = world("a");
		await w.open();
		w.write("same", true);
		w.draw("same");
		await settle();
		assert.deepEqual(w.state(), { kind: "fine" });
		assert.deepEqual(w.steps(), ["a", "same"]);
	});

	it("leaves once the last change is saved, and stays where mine just went behind the agent's", async () => {
		const w = world("a");
		await w.open();
		let left = 0;
		const leave = () => {
			left += 1;
		};
		w.draw("mine");
		w.sync.leave(leave);
		assert.equal(left, 0);
		await settle();
		assert.deepEqual([left, w.file()], [1, "mine"]);

		w.write("agent", true);
		w.draw("mine again");
		w.sync.leave(leave);
		await settle();
		assert.deepEqual([left, w.state()], [1, { kind: "both" }]);
		// Told so, the person may go: the next press leaves.
		w.sync.leave(leave);
		await settle();
		assert.equal(left, 2);
	});

	it("doesn't leave while a change can't be saved", async () => {
		const w = world("a");
		await w.open();
		let left = false;
		w.setDown(true);
		w.draw("mine");
		w.sync.leave(() => {
			left = true;
		});
		await settle();
		w.setDown(false);
		w.wait();
		await settle();
		assert.equal(left, false);
		assert.equal(w.file(), "mine");
	});

	it("knows its own save again when the answer got lost, and keeps what came after", async () => {
		const w = world("a");
		await w.open();
		let release = () => {};
		w.gate.hold = new Promise((done) => {
			release = done;
		});
		w.draw("b");
		w.draw("c");
		w.loseAnswers(true);
		release();
		w.gate.hold = undefined;
		await settle();
		assert.equal(w.file(), "b");
		w.loseAnswers(false);
		w.wait();
		await settle();
		assert.equal(w.file(), "c");
		assert.deepEqual(w.steps(), ["a", "b", "c"]);
		assert.deepEqual(w.state(), { kind: "fine" });
	});

	it("says so when a save takes long, as it does while Pi is away", async () => {
		const w = world("a");
		await w.open();
		let release = () => {};
		w.gate.hold = new Promise((done) => {
			release = done;
		});
		w.draw("mine");
		await settle();
		assert.deepEqual(w.state(), { kind: "fine" });
		w.wait();
		assert.deepEqual(w.state(), { kind: "unsaved" });
		release();
		await settle();
		assert.deepEqual(w.state(), { kind: "fine" });
		assert.equal(w.waiting.length, 0);
	});

	it("brings an unsaved change back after the panel was closed, and saves it", async () => {
		const w = world("a");
		await w.open();
		w.setDown(true);
		w.draw("mine");
		await settle();
		w.setDown(false);
		await w.reopen();
		assert.equal(w.canvas(), "mine");
		assert.equal(w.file(), "mine");
		assert.equal(w.draft(), undefined);
		w.undo();
		await settle();
		assert.equal(w.file(), "a");
	});

	it("puts it behind the agent's where the file changed meanwhile", async () => {
		const w = world("a");
		await w.open();
		w.setDown(true);
		w.draw("mine");
		await settle();
		w.write("agent", true);
		w.setDown(false);
		await w.reopen();
		assert.equal(w.canvas(), "agent");
		assert.equal(w.file(), "agent");
		assert.deepEqual(w.state(), { kind: "both" });
		w.undo();
		await settle();
		assert.equal(w.file(), "mine");
	});

	it("shows it over a file that is broken or gone by then, to be put back", async () => {
		for (const now of ["BROKEN", undefined]) {
			const w = world("a");
			await w.open();
			w.setDown(true);
			w.draw("mine");
			await settle();
			w.write(now, true);
			w.setDown(false);
			await w.reopen();
			assert.equal(w.canvas(), "mine");
			assert.equal(w.state()?.kind, now === undefined ? "gone" : "broken");
			w.sync.restore();
			await settle();
			assert.equal(w.file(), "mine");
		}
	});

	it("takes nothing while the person is at it, and then does", async () => {
		const w = world("a");
		await w.open();
		w.setBusy(true);
		w.write("agent");
		await settle();
		assert.equal(w.canvas(), "a");
		w.draw("typed");
		w.setBusy(false);
		await settle();
		assert.equal(w.canvas(), "agent");
		w.undo();
		await settle();
		assert.equal(w.file(), "typed");
	});

	it("keeps the last good version over a broken file, and writes nothing until told", async () => {
		const w = world("a");
		await w.open();
		w.write("BROKEN");
		await settle();
		assert.equal(w.canvas(), "a");
		assert.deepEqual(w.state(), { kind: "broken", why: "Unsupported element · line 1, column 1" });
		assert.equal(w.file(), "BROKEN");
		w.sync.restore();
		await settle();
		assert.equal(w.file(), "a");
		assert.deepEqual(w.state(), { kind: "fine" });
	});

	it("clears a broken file's line once it is mended", async () => {
		const w = world("a");
		await w.open();
		w.write("BROKEN");
		await settle();
		w.write("mended");
		await settle();
		assert.equal(w.canvas(), "mended");
		assert.deepEqual(w.state(), { kind: "fine" });
	});

	it("says a file is broken that never opened, and has nothing to put in its place", async () => {
		const w = world("BROKEN");
		await w.open();
		assert.equal(w.canvas(), undefined);
		assert.equal(w.state()?.kind, "broken");
		w.sync.restore();
		await settle();
		assert.equal(w.file(), "BROKEN");
	});

	it("keeps the canvas when the file is gone, and puts it back", async () => {
		const w = world("a");
		await w.open();
		w.write(undefined);
		await settle();
		assert.equal(w.canvas(), "a");
		assert.deepEqual(w.state(), { kind: "gone" });
		w.sync.restore();
		await settle();
		assert.equal(w.file(), "a");
		assert.deepEqual(w.state(), { kind: "fine" });
	});

	it("says a design is too large to save, and saves it once it isn't", async () => {
		const w = world("a");
		await w.open();
		w.draw("a".repeat(200));
		await settle();
		assert.deepEqual(w.state(), { kind: "full" });
		assert.equal(w.file(), "a");
		w.undo();
		w.draw("small");
		await settle();
		assert.equal(w.file(), "small");
		assert.deepEqual(w.state(), { kind: "fine" });
	});

	it("opens no file that is too large, and an empty design that went comes back empty", async () => {
		const large = world("a".repeat(200));
		await large.open();
		assert.deepEqual(large.state(), { kind: "too-large" });
		const empty = world("");
		await empty.open();
		empty.write(undefined);
		await settle();
		empty.sync.restore();
		await settle();
		assert.equal(empty.file(), "");
	});

	it("says a change isn't saved while Pi is away, and saves it later", async () => {
		const w = world("a");
		await w.open();
		w.setDown(true);
		w.draw("ab");
		await settle();
		assert.deepEqual(w.state(), { kind: "unsaved" });
		w.wait();
		await settle();
		assert.deepEqual(w.state(), { kind: "unsaved" });
		assert.equal(w.waiting.length, 1);
		w.setDown(false);
		w.wait();
		await settle();
		assert.equal(w.file(), "ab");
		assert.deepEqual(w.state(), { kind: "fine" });
	});

	it("saves my change after Pi started anew, whose file is the same under another number", async () => {
		const w = world("a");
		await w.open();
		w.renumber();
		w.draw("mine");
		await settle();
		assert.equal(w.canvas(), "mine");
		assert.equal(w.file(), "mine");
		assert.deepEqual(w.steps(), ["a", "mine"]);
	});

	it("ends with the canvas and the file the same, whatever happened in whatever order", async () => {
		let seed = 7;
		const random = (below: number) => {
			seed = (seed * 48271) % 2147483647;
			return seed % below;
		};
		for (let round = 0; round < 6000; round++) {
			const w = world("start");
			await w.open();
			const did: string[] = [];
			/** What the person drew on this canvas, and the last of it when the canvas before was closed. */
			let drawn: string[] = [];
			for (let step = 0; step < 14; step++) {
				const what = random(12);
				// No one draws before the design is open.
				if (what < 3 && w.canvas() !== undefined) {
					drawn.push(`mine ${step}`);
					w.draw(`mine ${step}`);
				} else if (what === 3) w.write(`agent ${step}`);
				else if (what === 4) w.write(`agent ${step}`, true);
				else if (what === 5) w.setBusy(true);
				else if (what === 6) w.setBusy(false);
				else if (what === 7) w.setDown(random(2) === 0);
				else if (what === 8) w.loseAnswers(random(2) === 0);
				else if (what === 9) w.wait();
				else if (what === 10 && random(3) === 0) {
					const last = w.canvas();
					drawn = last !== undefined && drawn.includes(last) && !w.saves.includes(last) ? [last] : [];
					did.push("reopen");
					await w.reopen();
				} else await settle();
				did.push(String(what));
				for (let turn = random(6); turn > 0; turn--) await Promise.resolve();
			}
			w.setBusy(false);
			w.setDown(false);
			w.loseAnswers(false);
			for (let turn = 0; turn < 3; turn++) {
				await settle();
				w.wait();
			}
			// What was written quietly is heard of in the end.
			await w.open();
			const how = `round ${round}: ${did.join(" ")}`;
			assert.equal(w.canvas(), w.file(), how);
			assert.ok(["fine", "both"].includes(w.state()?.kind ?? ""), how);
			// Everything the person drew was on the canvas and is there still, some Undos away.
			for (const each of drawn) assert.ok(w.steps().includes(each), `${how}: ${each} is lost`);
		}
	});

	it("does nothing once stopped", async () => {
		const w = world("a");
		await w.open();
		w.sync.stop();
		w.write("agent");
		w.draw("mine");
		await settle();
		assert.equal(w.canvas(), "mine");
		assert.equal(w.file(), "agent");
	});
});
