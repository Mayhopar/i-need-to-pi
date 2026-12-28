// What the panel's server side follows, with a machine's watcher that is quick, silent or broken.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { followed } from "../followed.ts";

const settle = async () => {
	for (let turn = 0; turn < 20; turn++) await Promise.resolve();
};

/** A machine whose watcher says what the test has it say, and what was given to the holder. */
async function world() {
	let tell: (change: { kind: "paths"; paths: string[] } | { kind: "failed"; error: Error }) => void = () => {};
	let stopped = 0;
	let now = "a";
	const given: unknown[] = [];
	const reads: string[] = [];
	const ended: unknown[] = [];
	const watch = async (_targets: unknown, onChange: typeof tell) => {
		tell = onChange;
		return {
			ok: true,
			value: {
				stop: async () => {
					stopped += 1;
				},
			},
		};
	};
	const read = (how: string) => async () => {
		reads.push(how);
		return now;
	};
	const { value, detach } = await followed(
		{ watch } as never,
		"/designs",
		{ read: read("read"), glance: read("glance") },
		{
			advance: (call: { value: unknown }) => given.push(call.value),
			end: (end: unknown) => ended.push(end),
		} as never,
		{} as never,
	);
	return {
		value,
		detach,
		given,
		reads,
		ended,
		stopped: () => stopped,
		set: (next: string) => {
			now = next;
		},
		tell: (change: Parameters<typeof tell>[0] = { kind: "paths", paths: [] }) => tell(change),
	};
}

describe("following a file", () => {
	beforeEach(() => mock.timers.enable({ apis: ["setInterval"] }));
	afterEach(() => mock.timers.reset());

	it("reads at once, and again when the watcher says so", async () => {
		const w = await world();
		assert.equal(w.value, "a");
		w.set("b");
		w.tell();
		await settle();
		assert.deepEqual(w.given, ["b"]);
		assert.deepEqual(w.reads, ["read", "read"]);
	});

	it("notices a change the watcher never told of", async () => {
		const w = await world();
		w.set("b");
		mock.timers.tick(2000);
		await settle();
		assert.deepEqual(w.given, ["b"]);
		assert.deepEqual(w.reads, ["read", "glance"]);
	});

	it("says nothing while nothing changes", async () => {
		const w = await world();
		for (let turn = 0; turn < 5; turn++) {
			mock.timers.tick(2000);
			await settle();
		}
		w.tell();
		await settle();
		assert.deepEqual(w.given, []);
	});

	it("ends with its holder, and where the watcher broke", async () => {
		const w = await world();
		w.detach();
		mock.timers.tick(10_000);
		await settle();
		assert.deepEqual([w.reads.length, w.stopped()], [1, 1]);
		const other = await world();
		other.tell({ kind: "failed", error: new Error("gone") });
		assert.equal(other.ended.length, 1);
	});
});
